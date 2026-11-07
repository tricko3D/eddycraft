# ProtoCAD editor architecture audit and refactor RFC

**Date:** 2026-11-07  
**Scope:** Entire current source tree on `feature/phase-4-board-library-diagnostics-placement`, compared with `main`; not only PR #11's newly added modules.  
**Status:** Design review and proposed implementation contract. **No implementation or test pass is implied by this document.**  
**Baseline:** `main` at `f25229503db54c384eb7d202cdcd7ba56392a26e`; reviewed feature head `36c00eeb76c69d427dcbeb028a7bff02d5608085`.  
**Source:** `docs/architecture.md`, `docs/product.md`, `AGENTS.md`, TypeScript/R3F application and domain layers, Rust/Tauri integration modules and existing tests.

## 1. Decision

**Do not start Phase 5 routing features on this editor interaction architecture.**

Keep the valuable existing domain operations and native import pipeline. Refactor **command orchestration, geometry/board coordinates, snapping, pointer input and gizmo rendering** around explicit contracts. The objective is *one source of truth per concern*, without discarding .protocad compatibility or rewriting working KiCad/Rust functionality.

This is a **static source audit**, not an executed Tauri, Vitest or TypeScript verification. The Rust/native subsystem was inspected at module/interface level, not exhaustively audited for security or runtime correctness. Requirements below reflect the product and latest Phase 4 user feedback, even where earlier repository documentation states an older behavior.

## 2. What exists today

| Concern | Existing implementation | Assessment |
|---|---|---|
| Native boundary | `src-tauri/src/kicad/*`, `src-tauri/src/assets/*`, `lib.rs`, native project save/load and recovery | Meaningful modular boundary. Preserve it; avoid a Rust rewrite for an editor state problem. |
| Project model | `src/domain/document.ts`: versioned board(s), placements, footprints, wires and KiCad data | Reusable. Legacy `project.board` plus `boardInstances` and placement/assignment duplication need centralized normalization and invariants. |
| Editing state | `src/app/store.ts` (about 1,004 lines in reviewed feature branch), Zustand `tool`, `editSession`, gestures, selection, board join and wire state | **Not one state machine**. Invariants are spread among unrelated flags and action guards. |
| App orchestration | `src/app/App.tsx` (about 1,807 lines): native IPC, document lifecycle, keyboard handling, browser dragging, modals, menus, commands and viewport presentation | Too many responsibilities. UI can offer commands that the store rejects; effects and transitions have no single arbiter. |
| Rendering | `src/viewport/Board.tsx`, `BoardsScene.tsx`, `PlacedComponents.tsx`, `PhysicalComponent.tsx`, `Workspace3D.tsx` | Valuable cached/instanced rendering, but scene click handlers and model rendering directly control global edit state. |
| Component gizmos | `src/viewport/PlacementGizmos.tsx` | The **same component** is used for one and multiple selections, but group layout is a different path, and sizing depends on computed radius. Rendering, capture, cursor, drag math and document calls are combined. |
| Wire gizmos | `src/viewport/Wires.tsx` | Separate rendering, projection, screen-space scaling, cursor and pointer-drag lifecycle. Similar low-level handling to component gizmos; wire-specific extrusion rules should remain distinct. |
| Placement | `src/domain/placement-validation.ts`, `physical-placement.ts`, `component-leads.ts`, `component-board-transfer.ts`, `component-group-transform.ts` | Good reusable primitives, **inconsistent snap/board frame rules** and anchor-centric behavior. |
| Interference | `component-collisions.ts`, `mesh-collisions.ts`, `diagnostics.ts` | BVH detection exists, but the domain layer imports Three.js and viewport model assets, against `AGENTS.md`'s documented dependency boundary. |
| UI commands | `src/app/command-availability.ts` and independent checks in App/store | The command policy does not include editing modes, selection groups or pending modals. Multiple gates can contradict one another. |
| Verification | Domain/editor Vitest suites and Rust unit tests; archived GitHub workflow `.github/workflows/verify.yml.bak` | Valuable foundation, not proof of current behavior. Must establish a green reproducible baseline and native input acceptance. |

