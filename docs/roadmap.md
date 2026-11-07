# Development roadmap

- [x] Repo scaffold, architecture contract, native/renderer boundaries
- [ ] 0.1: Verified Windows Tauri workspace with 3D board, selection, view navigation and manual extrusion prototype
- [ ] 0.2: Robust wire editing, bend handles, hole transitions, solder taps, undo/redo
- [ ] 0.3: KiCad integration, read-only schematic SVG/tab and XML component/netlist importer implemented; native acceptance test with a real KiCad installation remains, model placement transforms and KiCad 3D rendering pending
- [ ] 0.4: Component placement, airwires, net-bound colours, electrical engine, nonblocking DRC
- [ ] 0.5: Rust KiCad file watching, snapshots, change review and preservation of physical geometry
- [ ] 0.6: GLB scene export, model caching, Windows installer, regression suite

Status must be updated from verified results, not from code being written. No release is considered production-safe until connectivity/DRC are verified.

## Physical placement prototype

- Imported KiCad components can now be assigned a hole-anchored position on the perfboard, moved, rotated 90 degrees, unplaced, saved, and undone. Stable KiCad component instance IDs link placements back to the read-only source.
- The assembly uses visibly generic 3D markers. Real KiCad STEP/VRML-derived GLB models are **not yet displayed**, and footprints, pad location, board collision checks, and electrical connectivity are not yet resolved. Do not infer physical manufacturing clearance from markers.

## Next planned component-workflow overhaul

See **[Physical component workflow implementation plan](physical-component-workflow-plan.md)** for the agreed ordered scope, UX decisions, phases, acceptance criteria and open design details. It covers footprint-accurate models, project-scoped automatic preparation, the isolated 3D viewer, unified component browser, context menus, drag placement, constrained 3D gizmos, bottom-side mounting, Place All and verification. **Planning reference only; not marked as implemented.**

## Phase 4: multi-board physical assembly and Place All (draft PR #11)

**In code, not yet compiled or native-tested:** A 3D-first physical board
assembly now supports more than one independently positioned board instance,
including the previous single-board documents (which are interpreted as a
primary board). Each new board is placed at a fixed 12 mm edge spacing. Boards
can be rotated only in 90 degree steps and connected by clicking edge puzzle
3D extruded puzzle handles on different boards; self-joins and board
overlaps are rejected. No join handles appear with only one board, and
joined edges show 3D separation handles instead. No HTML overlays are used.
Joining denotes physical proximity, **never automatic electrical connectivity**.

The old rectangular tabs and drilled oblong slots were replaced with solid
surface copper solder fingers and four circular fixing bores. The 7 × 9 cm
vendor profile follows the documented 90 × 70 mm outer outline, 806 regular
holes (31 × 26), four 3 mm mounting holes, and 48 edge solder fingers
(24 on each edge). Exact XY copper/fixing positions are still approximations
because a dimensioned manufacturer CAD model has not been confirmed.
Other common board presets remain representative nominal sizes. The regular
2.54 mm hole grid is separate from the surface contacts. Editable custom
boards and presets are available through the
Boards tree **+** button or by changing a selected board's type in Properties.
The picker has a left board list and a live 3D preview. No board modal is
opened automatically when creating a new assembly.

Every component can be explicitly assigned to a board in Properties before
manual placement. Placements retain their board identity in the document.
The Place All dialog lets the user choose a board and mounting side for each
unplaced component, or route all components from a KiCad sheet to one board
using a sheet-level board control. Component side is the default. The
conservative placement planner tries 90 degree orientations on the selected
face and board; it preserves existing manual/locked placements and reports
unplaceable parts. Board assignments are saved even when a part cannot be
automatically placed.

The full status bar opens a compact Problems drawer on click or keyboard;
clicking the drawer heading also closes it. All native `select` elements in
the React application have been replaced by a consistent portal listbox with
keyboard support. The Place All list includes static component GLB/footprint-
based thumbnails and original KiCad pad diagrams without per-row 3D canvases.
Errors and warnings include board-body overlap, missing models/footprints and
conservative component courtyard/pad issues. Model retry is per footprint.
Board collisions are based on physical rectangular outlines, **not exact
mesh-mesh collision tests**. Project saves and undo carry the board and
component assignment data.

