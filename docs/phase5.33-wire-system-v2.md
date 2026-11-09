# Phase 5.33: Wire System V2 and Unified CAD Selection

> **Status: V2 code cutover present on `phase5.33-wire-system-v2`, acceptance outstanding.** The branch includes integrated selection, physical wiring, connection, segment, cutting and electrical code, but `npm run verify:local` and native desktop acceptance have not been completed here.
> Captures the requirements agreed on 9 November 2026 and the current implementation state. Do not mark the phase released until the completion gates and native interaction checks pass.
>
> **Baseline:** the Phase 5 electrical-intelligence work on `phase5-electrical-intelligence` (PR #19), currently not merged into `dev`. Implementation is proceeding on dedicated branch `phase5.33-wire-system-v2` based on the Phase 5 branch, currently as a draft and not ready to merge.

## Implementation checkpoint (9 November 2026)

**Code present on the Phase 5.33 branch:** shared semantic viewport selection, persistent physical hole targets, wheel and hover overlap cycling with icons, render-only substrate, contextual W, single V2 physical wire schema (no net ID or legacy migration), anchored start and destination completion, endpoint retraction, underside-UP termination, shared geometry/collision checks, direct segment elevation gizmos, signed level labels, automatic two-cut removal of floating sections, a derived electrical graph and net-oriented browser hierarchy. The old route-drag, wire-editing and wire-route modules are no longer in the current branch tree. Existing regression tests cover key physical operations and atomic edit-session undo/redo.

**Local testing feedback update (9 November 2026):** Pliers appears only while the Wire edit session is active. A single click can split a physical wire at a 3D point along a conductor, without requiring two cut positions. Two-cut isolation remains available by holding Shift on the first cut. A two-ended wire becomes two anchored, open-ended pieces; an unfinished wire keeps its anchored side and discards the unanchored offcut because the document does not persist free-floating conductor scraps. Pliers shows a scissors cursor and a translucent-red 50% opacity cut plane perpendicular to the current wire segment. Hovering a wire displays alternating black/yellow diagonal construction stripes. Wire mode prioritizes wires over pads and components, supports distinct vertex/edge selection, Ctrl/Cmd additive geometry selection, and Shift-click whole-wire selection. Selected internal segments can be moved together with anchored endpoints fixed. Sibling gizmo arrows dim 50% during hover and 90% during an active drag.

**Simplification (9 November 2026):** The user removed the detached-piece retention workflow entirely. Single cuts and Shift two-cut isolation now discard every fully floating fragment automatically. The optional Keep/Delete dialog and reconnect-middle choice are removed from the code and test contracts. 

**Additional hardening in this pass:** collision-checked raised dogleg fallback when both one-bend routes are blocked; mutual collision validation between all pieces created by a double cut; and automatic two-cut removal validated by the same geometry rules as the commit. Corresponding regression tests have been added.

**Manual checkpoint:** [Phase 5 native testing, one case at a time](phase5-native-testing-checkpoint.md). The vertex drag regression is case 11. Cases 10, 13, and 31 additionally verify that straight vertices persist after deselection and that Save reviews and merges them.

**Outstanding acceptance:** `npm run verify:local` (TypeScript, frontend tests, production build and Rust tests), native mouse/trackpad behavior on macOS and Windows, complete interaction matrix from §5.33.8, and resolving any failures. The draft PR must remain unmerged until these gates pass. GitHub Actions remains disabled and backed up as `.github/workflows/verify.yml.bak`.

## Goal and non-negotiable decisions

Replace the legacy wiring implementation with one physically coherent, interactive wiring system. Treat the old source as an algorithm and behavior reference, **not** a framework to keep patching or run alongside V2.

- **No legacy wire migration, compatibility layer or legacy state preservation.** ProtoCAD is in active development and there is no saved wire state worth retaining. Introduce the new document schema and remove obsolete wire data/contracts and tests at cutover. Do not add a parallel wire runtime.
- Preserve the rest of ProtoCAD: Tauri/React/Three.js, read-only KiCad import, multi-board placements, component Move, native project workflow, and one application-level Accept/Discard/Undo/Redo contract.
- The **physical assembly document** owns wire geometry, anchoring and explicit solder. The electrical graph is **derived**, never a second mutable netlist.
- The **viewport** owns rendering and hit-testing, not validation or electrical identity. Every wire operation uses one validated proposal/preview/commit path.
- The **green board substrate is render-only for viewport hit selection**. A board can still be selected from the Assembly Browser/editor. Board holes, copper pads and component pins remain individually pickable.
- **No new modal confirmation for ordinary Move, wire extrusion or segment edits.** One existing edit-session Accept/Discard operation governs committed changes. Cutting commits immediately when the result is physically valid, within the existing edit session.
- **GitHub Actions remains disabled:** the workflow is backed up as `.github/workflows/verify.yml.bak` on the Phase 5 branch. Use `npm run verify:local` and report logs instead of consuming Actions quota.

## Architecture and ownership

```text
CAD Interaction Core (shared by all 3D tools)
  raycast -> semantic candidates -> priority -> selection / overlap cycling
  pointer ownership + camera navigation hand-off
                       |
                       v
Wire Editor Controller (one interaction state machine)
  creation | endpoint extrusion | segment move | cut | resolve connection
  snapshot -> preview -> accept / discard
                       |
                       v
Wire Engine V2 (pure TypeScript, independent of React and Three.js)
  geometry + orthogonal bends
  connection and hole resolver
  physical collision and clearance validator
  route completion / one-bend preference
  segment height / offset solver
  cut / split / anchor topology engine
                       |
                       v
Physical Project Document (authoritative)
  wire 3D points + physical anchors + endpoints + explicit solder contacts
                       |
                       v
Derived Electrical Graph
  known KiCad nets + connected physical groups + faults + airwires
                       |
                       v
Nets Browser / Properties / 3D overlays
```

Proposed code ownership (names may be adjusted during implementation; boundaries must remain):

```text
src/cad-interaction/
  selection-resolver.ts
  selection-controller.ts
  overlap-cycler.ts
  pointer-ownership.ts
  viewport-selection.tsx

src/wiring/
  model/          wire.ts, document.ts
  engine/         geometry.ts, collisions.ts, connections.ts,
                  routing.ts, segments.ts, cutting.ts, electrical.ts
  editor/         wire-controller.ts, wire-state.ts, wire-transactions.ts
  viewport/       WireScene.tsx, WireGizmos.tsx,
                  WireSegmentGizmo.tsx, WireElevationLabel.tsx
  ui/             WireProperties.tsx, NetHierarchy.tsx
```

The shared selector must not know what Move, Wire or Cut means. It resolves *which object* the user intended. The owning tool/controller resolves *what action* follows.

## 5.33.1: Unified CAD Selection Core

**Board picking.** Remove selectable board-substrate raycasts entirely, not just lower their priority. Keep board selection through the editor/browser. Render geometry and board-hole targets are separate. No user action on empty green board may secretly select it.

**Semantic raycasting.** Intersect genuine selectable geometry and model occluders, but restrict the resulting pointer hits to the nearest visually accessible surface layer, with a small tolerance for wire vertices/edges. Meshes behind a rendered board or component must not be interactable through it. In Wire mode the active conductor wins only among near-coplanar candidates, never through a solid visible obstruction. The raycaster far bound follows the actual current boards, wires, and component envelopes rather than remaining fixed to the camera's maximum far plane.

Priority (highest first):

1. Active gizmo hit handles.
2. Real physical pad/pin/board-hole targets.
3. Physical wire segment targets.
4. Component/footprint bodies.

**Wire edit mode override:** gizmo handles remain first, but physical wire segments rank above pads and component bodies. A single wire target is selected immediately without an overlapping-hole popup. Multiple overlapping wires remain selectable through the ephemeral picker.

Actual camera-ray distance determines the visible picking layer first; selection priority resolves only closely overlapping targets. The overlap cycler is intentionally restricted to that near layer and must never expose distant hidden pads or components. Component hover materials and wire hatch overlays are noninteractive visual layers, not replacement picking meshes. Wire edges and vertices retain distinct identities within the same surface layer.

**Ephemeral overlapping selection, current interaction:**

- User clicks at a point with several semantic candidates. The top-priority candidate is **selected immediately** and a small list appears **at the cursor**, already highlighting that candidate.
- The mouse wheel cycles candidates in the displayed priority order. **Each wheel step immediately changes the current selection.** No second click, confirmation button, Enter key or selection-commit action is required.
- The popup is pointer-interactive, with distinct icons for top-face holes, underside holes, wires and components. Move the mouse into the list and **hover an item to select it immediately**, or optionally click it to select and close the list. Neither requires a separate confirmation.
- Small pointer movements from the original click into and around the popup are tolerated. Move well outside both the popup and the click point: the list disappears, **keeping the currently selected item**. The boundary is based on measured popup bounds rather than a tiny movement threshold.
- Press contextual `W`: use the currently highlighted selection, whether chosen by wheel or hover, immediately perform that action, and dismiss the list.
- Escape has **no special handler or effect on the ephemeral selector**. It is not a modal, persistent panel or sticky menu.
- While the list is present, **wheel zoom is locked** and wheel input is exclusively owned by candidate cycling. Normal camera zoom is restored when it disappears; pointer/controller cleanup must always restore input ownership.
- Single-candidate clicks select normally with no popup. Cycling never changes document geometry/history; it only changes transient semantic selection. The list is informative, not itself the authoritative selection state.

**Contextual W and toolbar actions:**

- Selected component/footprint or component group + `W`: enter Move on that selection.
- Selected physical wire + `W`: enter Wire editing.
- Selected physical hole/pin + `W`: start an anchored wire from that target.
- No relevant selected target + `W`: no operation.
- Move toolbar button remains *pick-first*; Wiring toolbar button remains *pick-first*.
- Hovering, clicking, accepting/discarding editing, clicking empty space, focus loss/regain and changing tabs must **never disable pad hit targets**.

**Known regression to eliminate:** In current `Board.tsx`, hole hit targets and hover are suppressed when `activeWireId` exists, so editing/extrusion can make pads stop responding. `contextual-w.ts` currently does not support `kind: 'hole'`. `Workspace3D.tsx` clears selection on canvas pointer misses, and `store.ts` conflates selection, active extrusion and edit-session state. V2 must not replicate this coupling. The user has also observed the pad selection loss after other interactions or possible focus changes, but that intermittent repro is **not confirmed**. Test those scenarios explicitly.

## 5.33.2: Physical Wire Model and Transactions

Replace the old `WirePath` contract with V2 data expressing:

- Stable wire ID, insulation diameter and ordered 3D polyline.
- Explicit starting connection (valid board instance, drilled hole, and face).
- Endpoint state `open` or explicitly connected to a board hole/face.
- Explicit intentional solder junctions where supported, independent of visual proximity.
- Derived, *not permanently cached*, physical-to-KiCad net association.

All committed wires must have **at least one real board anchor**. An open far end is allowed; a completely free-floating conductor is not. An anchor to an empty board hole is mechanically valid without implying a known KiCad net. A pin maps via its actual physical hole, not by saving a permanent KiCad component ID as the wire anchor. Multi-board ownership and rotated board transforms must be explicit.

Wire editor state must distinguish: idle selection, anchored creation/open endpoint, editing an endpoint, editing a segment, cutting, and resolving a connection. **Selected wire is not synonymous with actively extruding wire.** No booleans scattered across unrelated renderers should determine which hole meshes exist.

All gestures start from an immutable document snapshot. Pointer movement generates a transient candidate, with live collision/connectivity preview. Accept commits **one atomic history change**, Discard restores the original. Do not push document history on every pointermove. The existing single checkmark and Escape-based edit-session discard remain the shell-level controls, separate from the ephemeral overlap selector.

**Near-hole completion fix:** When the open tip has already descended toward the board, the resolver may retract its provisional final lead before attempting the shortest valid path. It can connect directly to a hole beneath the tip or approach a nearby hole above the board and descend only at the hole. Every candidate must pass substrate, wire and component validation.

**Join open wires:** While one conductor has an active open tip, click the open endpoint cube of another to combine them into one physically connected conductor. Both original board anchors are retained and validated. Existing solder references are remapped only if valid; no accidental contact or floating fragment is inferred. Ctrl/Cmd-click retains its additive-selection meaning rather than triggering a join.

## 5.33.3: Anchored Creation, Extrusion and Destination Connections

- Select a hole/pin and press `W`, or activate Wiring and click a hole/pin. A valid physical start anchor is created.
- The tip gizmo can extend, turn and retract an open conductor along the physical board grid. Its preview is validated on each change.
- With an open wire in progress, **click a destination pin or board hole** to complete a geometrically exact connection. Prefer an **at-most-one-bend Manhattan path**, picking the L-shaped orientation consistent with current extrusion direction. Try the other one-bend candidate if blocked; consider additional bends only to avoid a real collision. No over-optimized Manhattan autorouting by default.
- Clicking a destination is the general connection operation. The *special drag-triggered connection* applies when routing on the **underside and pushing the wire UP toward a valid drilled hole**: it snaps, terminates and **stops at the hole**. The gizmo cannot continue pushing wire through to the other side.
- The click and underside-UP cases use the **same connection resolver and resulting connection semantics**. Pulling the endpoint back during editing removes that provisional connection. A completed endpoint may be explicitly reopened for retraction.
- A completed connected route stops active extrusion, but does **not** disable pad picking or the ability to start the next wire.
- Connections exist only where physically valid. No imaginary connection merely because 3D meshes visually overlap.

## 5.33.4: Shared Orthogonal Geometry and Collision Solver

One pure engine validates proposals from manual extrusion, click-to-connect, segment movement, height changes and cut/split results. The old `route-drag.ts`, `wire-editing.ts` and `wire-route.ts` are **reference implementations**, not continuing runtime APIs.

Required invariants:

- Ordered, non-degenerate, valid orthogonal wire sections and bends.
- Fixed attached endpoints unless the operation explicitly detaches/reconnects them.
- At least one valid committed physical anchor.
- No self-intersection or unintended self-contact between nonadjacent sections.
- No improper wire-to-wire physical collision or overlap. Separate-height crossings are permitted only with insulation diameter and clearance accounted for.
- Board substrate clearance, valid drilled-hole entry, component geometry clearance and board-instance transforms.
- Electrical joining only through declared connections/solder, never simply by crossing meshes.
- Rejected candidates may be previewed with an invalid indication but cannot be committed.

A single solver should reconstruct needed adjoining orthogonal bends instead of translating vertices into unintended diagonal segments.

**Pencil tool beside Pliers:** Pencil is a dedicated top toolbar tool, not an action in the contextual S menu. It is available only during an active Wire edit session and is mutually exclusive with Pliers. Hovering the interior of a wire shows a **snapped, non-pickable cube preview** at an eligible vertex location, using the board-hole pitch for horizontal spans and the vertical wire-step increment on upright spans. Clicking creates a permanent collinear wire vertex and an immediately visible neutral cube, but does **not** select that vertex or show a movement gizmo. Unlike actual bend vertices, these straight markers cannot be selected or pulled. They survive deselection, Accept and editing-session changes until Save & Merge All. The original bend solver is retained without the experimentally introduced broad-offset or tight-jog special behavior. Ctrl/Cmd+S remains Save.
**Save review and merge:** Save collects all straight, non-bend internal vertices across every physical wire. The review remains visibly active with disabled controls and a “Saving…” status until native persistence finishes; a successful Save & Merge All removes the cubes from the working document and reports the number merged. If none exist, Save behaves as before. Otherwise the desktop displays a modal with a count, Previous/Next navigation that focuses the active vertex in 3D, glowing red cubes for other redundant vertices, and a glowing blue cube for the active one. Cancel preserves all editable vertices without writing. **Save & Merge All** removes only redundant collinear points, retains wire anchors, physical bends, junction references, and wire IDs, then writes the cleaned project. A failed native save does not mutate the working document. A successful cleanup is a single undoable document revision (or remains within the active Wire edit transaction). The generated recovery snapshot reflects the saved geometry.


## 5.33.5: Direct Segment Editing and Signed Elevation

- On hover, show a diagonal `////` construction-style highlight with alternating black and yellow stripes, independent of permanent wire colour.
- Real bend vertices and edges are independently selectable. An added collinear **Pencil** marker is a nonselectable reference cube, not a bend handle. Ctrl-click on Windows or Cmd-click on macOS adds/removes selectable vertices and edges from a group; Shift-click selects the whole wire. Group movement preserves anchored endpoints.
- **Entering Wire mode or starting a wire automatically shows the existing extrusion gizmo at an active open endpoint.** The gizmo stays attached to the *new final vertex* as a wire is extended. Clicking an open endpoint also activates the arrows explicitly; internal vertices, including corners, are move-only targets, and soldered anchors remain fixed. Vertex selection must not remove this established automatic extrusion behavior.
- Click that segment: its identity becomes the active segment and a **segment-specific gizmo** appears. Remove the manual dropdown/index selection workflow as the normal editor interaction.
- Gizmo supports movement perpendicular to the segment **and vertical movement**. A user can raise a conductor enough to pass multiple other wires beneath it.
- Gizmo arrows show a grab cursor on hover and a grabbing cursor while dragging. Other axes fade to 50% on hover and 10% while a handle is being dragged, including the endpoint extrusion gizmo.
- During drag, rebuild adjoining bends live while preserving anchor constraints. The temporary route and its collision feedback are visible in real time. One checkmark accepts the result.
- Show a visible signed `+N` or `-N` **layer-level label** attached to the active gizmo during vertical tip extrusion and during segment elevation changes. Increment in physically defined wire/clearance-based vertical steps; define the reference consistently for the relevant board face. The label communicates the number of levels up/down, not an unverified clearance guarantee.
- Height change validation accounts for actual conductor diameters and surrounding geometry.

**Properties limitation:** no Segment Editing section, bend insertion/removal buttons or endpoint editing controls appear in Properties. Vertex, edge, group, and extrusion operations are performed directly in the 3D workspace.

**Contextual W on an occupied hole:** show a per-wire 3D disconnect icon instead of starting another conductor. Clicking a connected end removes its attachment and selects the new open endpoint for extrusion. When the chosen contact is the start of a two-ended wire, its route is reversed to retain the other board anchor. A wire anchored only at the chosen hole continues from its already open far tip, since a completely floating wire is not supported by the V2 persisted model.

**Two-stage Escape and discard confirmation:** When Pencil or Pliers is active, first Escape exits that specific tool but retains the Wire edit session. A second Escape exits the edit session. If the editing session changed the document, show a confirmation modal before restoring the original snapshot. Its **Don't ask again** option, set only after confirming a discard, persists locally. Cancel keeps the edits. The toolbar's Discard action uses the same confirmation flow. An unchanged edit session closes without a warning.

## 5.33.6: Pliers Cutting and Topology

The Pliers command is visible only during an active Wire editing session. The scissors cursor and a red plane at 50% opacity, normal to the hovered conductor segment, preview the single cut position. A **single click** cuts at a grid-quantized position on the segment, with vertical lead cuts snapped to physical elevation increments. The red plane uses exactly the same position as the committed split. A two-ended conductor becomes two independent anchored wires with open cut ends; cutting an unfinished wire retains its anchored piece and discards the unanchored offcut because floating scraps are not part of the physical wire document. Cutting is a topology operation, not merely deleting polyline vertices.

**Final cutting rule:** A fully floating piece is always discarded automatically. There is no Keep/Delete dialog, no reattachment of a detached middle piece, and no persisted unanchored wire. A single cut on a wire with one open end retains only its anchored section; cutting a wire connected at both ends retains both anchored outer pieces.

**Optional two-cut isolation:** Shift-click the first position, then click a second position. Both positions snap to valid board-hole grid locations on the selected conductor. The second click immediately removes the middle section, with no confirmation. If the far end of the original wire was already open, its detached far tail is discarded as well. If both original ends were connected, both anchored outer sections survive with open cut ends. Invalid or colliding results are rejected without changing the document.

Each successful cutting operation remains part of **one atomic undoable edit session**. Keep only solder junction references that still touch an anchored surviving section. No floating middle section or detached tail receives an inferred anchor or a fabricated net assignment.

## 5.33.7: Electrical Graph and Unified Nets Browser

Rebuild electrical derivation around explicit V2 anchors and intentional solder. Reuse the *concept* of current `electrical.ts` disjoint-set connectivity, not necessarily its legacy wire contract.

- Derive resolved wire nets from physically attached KiCad pin groups, not just the wire's explicit `netId`. A physically connected `+24V` wire must display `+24V` in Properties even without manual assignment.
- A physical group connected to conflicting KiCad nets raises a **short**; do not pick one arbitrarily.
- Recompute airwires, opens, physical groups, pin status and diagnostics from the same graph. Persist physical construction only, not the derived graph.
- **Remove the standalone Wires browser section**. Under **Nets → net name**, list **Wire 001 → connected component pins**, plus **Unconnected → outstanding pins**. Retain **Unassigned** for physically anchored wires with no derived KiCad net.
- Wire labels use the established naming scheme. Tree selection routes back to the shared semantic selection system and supports wire/segment locating.
- Net colour swatches remain. **Wire Colour Pairs** is a later feature: intended, but pairing semantics remain unspecified and must not be invented in Phase 5.33.

## 5.33.8: Cutover, Removal, Tests and Native Acceptance

Do not ship old and new wire runtimes together. Develop V2 separately, integrate at one deliberate cutover, and delete replaced runtime modules, wire-specific store actions, obsolete UI and tests. Keep clean shared interfaces to component placement, board ownership, KiCad import, diagnostics, editor transactions and rendering.

**Mandatory end-to-end checks:**

| Area | Required result |
| --- | --- |
| Substrate | Never viewport-selectable; browser board selection still works |
| Multi-hit selection | Priority picks immediately; wheel cycles real selection; no second click |
| Cycler lifecycle | Mouse movement or W dismisses; Escape has no special effect; zoom resumes |
| Shortcuts | Selected component/footprint/Wire/pad map to Move/Wire editing/wire creation correctly |
| Input regression | Pad hover and click survive editing, accept/discard, focus loss/regain, clicking empty canvas, and tab changes |
| Creation | Start from top/bottom hole, connected pin, and joined/rotated boards |
| Completion | Click-to-connect uses simplest valid preferred one-bend route |
| Underside | UP reaches valid hole, creates connection and stops; cannot push through |
| Retraction | Detach/undo provisional endpoint connection and recompute net |
| Segments | Hover hatching, click-selection, lateral and vertical gizmos, live preview |
| Elevation | Signed layer indicator for endpoint and segment, correct face-relative reference |
| Collision | Invalid self-crossing, overlapping conductor, component/substrate collision rejected |
| Cuts | Single and Shift two-cut removal, automatic floating-fragment discard, anchor invariants, atomic Undo/Redo |
| Electrical | Net inference, wire tree, unconnected pins, shorts, airwires all agree |
| Persistence | New-schema projects reopen identically; no legacy migration |
| Editor | One valid Accept/Discard transaction, stable focus and pointer/camera ownership |

Run local TypeScript checking, frontend tests, Rust tests, production build and native manual acceptance using `npm run verify:local`; full logs can be shared from `.verification/last-run.log`. Do not claim desktop interactions are verified by unit tests alone. Keep GitHub Actions backed up.

## Implementation sequence and completion gates

1. **5.33.1** Shared selection and input ownership. Complete only when overlapping picks, wheel cycling, viewport substrate exclusion, contextual W and focus/pad regression tests pass.
2. **5.33.2** New physical wire schema, controller and transactions. Complete only when temporary previews never mutate committed geometry, valid anchoring is enforced and accept/discard works.
3. **5.33.3** Hole-target creation, one-bend completion, underside-UP termination and reversible endpoint disconnection.
4. **5.33.4** Shared geometry/collision validator applied to **every** wire operation, including self-intersections and elevated crossings.
5. **5.33.5** Direct segment hover/select, 3D gizmos, height labels and constraint-preserving live previews.
6. **5.33.6** Pliers and atomic topology splits, automatically discarding disconnected floating fragments.
7. **5.33.7** Derived electrical graph, correct Properties assignment and complete Nets hierarchy, no separate Wires tree.
8. **5.33.8** Delete legacy runtime, consolidate tests/documentation, local verification and native acceptance.

**Definition of done:** ProtoCAD has exactly one reliable viewport selection system and exactly one V2 physical wire system. A user can select, extrude, connect, disconnect, edit a segment's height, cut, inspect net membership, save/reopen and undo/redo without lost pad picking, invalid floating wires, accidental self-collision or leftover legacy wire behavior.

## Scope boundaries and planning notes

Included: shared semantic selection, ephemeral wheel cycler, board-substrate exclusion, contextual W including holes, new wire physical model, anchors, extrusion, one-bend completion, UP termination, retract, live segment editing, elevation display, collisions, cutting, nets hierarchy, cleanup and verification.

Excluded: migration from old wire documents; parallel legacy wire runtime; neural/human-like autorouting; full automatic routing in Phase 5.33; and an undefined Wire Colour Pairs design.

This plan intentionally supersedes the **wire-specific architecture and through-board extrusion assumptions** in the earlier Phase 5 implementation document, roadmap, or engineering notes where they conflict. Those documents describe the old implementation or broader phase ordering. Update their specific implementation contracts as code is replaced, without pretending Phase 5.33 has already shipped.