The existing architecture documentation correctly says authoritative CAD state belongs to a millimetre-based versioned document, React Three Fiber owns presentation, and domain rules should not depend on React/Three. **Current dependencies violate parts of that contract**: `src/domain/mesh-collisions.ts` uses Three.js and `../viewport/model-assets`; `src/app/store.ts` imports `useModelAssets` from the viewport layer.

The same problems span older and newer code: `main` already contains the large App, store and separate Wire/Component gizmo implementations. Phase 4 expanded this architecture rather than creating all the underlying issues.

## 3. Verified structural failure modes

**F1 — Mode and selection are coupled.** The store tracks `tool`, `editSession`, `placementGesture`, `activeWireId`, `selectedComponentId`, `selectedComponentIds`, `boardSelectionActive` and `pendingEdgeJoin` independently. A selection can create a Move editing session, while unrelated command handlers and panels still open. Guard checks in `App.tsx`, `command-availability.ts` and `store.ts` disagree. This explains browser dragging blocked by an active Move session, Place All opening when the store later rejects it, and Unplace still subject to session rollback.

**F2 — Snap checks the placement anchor, not all actual pins.** `snapComponent` and `nearestBoardHole` use a single anchor X/Z and board bounds. `component-board-transfer` chooses ownership from that anchor. Group transform chooses one offset from member **anchors**. By contrast, `physical-placement.ts` and `component-leads.ts` already know the exact transformed KiCad through-hole pads. Thus snapping stops when an anchor leaves the board, even while other pins remain on it. This is the wrong geometric predicate for the requested interaction.

**F3 — Outside-to-inside is not a unified drag flow.** Browser drag is implemented in `App.tsx` with a window pointer listener and a projector; component handles use their own pointer/camera math, live previews and commits. Both have mode guards, selection ownership checks and independent board transfer behavior. A staged component can therefore be selectable but unable to complete a transition onto a board. Board projection returns null outside the canvas, not a world-plane location; free staging within the canvas is a different case.

**F4 — Group gizmo sizing looks inconsistent although it uses the same renderer.** `PlacedComponents.tsx` computes a special group layout with a large radius; `PlacementGizmos.tsx` scales by `56 * worldPerPixel / radius`, clamped to a minimum. As group extents increase, scaling can hit that clamp. A separate gizmo implementation is **not** used for group mode, but separate layout and scale formulas make its effective size different. Wire gizmos have a fully separate scaling implementation.

**F5 — Pointer events have no shared arbitration.** Component meshes, board pads, wire handles and component gizmo proxies all participate in R3F hit-testing. Current component gizmo proxies manually assign negative intersection distances for precedence. This is a local workaround, not a formal input layer priority and capture policy. A visible handle may still have inconsistent hover/cursor behavior.

**F6 — Selected model 'outline' is a through-visible feature-edge overlay.** `ComponentSelectionEdges` uses full `LineSegments` with `depthTest:false`, so interior/back edges can appear as a glowing wireframe, rather than a visible silhouette.

**F7 — Multi-board ownership is represented twice.** A placed part has `placement.boardId`, while `componentBoardAssignments` separately records assignment. Also legacy `project.board` coexists with `boardInstances`. Multiple validation/wire paths still refer to `project.board` as though only one board exists. The system needs an authoritative resolution path, not more special cases.

**F8 — History semantics are layered rather than transactional.** Gestures, group operations and mode sessions all push or restore document/history state through independent action implementations. Some operations should automatically accept the active mode; others should become a preview and then commit once. A session snapshot alone does not define valid transitions or ownership of those commits.

**F9 — Physical geometry and visual asset dependencies leak across layers.** Domain code imports renderer model types/Three.js; app store reaches into viewport assets. The document should remain serialization-safe and testable without R3F or GLB loading. Exact mesh queries belong behind an injected geometry service.

**F10 — Whole-product features also need boundaries.** KiCad import, model preparation, the schematic viewer, native file operations, diagnostics, board library, display preferences, camera/navigation and wire editing should remain working while the editor core is refactored. Do not rewrite Rust or collapse unrelated subsystem state into the editor machine.

## 4. Requirements the replacement must satisfy