**Remaining acceptance limits:** TypeScript/Vitest and native Windows/macOS
verification have not been run in this environment, and real KiCad multi-sheet
assembly needs hands-on testing. V1 manual wiring/hole picking is still scoped
to the primary board; secondary-board wire routing is not implemented.
Rotation of occupied or joined boards is restricted until every wire and
interaction gizmo can safely follow the board transform. The primary-board
component gizmo remains the only fully supported interactive movement handle.
No electrical DRC, automatic wiring, arbitrary board meshes, exact mechanical
fit checking or manufacturer-specific dimensions are claimed. All these
features remain provisional until tested in a native Tauri build.


### Phase 4 refinements: exact placed-footprint preview and modal movement lock

The Place All thumbnail previously fabricated a generic rectangle and simplified
pad outlines. It now reuses `buildBacksideFootprintLegend` and the very same
canvas renderer as the virtual footprint displayed on a placed component.
This preserves the imported KiCad source outline (F.SilkS/B.SilkS or F.Fab
fallback), real pad sizes/positions, and derived pin/net/reference labels.
When no source outline exists, the preview says it is unavailable rather than
inventing a rectangle. The native KiCad importer still does not preserve every
possible footprint graphic/text property; this guarantee is **parity with the
current placed-component rendering**, not pixel-identical KiCad PCB Editor
output.

Clicking either preview in Place All opens the shared Model Viewer at the
corresponding **3D Model** or **Footprint** tab. The 3D Model tab retains
Show footprint and pads, reset/fit controls and model materials. The
Footprint tab contains only that source-backed footprint art, without the model.
Escape closes the top viewer without unexpectedly closing Place All underneath.

While a placed component has the Move gizmo active, its selection is exclusive.
Other 3D components, board picking, browser or schematic selections, and
a second browser-placement gesture cannot replace the move target. Pressing
Space after releasing a drag explicitly finishes Move and restores selection.
The store refuses to finish an ongoing pointer gesture until released,
preserving the existing commit/cancel semantics. Regression tests cover this.


### Move input isolation and collision feedback (Phase 4 draft)

During an active component Move, the substrate body is removed from ray
picking, pad rings are non-interactive, all individual hole hit proxies
unmount and pad hover/selection is cleared. The selected component's
move arrows remain the active manipulation controls, so clicking the copper
underneath cannot produce the old 'Press Space' toast.

A symmetric collision pass marks **both** participants when imported
footprint envelopes overlap on the same face or their physical leads share a
drilled hole on the same board. The preview candidate is included during
dragging. Highlighted components receive a red additive overlay that pulses
with a stable, different phase for every colliding component, using cloned GLB
meshes with their original geometry and transformations; model-free components
receive a translucent fallback volume. The overlay is not pickable and does
not change source model materials. This remains a conservative footprint/
hole collision signal, not exact 3D mesh contact detection.


### Phase 4 collision refinement: accelerated 3D surface intersections

Collision highlights now combine conservative KiCad footprint/hole warnings
with real converted GLB mesh-to-mesh triangle intersections. Each imported
buffer geometry gets a cached, indirect-index BVH from `three-mesh-bvh`
(v0.9.18); shared GLB geometry, index buffers and materials remain unchanged.
A world-space AABB rejects distant candidates before BVH-vs-BVH triangle
queries. Every mesh uses the same chain of transforms as the renderer:
board placement and rotation, component's pad anchor and mounting face,
KiCad model offset/rotation/scale, metre-to-millimetre conversion, and
internal GLB node transforms. Models on different boards can collide across
physical board boundaries, and the live movement candidate is evaluated.

Both participants remain visibly red even at their pulse minimum. GLB
availability changes update collision detection immediately. Where 3D data
is missing or invalid, existing footprint and shared-hole detection remains.
A distorted/malformed GLB is isolated instead of crashing the 3D workspace.

**Limitations:** BVH currently detects intersections of rendered triangle
surfaces, not physical contacts between entirely nested watertight volumes
whose triangle surfaces never cross, or any user-defined clearance tolerance.
Courtyard intersections remain a conservative additional signal even when
meshes do not touch. No native Tauri build or Vitest execution is available
in this integration environment; new synthetic geometry regression cases
must be run before PR acceptance.


### Phase 4 usability refinements: Problems, selection and Place All

- Component geometry conflicts now appear in Problems with ERROR severity,
  using the same combination of courtyard/drilled-hole candidates and
  accelerated 3D mesh intersections as the pulsing red collision overlay.
  Equivalent placement-overlap warnings are suppressed to avoid duplicate
  entries. Wire/body intersections are **not** diagnosed or highlighted,
  because intentional wire routing under components remains supported.
