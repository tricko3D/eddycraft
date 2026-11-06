# ProtoCad AI engineering contract

Read this file before modifying any code. The repository owner delegates technical development, but ownership does not excuse untested claims.

## Product invariants

- Windows desktop, not a browser-hosted product. Tauri 2 / React / Three.js.
- The sole physical editing viewport is 3D. A read-only KiCad schematic viewer is planned.
- SolidWorks-inspired left project tree, middle-mouse orbit, configurable inverted wheel zoom, rectangular S shortcut bar, W wiring tool.
- Wires are defined by structured geometry, never by Three.js mesh objects.
- Wire extrusion exposes six bidirectional endpoint-axis arrows (forward/backward/left/right/up/down). Dragging is constrained to axes, never freehand.
- Incomplete wires are allowed and saved. Diagnostics must never silently discard user geometry.
- Crossing conductors do not electrically connect automatically. Soldered taps and through-hole transitions must be explicit.
- Wire colour belongs to the electrical net when known.
- KiCad files are read-only inputs. Rust owns KiCad parsing, model/footprint mapping, source snapshotting, project diffing and filesystem watching.
- Source edits in KiCad cannot silently delete component placements or wires in ProtoCad; show a reviewable change set.
- No autorouter in V1. Ordinary wire extrusion already supports power buses and branches.
- GLB export preserving mesh hierarchy and materials is a V1 goal.
- Coordinate units for physical data are millimetres. World axes: X and Z on board, +Y above the component face.

## Code boundaries

- src/domain: pure TypeScript document types, geometry, validity rules, commands; no React or Three.js dependencies.
- src/viewport: 3D rendering and interaction; never owns authoritative project state.
- src/app: UI, tool states, keyboard handling, presentation.
- src-tauri/src/kicad: Rust-only KiCad import and source changes, with test fixtures.
- Rust/native functions must not run on every pointer move.
- Use stable IDs and schema versions in persisted projects. Do not derive electrical identity from display references alone.

## Development discipline

- Prefer vertical slices that can be demonstrated and regression-tested.
- Keep commits focused and describe limitations honestly.
- Unit-test coordinate math, wire edits, parsers and changesets; validate Tauri builds on Windows.
- Record architecture decisions in docs/decisions.
- Never present unverified code as integrated, functional, or tested.
- Avoid introducing new libraries without a clear feature need; consider Windows packaging and licensing.
- No destructive migrations or KiCad overwrites.

## Wire extrusion behavior (0.1)

- Horizontal step is the board hole pitch. Vertical step is the wire's insulated outside diameter in millimetres, default 0.54 mm.
- A currently active wire cannot be replaced by clicking another hole or selecting another wire. Space finishes the current route and stays in Wire mode, Escape exits Wire mode.
- Every arrow is bidirectional. Dragging against an existing aligned segment retracts it first, then can continue through a bend and extend in either signed axis direction within the same drag. Mid-drag reversal always rebuilds from the original wire snapshot.
- Preserve ordered bend vertices. Rendering must derive meshes from path segments; later segment dragging should recalculate neighbouring segments and preserve connected bends.

- A wire may pass through the board only at a drilled hole wide enough for the wire. Continuing a downward drag through to the bottom creates a physical soldered-through-hole joint on the underside pad. It does not imply KiCad net connectivity.

- Vertical arrows must share the active wire tip's exact X/Z axis; do not visually move them sideways. Never fade committed wire segments. Only new, uncommitted drag-preview portions get black diagonal construction hatching wrapped around their cylinders.
- Solder graphics fill each occupied drilled hole with a barrel and fillets on both top and bottom pads, including the wire starting hole. They are visual geometry, not automatic KiCad net joins.

## Document lifecycle & recovery

- A document is dirty when any serialized field differs from the last successful manual Save/Open snapshot. Undo can make it clean again.
- New, Open and Close must ask Save / Don't Save / Cancel if dirty, and failing or canceling manual Save must leave the document intact.
- Automatically write a separate recovery snapshot in app data after every document mutation with a short debounce, using the stable project ID in its filename. Manual Save always remains a distinct operation to the selected .protocad file.
- All native recovery filenames are validated server-side. No restore screen is implemented yet. Never silently overwrite a manually saved project with recovery data.

## KiCad first slice
- Import through the Rust native KiCad CLI boundary, not frontend file parsing.
- The Schematic tab is read-only and uses inert SVG images. Imported components remain unplaced in the assembly browser.
- KiCad library preparation is now mandatory on first desktop launch. Rust inventories installed symbol, footprint and 3D libraries; the native KiCad CLI / Open Cascade exporter converts STEP and VRML into GLB via temporary single-model board files, not browser JavaScript.
- Each source's SHA-256 and exporter version key immutable validated GLBs under app data. Work is resumable, runs in at most two isolated KiCad conversion processes and emits progress plus ETA. Source KiCad libraries remain read-only.
- Importing a KiCad project checks additional models beneath its project folder and requires conversion before opening. Full resolution of model paths outside that folder, through arbitrary custom KiCad environment variables, is not yet implemented.
- Never claim an actual model was converted without checking the produced GLB; a successful Windows build only verifies compilation, not an installed KiCad runtime conversion.