### 4.1 Selection and modes
- Selection is independent of editing. Single-click, Ctrl/Cmd-click and Ctrl/Cmd+A select objects without creating a document transaction.
- Explicit editing modes are `idle`, `component-move`, `wire-edit`, and `board-join`. Each editing mode owns its active gesture and preview. The UI reflects exactly one active mode.
- Component Move supports one or more selected components. Translation, quarter-turn rotation and flip are atomic, rigid group operations.
- Board Join shows only valid join controls; selecting or moving components cannot leave puzzle handles visible after exit. The detach handle appears at the real shared-edge midpoint when either connected board is selected.
- Green check / Space accepts and exits a mode. Red X / Escape discards the entire session. When a pointer drag is in progress, Escape cancels that drag first, leaving the session intact for a subsequent accept/discard.
- Unplace is a completed command: accept the component edit, unplace, exit Move. Place All launched from Move first accepts Move, then opens its dialog. Invoking a mode-incompatible command must never display a dialog that is guaranteed to fail on submit.
- Place/Unplace selected, undo/redo, Save/Open/New, keyboard shortcuts and context menus use one command decision and state transition policy.

### 4.2 Physical placement and snapping
- Use actual transformed KiCad through-hole pad positions for snap eligibility. **Snapping persists while ANY eligible pin remains within a valid board's drilled region**, even if the component's anchor or most of its body is outside.
- A component becomes freely positioned when **all eligible pins are outside** every relevant board. No ghost pullback. A pad-less/model-less component uses a documented anchor fallback.
- A staged component outside the board must remain pickable and draggable back inside, with exactly the same world-plane drag pipeline as a placed part.
- Snapping selects one rigid translation delta from eligible pad-to-hole candidates, not independent corrections for each pad. Validate pad pitch, drill clearance and possible lead bending separately. Multiple pads can legitimately remain offboard during a preview, while diagnostics report manufacturing concerns.
- The chosen board is resolved in assembly world coordinates, then converted into that board's local grid. Rotated boards and both mounting sides preserve the expected world-facing rotation. Board transfer commits placement and board ownership together.
- Group moves retain EXACT relative offsets; if any member contains an eligible pin over a board, one common offset snaps the group. Other members may remain outside or between holes rather than deform the group. Rotation uses the group centroid. Flip updates the mounting face of every member.
- Give snapping a small hysteresis/tie-break rule to avoid rapid board/nearest-hole oscillation at boundaries, with deterministic nearest-distance selection.

### 4.3 Gizmos, outlines and pointer handling
- One reusable family of gizmo primitives: axis arrow, rotation ring/ball, flip handle, hit proxy, hover/focus indication, axis color and screen-space sizing. Component and wire tools supply different **operations**, not duplicate the underlying pointer/render infrastructure.
- Single and grouped component gizmos use the exact same screen-size algorithm; group extents affect pivot and visible ring radius, **not whether camera zoom scaling is applied**. Thickness, visible length, hover size and hit size are independently tunable constants/tokens.
- Gizmos beat component meshes for hover/click only at their true hit targets; regular component bodies do not show a drag cursor. Use an explicit R3F event-priority/hit layer and pointer capture, not negative raycast distances.
- Selection highlighting outlines only the **visible silhouette/appropriate visible feature edges**, with depth occlusion; do not draw internal/back-face wireframes through solid models. Collision glow stays independent of selection.
- Browser drags, 3D arrow drags and wire drags share pointer lifecycle, cancellation, capture and camera-control suspension, while maintaining their domain-specific geometry calculations.
- User input modes (mouse/trackpad navigation) must not suppress left-panel-to-viewport dragging, modal input, or right-click on an existing multi-selection.

### 4.4 Preserve the rest of ProtoCAD
- Keep KiCad files read-only, .protocad file backward compatibility, GLB cache and import, schematic mapping, physical pad/lead geometry, existing wires and solder, board catalog, project save/load/recovery, diagnostics, manual zoom/navigation and user view preferences.
- Do not infer electrical connectivity merely from 3D geometry. Changing board assignments never silently moves or reconnects existing wires.
- Continue to allow incomplete work to be saved; clearly distinguish hard invalid transforms from warnings and intentionally staged components.

