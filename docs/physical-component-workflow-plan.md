> **Historical Phase 1–4 planning reference (8 November 2026):** Physical component placement and its Phase 4 integration have been merged into `dev` and owner-accepted. This document records original decisions and acceptance details, not current pending tasks. See [roadmap.md](roadmap.md) for new Phase 5–9 work.

# Physical component workflow: implementation plan

**Status:** Phases 1–2 are merged to `main` (confirmed by user). Phase 3 implementation is committed on `feature/phase-3-interactive-placement` and awaits local Windows validation. Phase 4 remains planned. A known model-height alignment issue is tracked in #9.
**Captured:** 2026-11-06
**Scope:** KiCad-backed component geometry, project-scoped model preparation, CAD-style browser/navigation, interactive placement and manipulation, automatic placement and verification.

This document records the agreed target experience and **ordered work items**. Keep it separate from `docs/roadmap.md` so that roadmap milestones do not imply completion. Each implementation slice should have its own tests and focused commits. Avoid presenting unverified features as complete.

## Product decisions and non-negotiable behaviour

- **Footprint-first, not center-first:** KiCad pad positions, drill sizes, mounting holes and model-local transforms define physical placement. Never infer pin-to-hole alignment from an arbitrary GLB origin.
- **One component browser:** All imported components appear in a single tree/list, with a subtle icon showing *placed* or *unplaced*. Do not split them into two sections.
- **Single click selects only:** Clicking a component in the assembly browser must not switch to the schematic. Navigation happens only through explicit context-menu commands.
- **Properties are descriptive, not a second toolbar:** Remove the stray arrow icon in the component detail bar and the improvised `Move on board`, `Rotate 90°`, `Unplace`, and placement buttons from component properties.
- **Contextual actions:** Browser right-click menu exposes `Find in schematic`, `Find in board`, `Place on board`, `View 3D model` (enable only applicable options). Right-clicking a placed component in the 3D viewport exposes `Find in schematic`, `Find in assembly browser`, `View 3D model`, `Flip to other side`, `Unplace` and relevant `Delete` actions. *Deleting a KiCad-imported component from the source schematic is not allowed*: `Unplace` removes only its physical instance. Reserve `Delete` for independent ProtoCad-owned objects.
- **Full models:** Use actual imported 3D geometry and materials in both the viewport and isolated model viewer. If no 3D model exists, show the verified footprint and pads instead of fabricating a device body.
- **Constrained manipulation:** Drag / move only in board X/Z; rotate only around board-normal Y, no pitch/roll or free vertical motion. Offer a separate adjacent flip-side control. Components should remain correctly oriented to the board on either side, including when the camera views the underside.
- **Drag preview:** Dragging from the browser presents a translucent model aligned to the pointer with a footprint-aware hole snap. Release commits; Escape cancels; invalid positions show visual feedback. Dragging an already placed item does not lose its old position until commit.
- **Project loading:** Detect *all unique models referenced by a KiCad project* when opening or importing it, then queue/cache conversion asynchronously. Do not wait until a component is placed. Reuse completed models and prioritise visible/selected components, placement previews and model inspection.
- **Place All:** Place **unplaced** components while preserving manually positioned ones. Aim for compact layout with reasonable wiring/expansion clearance, warn about collisions and unsupported footprints, and leave anything that cannot be safely placed unplaced. `Rearrange All` is a distinct future operation, not a side effect of `Place All`.
- **Stable identity and undo:** KiCad instance UUIDs, reference designators, pad/net metadata, physical transforms and model associations survive save/reopen. Every completed move, rotation, flip, place or unplace is one undoable transaction; a cancelled gesture changes nothing.
- **Source safety:** KiCad projects/libraries remain read-only inputs. Project import/reimport must not silently discard assembly geometry.
- **UI copy:** Explain capabilities and actions, not internal technical machinery or reassuring boilerplate.

## Ordered implementation

### Phase 1: Footprints, models and rendering

**1. Read complete KiCad footprint data**

Import pad numbers/identities, types (through-hole, surface mount, NPTH), drill diameters/slots, pad shapes, offsets, pitches, component outlines, mounting orientation, footprint-local coordinates, and every referenced 3D model with its own offset, rotation and scale. Link KiCad pin-to-net information to physical pad identifiers where unambiguous. Handle libraries, hierarchy and missing references explicitly. Add representative KiCad fixtures and parser tests.