- The Problems drawer derives messages from the current undoable project
  snapshot. Undo/redo and unplacing clear old transient Place All attempts.
  Dismiss one row or all visible rows in the current session. Dismissal resets
  after a document revision or model-state change, so actual problems can
  reappear. Dismissal does not mutate projects or persist on disk.
- Ctrl+A/Cmd+A selects all imported KiCad components, including currently
  unplaced ones. Tree highlights and 3D selection outlines reflect the
  selection. Text controls and open modal dialogs retain their normal input
  handling.
- The unplace confirmation has a **Don't ask this again** checkbox inline
  with the footer buttons. It is intentionally in-memory and resets at app
  restart; all unplace entry points share the preference.
- The Place All command moved from the assembly toolbar to a compact action
  beside Components in the browser tree. First placement fits the largest
  supported through-hole components before smaller ones. Candidates must
  satisfy drilled-hole alignment, footprint clearance and, when GLBs are
  available, BVH model collision checks. Candidates are scored and tested
  conservatively. This is bounded heuristic packing, NOT a provably optimal
  or complete bin-packing solver.
- If no candidate passes, the component is staged off-board in an orderly
  row to the right of the complete multi-board assembly, with enough space
  based on footprint size and actual transformed 3D model bounds when
  available. It is stored as an undoable staged component with a live
  capacity/problem diagnostic. A larger board is recommended for actual
  capacity failures; unsupported through-hole pad layouts are distinguished.
- Once every imported component already has a placement, Place All offers an
  explicit re-place warning and second confirmation. One undoable action
  clears existing component placements and arranges them anew, while keeping
  every existing physical wire exactly where it was. Such wires may no
  longer contact the newly arranged component leads; electrical connectivity
  is NOT asserted. The default first-run operation does not move existing
  manual or locked placements.

**Verification outstanding:** Source and tests are committed, but no
TypeScript/Vitest or native Windows/macOS acceptance run was possible here.
The placement search bounds, BVH cost and exact CAD fit require testing with
the user's real KiCad board and models. Wire collision visualization is
deliberately unchanged.


### Phase 4 acceptance follow-up, 7 Nov 2026

- Edge solder fingers default to the **short ends** of the perfboard.
  `BoardDefinition.fingerEdges` can override this with any combination of
  north, south, east and west, excluding corner controls. The Board Library
  picker uses a four-sided square diagram and retains the choice in the
  assembly document. Contacts are rounded rectangular copper surfaces, not
  drilled slots.
- When boards are joined, the detach control is shown only after explicitly
  clicking the board, and is a connected puzzle motif crossed by a red slash.
  Selecting the first join puzzle dims the other candidates until the join
  completes.
- Component movement/rotation/flip handles and wire endpoint arrows scale
  with camera zoom so they retain useful screen-space prominence without
  changing the physical millimetre movement or model size.
- Ctrl+A/Cmd+A multi-selection now accepts Delete/Backspace as one undoable
  bulk Unplace action. Right-clicking an already-selected component keeps the
  selection and displays a bulk context menu with Unplace selected.
  Locked placements are left intact.
- The single/bulk Unplace confirmation now actually renders the in-memory
  'Don't ask this again' checkbox beside the action buttons; it resets when
  the application restarts. The schematic sheet CadSelect overrides the
  29px icon-only toolbar button CSS and keeps its full label/chevron inline.

**Verification is pending:** the changes were committed to the draft PR but
native Tauri/TypeScript/Vitest have not been run in this environment.


### Phase 4 polish, joined edges, gizmo hit testing and additive selection

- A pending board join dims only the **other edges on the source board** to
  26% opacity. The edges of the target boards remain at full opacity.
- A joined pair has exactly one detach puzzle marker at the midpoint of the
  two board-world edge centres, raised over the seam. Selecting either
  connected board reveals the same marker. It is not duplicated on each
  side of the seam. Space in Select mode clears the active board highlight
  and pending join, without changing board IDs or assignments.
- Movement gizmos use longer arrows and a slightly larger rotation radius
  without thicker visible shafts. Invisible hit geometry makes the actual
  translation arrows, rotation ball and flip marker easier to grab.
  The rotation ring and ordinary component bodies no longer advertise a
  grab cursor. Selected components keep their selection outline but do
  not receive an extra hover highlight. Right-click preserves selection.
- Ctrl/Cmd+click toggles individual KiCad components in a persistent group
  across the assembly tree, schematic and 3D models. It does not start a
  browser drag. A deliberate modifier-click can leave a live Move session
  for a selection group once the drag gesture is completed. An ongoing
  drag still cannot be interrupted.