## 5. Target architecture

```text
src/
  domain/
    document/            Schema, migrations, ID/owner normalization, undoable data
    geometry/
      board-frames.ts     THE board<->world coordinate conversion
      component-pose.ts   THE component+footprint transform
      pad-contacts.ts     Pin/lead geometry and candidate eligibility
      snap-solver.ts      One consistent single/group placement solver
      validation.ts       Pure design-rule diagnostics (no React, no THREE)
    operations/
      move-components.ts  Rigid transform and atomic document patch
      edit-wire.ts        Wire-specific extrusion, geometry and terminations
      join-boards.ts      Join geometry, overlap and detach constraints
  editor/
    machine.ts            Discriminated union states and event reducer
    commands.ts           One command registry: availability, transition, effect
    history.ts            Transaction begin/preview/commit/cancel/undo/redo
    selectors.ts          Derive highlighted objects, active mode, handle visibility
  adapters/
    model-geometry.ts     Three/BVH bridge via a narrow geometry-query interface
    native-project.ts     Existing Tauri commands behind a typed port
  input/
    pointer-controller.ts Shared capture, hover, drag, Escape and camera lock
    viewport-picking.ts   Priority and hit ownership: gizmo > object > board
  viewport/
    gizmos/
      GizmoFrame.tsx      Single camera-aware screen-size and orientation wrapper
      AxisHandle.tsx      Shared arrow mesh and hit target
      RotationHandle.tsx  Ring/ball and quarter-turn input
      FlipHandle.tsx      Shared flip handle
      GizmoTheme.ts       Sizes, 1.2 thickness, colors, cursor semantics
    ...                   Existing boards/components/wires become renderers
  app/
    AppShell.tsx          High-level layout only
    ProjectCommands.ts   Save/Open/New/Import command effects
    ...                   Existing dialogs, tree, inspector and schematic
```

This is a logical destination, not a request to rename all files immediately. Prefer incremental extraction and compatibility adapters. Keep Rust `src-tauri` and the model-conversion pipeline intact unless an actual failing contract requires a targeted change.

### 5.1 One editor machine, typed states

```ts
type EditorMode =
  | {kind:'idle'}
  | {kind:'component-move'; session:EditCheckpoint;
     targets:readonly ComponentId[]; gesture:ComponentDrag | null}
  | {kind:'wire-edit'; session:EditCheckpoint;
     activeWireId:WireId | null; gesture:WireDrag | null}
  | {kind:'board-join'; session:EditCheckpoint;
     firstEdge:BoardEdgeRef | null};

type EditorState = {
  document:ProjectDocument;
  selection:Selection;              // Independent of mode
  mode:EditorMode;                  // Exactly one mode
  history:DocumentHistory;
  notices:readonly Diagnostic[];
};

type EditorEvent =
  | {type:'SELECTION_CHANGED'; selection:Selection}
  | {type:'ENTER_COMPONENT_MOVE'; ids:ComponentId[]}
  | {type:'BEGIN_DRAG'; pointer:PointerIdentity; hit:GizmoHit}
  | {type:'UPDATE_DRAG'; worldPoint:WorldPoint}
  | {type:'END_DRAG'}
  | {type:'BEGIN_WIRE_EDIT'; wireId?:WireId}
  | {type:'SELECT_JOIN_EDGE'; edge:BoardEdgeRef}
  | {type:'EXECUTE_COMMAND'; command:EditorCommand}
  | {type:'ACCEPT_MODE'}
  | {type:'DISCARD_MODE'}
  | {type:'UNDO'} | {type:'REDO'};
```

Use a **pure TypeScript reducer / transition function** with typed result and explicit effects. A state-machine dependency is optional, not required. The critical invariant is that invalid combinations are unrepresentable and every command is decided in one place.

### 5.2 Transition rules, authoritative in one registry

