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
