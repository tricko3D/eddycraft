# EddyCraft product contract

> **Current product baseline:** Phases 1–4 and the architecture consolidation are merged into `dev` and accepted by the project owner as of 8 November 2026. The canonical forward plan is [roadmap.md](roadmap.md). Historical feature plans and draft-PR checkpoints are not current work assignments.

EddyCraft is a native, 3D-first electronics prototyping CAD application. **KiCad defines the circuit; EddyCraft defines its physical construction.** KiCad source files remain read-only.

## Implemented product scope

- New physical assembly from a KiCad project or open an existing `.protobo` project through the mandatory startup gate.
- Read-only imported KiCad schematic sheets, symbol selection, component/pin/net metadata and footprint/model resolution.
- 3D physical workspace with component browser and Inspector, camera controls, contextual S menu, undo/redo and project save/open.
- Individual and grouped component placement, hole snapping, locking, rotation, flipping, both mounting faces, staging and Place All.
- Multiple physical board instances, custom/preset board definitions, join/separate interactions and board-aware component/wire geometry.
- Manual 3D wire extrusion, bends, through-hole transitions, partial routes, leads and physical solder visualization.
- Model preparation and cached GLB rendering, source-backed footprint guides, physical collision warnings, Problems panel and diagnostic log.
- View visibility/shading controls, loading-state coordination, and private recovery snapshot writing.

This is a validated **feature baseline**, not a certification of physical electrical connectivity or manufacturing safety. Imported net metadata does not yet make physical wires electrically validated.

## Current interaction contract

- The 3D assembly is the only physical editing viewport; the KiCad schematic is view-only.
- Mouse and trackpad navigation are independently configurable without changing the persisted physical document.
- `W` enters Wiring; the endpoint exposes six bidirectional directional handles for constrained extrusion. Routes may remain incomplete and be saved.
- Component and group moves use the shared gizmo and editing sessions. Commands and context actions derive from the active selection/mode; undoable actions are atomic.
- `S` opens the contextual action menu. Right-click opens the target's context menu.
- Model meshes and displayed solder/footprints are derived visual geometry, not the authoritative connection document.
- A wire crossing another wire is **not** automatically a soldered electrical connection.
- The app must never silently modify KiCad input files or discard a user's physical placement/wire work.

## Planned product capabilities, in delivery order

| Phase | Feature set | New work |
| --- | --- | --- |
| **5** | Electrical intelligence | Physical pin/hole/wire connectivity graph; arbitrary segment and solder-tap editing; net colors/highlighting; airwires; electrical DRC. |
| **6** | KiCad synchronization | Source watching, snapshot diffs, user-reviewed updates preserving placement/wiring, and recovery restoration UI. |
| **7** | Export and distribution | Full-assembly GLB export with separate named geometry/materials, optional OBJ, large-scene optimization, distributable native builds. |
| **8** | Conventional autorouting | Constraint-aware deterministic routing, multi-board paths, preview/accept/discard, partial solutions, electrical validation. |
| **9** | Routing intelligence infrastructure | Free accounts, versioned routing events, local queue, private ingestion, transparent collection controls and training-data preparation. |

A **separate open-source AI routing project** follows Phase 9. The AI code will be open-sourced even if the research fails. The contributed routing-event dataset will remain private, while users retain ownership of their underlying designs. EddyCraft itself is not made open source by this research plan.

## Ownership and data boundaries

- **KiCad owns electrical source truth.** Rust reads/imports KiCad files; physical changes are made in EddyCraft and source changes must be reviewed before applying updates.
- **EddyCraft owns physical construction data.** The versioned project document holds boards, component placements, wires and explicit physical junctions. Rendering/GLB caches are derived artifacts.
- **Connectivity has one future owner.** Phase 5 creates the authoritative physical electrical graph reused by airwires, DRC and the Phase 8 router.
- **Research events are separate from projects.** Phase 9 event collection has explicit disclosure, scope, access and retention controls. Pseudonymous IDs do not by themselves guarantee anonymity.

## Export contract

Phase 7's primary output is a Blender-compatible full-scene GLB with useful object names, board/component/wire/solder separation, original dimensions/transforms and materials. OBJ is optional; STEP assembly output is a later, uncommitted goal.

## Current safety boundary

EddyCraft currently supports physical construction modeling and physical intersection feedback. It does **not yet** establish complete electrical connectivity, electrical DRC or manufacturing safety. Do not describe model placement or physical collision success as proof of a buildable, electrically correct circuit.