| Current state | Request | Transition/action |
|---|---|---|
| Idle | Select, Ctrl-select, Ctrl+A | Update selection only; no transaction |
| Idle | Begin drag selected component(s) | Enter Move, take checkpoint, begin preview |
| Move | Additional Ctrl-selection | Update targets only when not in active pointer drag; remain Move |
| Move | Drag/rotate/flip | Preview and atomic commit; remain Move |
| Move | Space / green check | Commit any completed gesture, clear edit session/selection, return Idle |
| Move | Escape / red X | First cancel an active pointer drag; otherwise restore checkpoint and return Idle |
| Move | Unplace selected | Complete command, accept current Move, unplace in one undoable operation, return Idle |
| Move | Place All | Accept current Move, open Place All dialog; submit executes once |
| Move | Wire / Board Join | Require explicit Accept/Discard, unless an explicitly approved auto-transition policy says otherwise |
| Wire | Complete route | Commit wire geometry, remain Wire if user continues routing |
| Wire | Accept/Discard | Exit/revert according to checkpoint; no false unfinished connection |
| Board Join | First/second edge | Enter/continue join mode, propose/commit join, controls only within mode |
| Board Join | Accept/Discard | Clear join markers, retain/revert changes, return Idle |
| Any mode | Undo/Redo, Save/Open/New | Follow one documented mode/transaction policy, never bypass transition guards |

The command registry MUST also drive toolbar availability, shortcuts, context menus, dialog opening and submit outcomes, not separate ad-hoc checks in each consumer.

### 5.3 Canonical coordinate and snap API

```ts
type SnapRequest = {
  document:ProjectDocument;
  originals:readonly ComponentPlacement[];
  rigidWorldTransform:RigidTransformXZ;
  preferredBoardId?:BoardId;
  footprintLookup:FootprintLookup;
};
type SnapResult = {
  placements:readonly ComponentPlacement[];
  ownerBoardIds:readonly BoardId[];
  state:'snapped'|'free'|'invalid';
  snappedVia?:{componentId:ComponentId;padIndex:number;hole:BoardHole};
  diagnostics:readonly PlacementDiagnostic[];
};
function solvePlacement(request:SnapRequest):SnapResult;
```

The same solver must serve browser drag, single gizmo drag, group gizmo drag, placing staged parts, board transfers and automated placement where appropriate. Its snap eligibility derives from **world-space pin positions** and board-hole geometry, not only the anchor's bounding rectangle. The converter uses board instance matrices and one source of truth for physical coordinates.

The source of truth for **placed** component ownership is the placement's board ID. `componentBoardAssignments` may continue for **unplaced** components and legacy persistence, but the runtime must never allow contradictory independent owners. Normalize on read/command execution, retain compatible writes and test old saved projects.

### 5.4 Render/geometry ports

```ts
interface CollisionQuery {
  intersects(a:ComponentPose,b:ComponentPose):boolean;
  clearanceMm?(a:ComponentPose,b:ComponentPose):number | null;
}
interface ModelGeometryProvider {
  getFootprint(id:FootprintId):PhysicalFootprint | undefined;
  getModelBounds(id:FootprintId):Bounds3 | undefined;
}
```

The Three/BVH implementation is an **adapter** behind this API. Pure domain operations do not import `THREE`, React, `useModelAssets` or viewport modules. If an exact model has not loaded, the domain returns a clearly identified fallback/check-unavailable status, not an invented collision result. Diagnostics and placement policy read the same authoritative decision.

### 5.5 Shared gizmo and event ownership

A common visual handle family owns geometry, tokenized sizing/colors, hit proxies, cursor, hover, pointer capture and screen-space projection. Domain-specific controllers provide axis constraints, wire extrusion, rotation/flip snap and transaction intents.

Separate **screen size in pixels** from **physical size in millimetres** and **interactive hit size**. Group gizmos use the same scale calculation as single gizmos; the group pivot and extent merely provide context. Occluded gizmo handles must be pickable without making unrelated component meshes click-through outside the proxy bounds.

## 6. Safe migration sequence and implementation gates