- Multi-selection context offers both **Place selected** (unplaced items)
  and **Unplace selected** (placed, unlocked items). Both actions can
  appear when the selection is mixed. Place selected reuses the collision-
  aware Plan Place All search, retaining the full KiCad import and already
  placed components for checks; no unrelated components move. Both
  placement and unplacement are one undoable document change.
- Added regression coverage for short-list planning, toggling multiple
  components, Space board deselection, undoable selected placement and
  world-edge midpoint calculation.

**Verification outstanding:** no full TypeScript/Vitest/native desktop build
was run here. Validate actual hover/click targets, schematic grouping and
mixed Place/Unplace scenarios before closing Phase 4.


### Phase 4: configurable gizmo thickness and cross-board component dragging

- `src/viewport/PlacementGizmos.tsx` exposes `GIZMO_THICKNESS = 1.5`.
  A single multiplier changes visible shaft/head radii, rotation ring tube
  radius, rotation ball and axis guide line widths, without altering arrow
  length, invisible picking proxies or any physical coordinate movement.
  Set 1 for the original thickness, or test 1.5, 2, 2.5, etc.
- Dragging a component from Board A to the physical outline of Board B
  transfers its `ComponentPlacement.boardId` and
  `componentBoardAssignments` to B on commit. The source local coordinate
  is converted to assembly world-space, then to the destination board's
  rotated local hole grid and snapped to its drilled-hole pitch. World-
  facing orientation and mounting side remain consistent when boards have
  different quarter-turn rotations. The movement gizmo is now rendered
  relative to the owning board, not restricted to the primary board.
- Browser-to-board dragging reuses these same conversions for already placed
  components. Dragging outside all boards keeps the component assigned to
  its source board and uses a free-floating local coordinate. One undo step
  restores both the old placement and original board assignment.
- Existing wires intentionally do not move when a component changes boards;
  a warning explains that old physical connections may require rewiring.
  Tests cover board-local/world conversions, rotation preservation,
  off-board staging, and the undoable ownership change.

Native Tauri and Vitest/TypeScript checks remain outstanding for this draft.


### Phase 4: selection, grouped manipulation and explicit editing modes

- Component gizmo thickness is now `GIZMO_THICKNESS = 1.2`; the
  actual rotation ball is 20% smaller than its previous 1.5× setting.
  Translation X is vivid red, Z is saturated blue, rotation is bright gold,
  and flip is green. Invisible Three.js hit proxies receive precedence in
  raycasting over surrounding GLB meshes, even when a visible handle extends
  inside another component.
- Selected GLB meshes show a bright green feature-edge outline based on
  the **actual rendered 3D models**. Missing models fall back to a green
  footprint outline. The selected component is not independently hover-tinted.
- Browser-to-workspace dragging now captures the original pointer and
  suppresses native browser dragging. This supports mouse and trackpad drags
  across the panel/canvas boundary.
- Ctrl/Cmd grouped selections now share a viewport gizmo centered on their
  combined world-space body extents. The move arrows translate all members
  rigidly; the rotation ball rotates the entire group around its centroid
  in 90° increments; flip changes all selected component mounting faces.
  The group uses a single shared hole snap correction whenever any member
  lies over a valid drilled grid, preserving relative positions without
  independently rounding items and scattering their layout. Other members
  retain exact free coordinates if their relative offsets do not align
  precisely to that board's grid. Group mutations are one undoable commit.
- Move, Wire and Board Join are exclusive editing sessions. A green check
  and red X in the viewport's upper-right corner respectively **Accept**
  the session or **Discard** all edits since the mode was entered, restoring
  document, undo and redo snapshots. Space accepts and leaves Move with
  selection cleared; Escape discards the mode, or cancels the active pointer
  drag first. Cross-mode board/wire/component picking and unrelated commands
  are blocked. Place/Unplace selected remain valid actions within Move.
  Puzzle icons show only for an explicitly selected board or while a join
  session is active, and disappear after Accept/Discard.
- New tests check rigid group spacing, rotation, flips and partial-on-board
  snapping, plus mode boundaries, joining and wire snapshot restore, and
  group Move discard.

**Requires native validation:** These tests have not run locally. Test
actual Mac trackpad pointer capture, gizmo raycasts where they overlap models,
group transforms across differently rotated boards, undo/discard, and the
mode control overlay before closing Phase 4.