**2. Define the physical component model**

Create a versioned, serializable shape for a logical component with one footprint, multiple 3D meshes, material references, local transformations, optional subassemblies, explicit top/bottom mounting and board-plane anchor. Keep the logical component independent of rendering meshes. Preserve existing `.protocad` assemblies through a documented migration / compatibility path.

**3. Prepare referenced models on project open/import**

Inventory the unique models referenced by the imported project's footprints; resolve library and project-local paths; reuse validated cached GLBs. Queue missing conversions asynchronously without blocking schematic import or interaction. Prioritise currently visible, selected, previewed and model-inspected components. Report individual failures in the existing diagnostics, support retry, and retain optional *whole-library* preparation in Settings with cancel/cache-clear operations.

**4. Replace placeholders with real assembly rendering**

Render the validated models with their materials, footprint-relative offsets, rotations and scales, including correct side and orientation. Preserve selection/highlight/visibility and reuse shared geometries efficiently. Show pads/footprints when a model is missing and distinguish missing-model diagnostics from valid unmodeled components.

**5. Isolated 3D model viewer**

Add a `View 3D model` modal with a separate 3D canvas, materials, multiple submeshes, orbit/pan/zoom, fit-to-model, reset orientation, useful lights and optional footprint/pad overlay. Avoid mixing model inspection camera state with the main assembly camera.

### Phase 2 implementation notes, pending validation

The existing feature branch now provides:
- One unified component tree under **Components**, with a placed/unplaced status icon rather than separate categories, move buttons or placement labels.
- Single-click selection that does not change the active view. Context menus on browser components expose Find in schematic, Find in board (only when placed), Place on board (only when unplaced), and View 3D model.
- Right-click on a model in the 3D assembly exposes Find in schematic, Find in board, Find in assembly browser, View 3D model, Flip to other side and Unplace. KiCad-backed components cannot be deleted from their source; Unplace only removes the assembly placement.
- The Property inspector remains descriptive, without component Move, Rotate 90°, Place or Unplace buttons. Its small collapse-arrow button was removed.
- Find in board explicitly activates the assembly tab, preserves current camera orientation, re-targets the orbit controls at the part anchor and retains selection highlighting.
- Find in assembly browser reopens the panel if closed, clears a conflicting filter, expands Components, and scrolls to the selected row. Selecting a schematic symbol also reveals its matching browser entry.
- Flip to other side commits a single undoable change without altering the component's anchor hole or 90-degree rotation; regression tests cover undo and redo.

**Manual verification required:** Verify right-click model picking with real imported GLB parts, correct context-menu placement at screen edges, navigation after switching tabs, selection/filter behaviour, flip/unplace undo and reopening assemblies. GitHub Actions remain paused at user request; use `npm run tauri:dev:checked` on Windows.