| Gate | Work | Required proof before next gate |
|---|---|---|
| 0. Baseline | Run typecheck, Vitest, frontend build and Rust tests. Capture failures; add native Windows and Mac mouse/trackpad smoke results. Restore an actual active verification workflow rather than relying on `.bak`. | Reproducible baseline with failures identified; no unverified “passes”. |
| 1. Domain coordinates | Centralize board/world transforms and component pose. Add pad-aware snap solver; replace all caller-specific anchor snap logic. Fix outside-to-inside staging and multi-board transfers without UI redesign. | Pure tests with anchor off-board/one pin in, all pins out, re-entry, rotated boards and cross-board transfers. |
| 2. Editing machine | Introduce typed reducer, command registry and transactional history. Adapt legacy store actions behind a compatibility facade. Move browser/toolbar/modal/keyboard guards behind one transition API. | Exhaustive transition tests, including Move→Unplace, Move→Place All, Board Join→component click, Space/Escape and undo/discard. |
| 3. Pointer controller | Extract browser and 3D pointer capture, viewport projection, hover priority, camera suspension, Escape cancel and release handling. | Mouse and Mac trackpad drag from panel and off-board into board, across camera changes and overlapping gizmos. |
| 4. Shared gizmos | Extract common scale/color/meshes/hit targets; reuse for component and wire editors, with specialized operations. Fix selection outline silhouette. | Single/group gizmo maintains consistent apparent size as zoom changes; no hit stealing; no green internal wireframe. |
| 5. Scene integration | Convert boards/components/wires to dispatch events and render derived machine state only. Remove old `tool`+flag synchronization after successful migration. | Join icons disappear on exit; modal action outcomes match enabled commands; no contradictory state. |
| 6. Regression and compatibility | Confirm KiCad import, schematic selection, model cache, boards, wires, solder, diagnostics, save/reopen/recovery, legacy projects, undo/redo. | Full tests/build plus actual native interaction acceptance and no loss of persisted geometry. Only then close Phase 4 and begin Phase 5. |

**Do not rewrite the entire app in one commit.** Each gate should be its own focused PR/commit series and keep the application runnable. An intermediate adapter may temporarily coexist with the old store, but the new state machine is authoritative as soon as a tool is migrated. Remove superseded code rather than leaving parallel implementations indefinitely.

## 7. Non-negotiable acceptance cases

| Scenario | Expected |
|---|---|
| The component anchor is outside, but one transformed through-hole pin is still over a drilled board hole | Still eligible for snapping |
| The last eligible pin leaves every board | Free placement, no residual magnetism |
| Component staged outside, dragged back onto board | Picks correctly, snaps, commits |
| Multi-selection partly on-board, rest outside | Group preserves rigid spacing and snaps using any eligible member's pin |
| Single/group gizmo at near/far camera zoom | Same shared apparent sizing behavior and visible hit affordance |
| Arrow overlaps imported GLB | Hover/cursor and drag target the arrow, not the mesh underneath |
| Right click selected component | Selection and active mode are retained |
| Board join, then click component | Component cannot steal join mode; no lingering icons after Accept/Discard |
| Move, then choose Unplace | Unplace commits once and exits Move; later X does not restore it |
| Move, then Place All | Move auto-accepts; modal submission actually places, no false success |
| Begin a mode, perform several edits, Discard | Entire mode checkpoint and histories restored |
| Save and reopen mixed old/new boards and staged components | Positions, ownership and wire geometry preserved |
| Import/prepare model while editing | Rendering may update, but stable document/selection/machine identity does not change |

## 8. Scope decisions

**Reuse**: existing domain wire extrusion, board geometry, KiCad parser and footprint model, GPU rendering primitives, glTF/GLB conversion, cached assets, native recovery and project save/load, Vitest unit test strategy.

**Refactor**: editor state/commands, pointer lifecycle, pad-aware snapping, board coordinate mapping, selection/event ownership, gizmo visuals, model-geometry adapter and legacy document normalization.

**Defer**: autorouting, new electrical connectivity semantics, exact solid-containment/collision-clearance manufacturing checks, arbitrary 3D component motion, and unrelated Rust subsystem rewrites. These are not preconditions for a sound interaction architecture.

## 9. Definition of done

Phase 4 is not complete when individual screenshots look correct. It is complete when **every interaction is backed by a documented transition, a pure geometry/command rule, a single undoable transaction model and a reusable renderer**, with green automated checks and native mouse/trackpad acceptance. A new Phase 5 command must add an event/operation, not another ad-hoc `tool`, modal or raycast guard.
