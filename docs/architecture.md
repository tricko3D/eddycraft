# Architecture

## Trusted native boundary

Tauri/Rust owns filesystem access, project paths and KiCad integration. The renderer receives typed snapshots and changesets. Native actions must be exposed through scoped commands and plugin permissions.

## Design data boundary

Authoritative project data lives in a versioned document, measured in millimetres. Board geometry, components, nets, wires, terminations and soldered junctions are distinct entities. 3D meshes are disposable representations of project data.

## World coordinates

+X across board columns, +Z across board rows, +Y out of top/component face. Board top y=0, bottom y=-thickness. This convention never changes with camera rotation.

## Wire invariants

A route is an ordered 3D polyline with stable ID. Segments are finite and non-zero. Active end has a horizontal heading. Forward/left/right use board plane and Up/Down use Y. Discrete extrusion increments are measured in millimetres. Only explicit connection types establish electrical contact. Partial routes are representable.

## KiCad

Rust stores source snapshots based on KiCad UUIDs and pad identifiers. Parsing and diffing are separate from visual rendering, with source edits presented as a reviewable transaction. The initial Rust module provides the snapshot/diff contract, **not a full KiCad parser**.

## Rendering and perf

React Three Fiber owns a rendering graph, not document truth. Static pads use instancing, mouse edits are local and don't cross Tauri IPC. Procedural geometry is cached when possible.

## Serialization

Projects are versioned JSON objects, with future migrations and validation. V0 includes boards/wires and editor metadata. Native save/load uses an explicit user-selected file path.

## Forward-compatible wire editing

A wire is an ordered vertex polyline, not a set of mesh objects. Each consecutive pair forms a route segment indexed by the path, exposed through `routeSegments` in `src/domain/wire-route.ts`. Pure `adjustWireRoute` produces an immutable path change per completed drag and keeps collinear segments merged. Later dragging a segment can translate its two vertices and recalculate neighbouring segments without changing the serialization shape. Collinear retraction removes the last bend when the final segment collapses. Gauge diameter is stored on each wire (optional for older V1 projects), controls vertical snapping and rendered cylinder thickness. This initial implementation does not provide arbitrary segment dragging or collision rerouting.