**Known separate issue:** [#9](https://github.com/tricko3D/protocad/issues/9) tracks a real 3D model floating above the board and pins not entering holes. Phase 2 does not change the model transform or claim that this geometry issue is solved.

### Phase 2: Browser and navigation

**6. Unify browser and simplify inspector**

Merge placed and unplaced lists into one KiCad component list; show placed-state icon only. Single-click selects without navigation. Remove the detail-bar arrow and all movement/placement action buttons from properties. Keep relevant pad/net/model information as read-only properties.

**7. Right-click component context menus**

Add browser context actions: `Find in schematic`, `Find in board`, `Place on board`, `View 3D model`. Add viewport right-click actions for placed objects: `Find in schematic`, `Find in assembly browser`, `View 3D model`, `Flip to other side`, `Unplace`, plus `Delete` only where semantics are safe. Selection should remain coherent across panels. Disable or explain inapplicable actions.

**8. Explicit, reliable two-way navigation**

`Find in schematic` selects the appropriate sheet and symbol; `Find in board` focuses/frames the placed component without moving it; `Find in assembly browser` scrolls to and selects its row. These commands should not alter physical placements or the source schematic.

### Phase 3 view visibility and SolidWorks-style display modes

- **3D Assembly tab-bar Eye menu:** independently toggle **Footprint component
  side** and **Footprint solder side**, 3D components and their solder/lead
  visuals, wires, board and reference grid. Solder side is enabled by default;
  both may be shown together, and footprints remain visible independently
  of component-mesh visibility. Earlier single Footprints preferences migrate
  to the solder-side setting. Existing board-eye and grid shortcut share the same state. Hiding
  an actively manipulated component or wire safely cancels the gesture.
- **Cube menu:** Shaded (original GLB material lighting), Unshaded (flat
  unlit colors), Wireframe (triangle lines), and Transparent with edges
  (transparent surfaces overlaid with stronger feature outlines). The latter
  uses `THREE.EdgesGeometry` with a 30° crease threshold and caches
  geometry per source mesh to avoid recomputing or exposing most triangle
  seams produced by the tessellation pipeline.
- Modes apply to placed 3D parts, board, wires and solder/lead geometry.
  Gizmos, clicking/hole picking and camera manipulation remain functional.
  Visibility and shading are **per-device UI preferences**, persisted locally,
  and never mutate the authoritative project document or KiCad source.
- Fixed shaded-material loss on return from other display modes. The board
  pads previously reconstructed shared-geometry instanced meshes on every
  style change and disposed resources still in use. Their instances and
  individual ring geometries now stay mounted, while declarative materials
  change. Cached feature-edge lines also prevent auto-disposal on toggles.
  Removed the unnecessary tessellation explanation from the Cube menu.
- Added regression tests for independent layer toggles, both physical face
  positions, legacy settings migration, corrupt preferences,
  all display material variants and reusable feature-edge geometry.
  This is committed but awaits real Windows/macOS visual and build testing.
  GitHub Actions remain intentionally disabled.

### Phase 3 opposite-face virtual footprint silkscreen

- When a KiCad component is placed on the **top**, an aligned footprint
  guide appears on the **bottom**. When mounted underneath, the guide
  appears on top, remaining readable from that side.
- The guide includes imported KiCad silkscreen geometry where present
  (with fab/bounds fallback), pad outlines and **pad numbers**, the
  component **reference and value**, and available KiCad **pin net labels**.
  Unconnected placeholders are suppressed rather than displayed as
  misleading signal names.
- The guide follows exact anchor-pad translation and 90° component
  rotation, including temporary placement previews. It disappears for
  components staged off-board.
- It is rendered as a single transparent canvas texture per component and
  is invisible to 3D picking, leaving physical drilled holes selectable
  in Wiring mode. Its appearance is illustrative: no paint is written to
  the KiCad PCB or the physical perfboard, and connectivity is not inferred.
- Unit tests cover numbered pins, signal labels, source geometry precedence,
  outline fallback, bounds around long labels and geometry paths.

### Phase 3 soldered component leads

- Committed placed KiCad through-hole components automatically show a
  narrow metallic lead through each assigned drilled perfboard hole, plus
  solder fillets on both faces. Joint shapes match the existing Wiring
  model's solder rendering and remain non-pickable in Wire mode.
- Footprint-pad coordinates determine physical hole assignment. Short
  bent lead segments are visualized when pads have a slight pitch mismatch
  (e.g. a 3.5 mm radial capacitor lead pitch on a 2.54 mm perfboard).
  A bend is permitted only within **1.15 mm**, clamped below half the
  actual board pitch. The validation warning describes the bend but does
  not prevent placement.
- No automatic solder is drawn for large offsets, oversized drills,
  unplated mounting holes, surface-mount pads or staged off-board parts.
  Do not silently create incorrect pad-to-hole connectivity. Existing
  wire-hole solder caps are reused instead of stacking a second set,
  and repeated component-pad holes are flagged as possible conflicts.
- Imported manufacturer 3D models are not physically deformed, so the
  bent metal segment is an **illustrative visualization** aligned to the
  actual footprint pad center. This does not provide electrical/net
  connectivity or manufacturing-grade lead-forming verification.
- Regression tests cover 3.5 mm / 2.54 mm offset mapping, all four
  rotations, underside placement, off-board staging, NPTH/SMD exclusion,
  drill size and excessive bending.

### Phase 3 usability fixes: context menus and wire gizmo drag

- The standard WebView **Reload / Inspect Element** context menu is
  prevented throughout the application, without stopping right-click
  propagation to ProtoCad's own menus. Native selection and text-field
  context menus remain available in inputs, including readonly controls,
  and text-editable regions. Ordinary app labels and schematic artwork
  cannot be selected, including under macOS WebKit.
- Right-clicking a **mapped KiCad schematic symbol** opens the existing
  custom ProtoCad component context menu. Right-clicking blank sheet
  space opens a compact ProtoCad Fit schematic / Zoom in / Zoom out menu.
  Previously the native WebView menu appeared on the sheet.
- Dragging any **active wire's six direction arrows** temporarily disables
  OrbitControls, even in Trackpad mode where left-drag otherwise rotates
  the camera. Disable controls immediately on pointerdown; the transient
  store flag preserves the lock until pointerup/pointercancel. Wire finish,
  tool change, and assembly load clear the flag safely.
- All visible **Create Wire** labels are now simply **Wiring** (W), including
  the toolbar and shortcut menu.

Added regression tests for the global context-menu policy and wire
drag camera-lock lifecycle. Changes are committed but still require
local Windows/macOS interaction tests. GitHub Actions remain disabled.

### Phase 3 interaction revision, pending local verification

Follow-up screenshots and CAD-style controls led to these revisions:

- **Board-wide snapping, no off-board attraction.** As long as the pointer's
  anchor is anywhere within the physical board outline, it snaps to the
  nearest drilled hole. Outside, the anchor remains freely positioned, with
  no magnetic pull back onto the substrate. Both arrangements preserve their
  exact recorded position after save/reopen.
- A **compact rotation ring, centered on the visible GLB body in all three
  dimensions**, not on pin 1. The ring sits at the model's midheight.
  It has a **single draggable ball**, not two tangent arrowheads.
  **Rotation is strictly quantized to 0°, 90°, 180° and 270° at every
  pointer update**, never magnetically attracted while allowing free yaw.
  The ball and actual GLB jump together in 90° increments, selecting the
  next quarter-turn at the 45° midpoint. No intermediate free rotation
  is shown or saved. The drag angle is recovered from the perspective-projected
  ring ellipse rather than a naive screen-space circle. Older saved
  free-rotation documents can still load; the next rotation replaces the
  old angle with a quarter-turn.
- Four red/blue X/Z arrows sit at the component's physical **base**. The flip
  indicator sits **above the top**, with a faded arrow showing the current
  mounting normal and a green arrow pointing to the opposite board face.
  The selected item's GLB bounds are cached so the controls do not re-traverse
  every mesh on every pointer movement.
- **Hover highlights** a component in the actual 3D scene without modifying
  shared GLB materials. Clicking a 3D component selects it and activates its
  movement controls. Clicking empty canvas deselects.
- Right-click offers **Lock placement** or **Unlock placement** for a placed
  component, and hides transformations when locked. Locked objects remain
  selectable and inspectable, but cannot be dragged, rotated, flipped or
  unplaced. The saved lock flag is undoable; the browser shows a small lock
  icon and avoids grab cursors for fixed objects.
- **Select** and **Move** remain distinct ribbon tools, but a deliberate
  click on a 3D object activates Move. Rotation is performed through the ring,
  not a standalone Rotate button. Place is not a standalone tool. Menus,
  command search and toolbar hide inapplicable actions.
- Delete/Backspace and context Unplace open a custom in-app confirmation
  before removing only the physical placement. The source KiCad component
  remains, and undo can restore it.

New regression tests cover full-area board snapping versus off-board staging,
cached model bounds and vertical ring/base/top positions, continuous yaw,
angular wrap, locks and undo/redo, and context-menu availability. **This
revision is not yet locally compiled or interaction-verified on Windows.**

### Phase 3 implementation notes, pending local verification

The new feature branch implements items 9–11:
- A browser component row supports pointer-dragging into the 3D assembly, including when starting from a schematic tab. After crossing the drag threshold, the assembly view activates, the actual GLB component becomes a translucent preview, and its **chosen KiCad anchor pad** snaps to the nearest board hole.
- Preview placement resolves top versus bottom using the actual camera position and a ray intersecting the physical board plane (Y=0 for top or -board thickness for bottom). The model is never moved up/down as a free degree of freedom.
- A placed selected component has **true 3D manipulation handles**, visually matched to the wire gizmos. Four coloured X/Z arrows constrain translation to one board axis at a time, a draggable 3D torus rotation ring snaps to 90° Y turns, and a small 3D two-sided puck flips mounting sides. There is no floating HTML button menu. Axis dragging uses the camera-projected board-hole pitch, so angled views can still snap predictably. No tilt or vertical translation is offered.
- During a gesture, candidate transforms and validation are **transient** in the editor store and never saved/recovered as edits. Drop commits only if a valid on-board candidate exists, creating one undoable history entry. Escape, pointer cancellation, and dropping outside the board restore the original component without changing project history.
- Placement validation checks through-hole pad alignment to the actual grid (0.20 mm centre tolerance), drill compatibility, outlines extending past board edges, coincident holes on both faces, possible same-face courtyard/body overlap (2D envelope approximation), unknown footprint geometry and wire/solder-joint conflicts. Ambiguous physical constraints generate visible warnings rather than being represented as electrical DRC results. Placement inside the drilled area is permitted even if a warning is shown.
- Pads without numbers (e.g. NPTH mounting holes) are validated individually, not by the first matching pad number. Direct place/move/rotate/flip operations also use the validator.
- New Vitest cases cover snapping, all four rotations, both board faces, drill and pitch mismatches, edge overhang, approximate collisions, wire intersection, duplicate unnumbered pads, transient cancellation, commit history and undo/redo.

**Limits:** This is not precise 3D mesh-mesh collision detection and does not establish electrical connectivity. Full mesh/side intersection can only be reliably checked against physically calibrated model transforms, so the known floating-pins issue [#9](https://github.com/tricko3D/protocad/issues/9) remains separate. Full collision/placement acceptance still requires running `npm run tauri:dev:checked` on Windows and testing actual imported KiCad footprints from top and underside. GitHub Actions remain disabled by user request.

**macOS build support (unverified):** `npm run build:mac` runs toolchain checks, generates macOS icons, runs JS/Rust tests and builds `.app` + `.dmg` on a Mac. `docs/macos-setup.md` documents requirements. The macOS Tauri bundle targets and KiCad application/SharedSupport/config path detection have been added; no Apple hardware build or signing/notarization has been verified yet.

**Phase 4 not included:** Place All, automatic packing, model job resilience and the end-to-end release verification. No GUI changes should imply those features exist.

### Phase 3: Manipulation and layout

**9. Browser-to-3D drag placement**

Provide pointer-driven translucent preview with real geometry and pads, hole snapping from compatible pad/anchor positions, footprint-aware placement checks, Escape-to-cancel and release-to-commit. Support placing on either face based on the face the camera is viewing. Preserve normal selection/context menus and camera controls.

**10. Constrained viewport gizmos**

When a placed part is selected, offer an X/Z-only move gizmo, board-normal Y rotation handle and nearby flip-side action. Show sensible orientation from front or back view, ensure pad/mounting geometry stays properly aligned, and treat each completed gesture as one undoable edit.

**11. Validate placement and collisions**

Check pad-hole compatibility, hole pitch, clearance, drill constraints, overlap between solid bodies, edge overhang, reverse-side interference and conflicts with relevant wires or occupied holes. Start with understandable visual warnings rather than blocking every unconventional placement. Never claim electrically valid contact solely because meshes overlap.

**12. `Place all components`**

Add a browser/assembly command to automatically place all *remaining* parts. Respect footprints, occupied positions, previously placed parts, both board faces, clearance and likely wiring access. Provide readable results explaining unplaced/invalid parts. No implicit movement of existing manually placed components. Keep `Rearrange All` separate for future work.

### Phase 4: Persistence, resilience and verification

**13. Coherent state, undo/redo and persistence**

Selection, visibility, reference mapping, transforms, top/bottom side, placed status and serialized model associations remain coherent across navigation, editing and project reopen. Use one history entry per completed gesture, none for cancelled preview. Handle KiCad reimports without destroying manual layout.

**14. Model job recovery and memory use**

Make missing/failed models individually retryable and easy to diagnose; show non-blocking per-model loading states. Deduplicate shared model conversion and memory loading; restore geometry when required, and release resources no longer needed. Keep bulk cancel and cache-clearing behaviour safe.

**15. Test the complete workflow**

Add tests for footprint/UUID/pad mapping, model-local transformations, material/GLB loading, both board faces, snapping, gizmo constraints, preview cancellation, context menus, focus navigation, saving/reopening, placement validation and automatic packing. Verify Windows Tauri native builds and representative real KiCad projects; do not conflate passing CI with actual runtime 3D conversions.

## Phase 1 implementation notes, pending validation

The current feature branch implements:
- Read-only KiCad footprint parsing for pads, drills, basic fabrication/courtyard contours and each model's transform. Footprints are saved optionally in the existing assembly schema, so older projects remain readable.
- A shared physical coordinate frame and tested pad-anchor world transforms on top and underside.
- Asynchronous conversion of each unique project footprint on opening/importing a project, using the existing validated GLB cache. Missing models produce fallback footprint geometry.
- Binary transport of validated local GLB cache entries to the desktop renderer, scene-node cloning, model materials and a separate orbitable 3D model inspection dialog.
- Recovery of physical footprint definitions from the native model preparation result for legacy documents without `kicad.footprints`.

Not yet validated: complete real-model appearance, scale and arbitrary KiCad 3D rotation on a Windows KiCad installation. GitHub Actions were intentionally disabled; the local command `npm run tauri:dev:checked` is the acceptance path. Individual KiCad footprints with exotic custom pad shapes/unsupported graphical primitives still need additional parser and rendering coverage. Phases 2 and 3 are described elsewhere in this document. Automatic layout remains planned.


### Missing KiCad footprint recovery

Import now resolves each footprint's `Library:Footprint` reference using the
project and versioned global `fp-lib-table` definitions, including nested
tables and `kicad_common.json` path substitutions. Project tables take
priority over global tables, and a saved manual mapping supplies fallback
locations when a library is missing or moved.

Unresolved footprints produce a modal that lists missing IDs and references.
A selected `.pretty` directory maps its KiCad nickname to the folder, so
all members of that library can resolve in one pass. An individual
`.kicad_mod` can also be mapped explicitly. These preferences live only in
ProtoCad's application data; source KiCad tables and files are not rewritten.
Repairs update the imported component geometry without reimporting the
schematic, and can be reopened through File > Resolve missing footprints.

Footprint resolution attempts and the effective nickname-to-path map are
recorded in the single, persistent application-wide `app.log`. It contains
table files checked, component references, searched paths and failures,
alongside model-conversion warnings and frontend errors. Help > Application log
offers a complete export of that one file. No feature-specific exports or
separate `.log` files are used. Local filesystem paths may be included.

KiCad's non-native footprint library types (Altium, Eagle, etc.) are not
parsed as `.kicad_mod` files. The resolver logs these as unsupported; users
can explicitly select a KiCad-native footprint instead.

## Delivery checkpoints

1. **Geometry foundation:** items 1–5. Demo actual full component models, including bottom-mounted parts and model viewer.
2. **Clean navigation:** items 6–8. Browser row click selects; all navigation is explicit; correct context menus and no inspector editing controls.
3. **Manual assembly:** items 9–11. True drag preview, constrained gizmos, flipping and geometry-based validation from either board face.
4. **Automatic layout:** item 12. Preserve manual placements, report unplaceable parts.
5. **Integrated quality:** items 13–15, with regression tests and verification added incrementally throughout.

## Open design details, not blockers for the foundation

- **Place All packing policy:** Default should balance compactness, wiring access and free board area; make the policy user-configurable only if evidence shows a need.
- **Which side for an automatic layout:** Respect pre-existing side selection and component physical constraints; prefer a predictable default with explicit options rather than inferring intended mounting from arbitrary camera angle.
- **Unsupported spacing/odd footprints:** Permit explicit manual placement with warnings rather than falsifying pad alignment. Auto-layout must not claim these are valid.
- **Assembly hierarchy:** A single logical device (e.g. an ESP32 module) may contain several meshes/subassemblies but still behaves as one selectable object. Build the data shape for this in phase 1.

## Scope boundaries

This plan does **not** include autorouting, automated physical wiring, changes to the KiCad schematic, full electrical DRC, or a free-form 6-DOF editor. Those are separate features. The current placeholder placement implementation is temporary and must not be mistaken for pad-correct construction.
