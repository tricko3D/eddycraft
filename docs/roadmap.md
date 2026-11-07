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
handles on different boards; self-joins and board overlaps are rejected.
Joining denotes physical proximity, **never automatic electrical connectivity**.

The old tab protrusions were replaced with continuous 7.6 mm edge solder
rails, copper rings around oblong solder slots and four circular screw holes.
These are representative geometries, not a manufacturer's mechanical drawing.
The regular 2.54 mm hole grid remains distinct from the solder rails. Common
nominal board sizes and editable custom sizes are available through the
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

The full status bar opens a compact Problems drawer on click or keyboard.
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
