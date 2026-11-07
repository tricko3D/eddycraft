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

## Phase 4: board library, diagnostics and automatic placement (draft PR)

The following features have been implemented in the Phase 4 branch but require
TypeScript/Vitest compilation, real KiCad projects and native Windows/macOS UI verification:

- A board library with common nominal 5×7, 7×9, 9×15 and 10×15 cm
  pad-per-hole sizes, plus a custom columns/rows, pitch, thickness, drill and
  pad size editor. Optional edge tabs add actual board outline geometry but no
  holes. Supplier-specific exact dimensions remain out of scope.
- A Board Library dialog on New Assembly and a Change Board command.
  Changes are undoable; wires prevent topology-changing board resizes to avoid
  shifting their saved geometry. Clamped component anchors retain their former
  world-space location as a staged free position when the new board shrinks.
- A saved/modified and millimetres status bar with an expandable Problems
  drawer. Diagnostics are re-derived from source and current physical state,
  including unresolved KiCad footprints, missing models, placement warnings and
  wire-hole references, plus temporary Place All failures. Model retries are
  per footprint. The persistent application log remains separate.
- Place All evaluates currently unplaced through-hole components with real
  imported footprint geometry and tries both faces and quarter-turn rotations.
  It preserves all existing placements and creates one undoable history item.
  Unplaceable parts remain unplaced with explanations; unsafe or uncertain
  automatic placements are rejected conservatively.
- Tests cover basic board definitions, board changes, diagnostics, automatic
  placement and preserving locked/manual placements.

**Limits:** no electrical netlist DRC, routing optimizer, automatic wiring,
multi-board assembly, stripboard, manufacturer-precise tabs, guaranteed 3D
collision detection or independent validation of placement on real hardware.
The packing candidate budget is bounded for interactive use and may leave a
part unplaced even when a valid layout exists elsewhere on a very large board.
Native model conversion and end-to-end interaction remain unverified.
