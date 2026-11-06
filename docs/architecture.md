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

## Continuous dragging, outlines and through-hole junctions

The viewport exposes four arrow gizmos (left/right/up/down) plus a draggable tip for straight extension/retraction. Per-pointer preview uses the immutable original route and signed axis displacement; the completed route is committed once on pointer release. The `dragWireRoute` function retracts material first and can continue past a bend and through a valid drilled hole in the same gesture.

Drilled-hole clearance and board-substrate occupancy are validated geometrically, so no arbitrary wire may pass through solid substrate. A wire fully emerging at the underside stores an explicit `solderedThroughHole` joint referencing the hole. A bottom-side solder fillet is rendered for that joint. This is not a plated PCB via or an assertion of a KiCad electrical net.

Insulation uses solid 3D cylinder meshes with a slightly larger backface-only dark outline shell for CAD-style silhouette definition. Meshes remain a pure rendering of ordered wire vertices.

## November 2026: gizmo alignment, bidirectional interaction, solder appearance

All four displayed arrows are real axes passing through the same active endpoint. They remain visually opposite for discoverability, but each handle can be dragged with either signed displacement, and a pointer reversal recomputes the wire from the unmodified drag-start snapshot. Left/right use board pitch; up/down use wire diameter. The active wire remains an ordered bend polyline and is committed in one undo transaction at pointer release.

The viewport optionally divides the *render-only* conductor within 2.35 mm of an active handle. This small area is partially transparent, more so on hover, to preserve gizmo readability without fading the entire physical wire. Source vertices and physical gauge remain unchanged.

On unplated perfboard, starting terminals and explicit bottom exit holes are represented as physical soldered anchors: a metallic cylindrical fill occupies the drilled bore, with solder fillets on both copper faces. A starting terminal is treated as soldered by the prototype visualizer even without a separate through-route vertex. Electrical net connectivity must not be inferred from this presentation alone.

## Six-axis handles

Six arrow handles are shown at the endpoint: forward and backward, left and right, up and down. Each remains bidirectional during a drag. Horizontal steps follow board-hole pitch, vertical steps follow wire diameter. The endpoint is not an additional draggable seventh control. The existing continuous retraction/extrusion document algorithm is unchanged.

## Unsaved state and private recovery snapshots

The editor compares its current complete serialized ProjectDocument to the snapshot of the last successful manual Save or Open, not to a wire count. Undo may return it to the clean saved state. The saved file path is transient editor state and never embedded in the project JSON.

After each document revision, including undo/redo, a 650 ms debounce schedules a private recovery file in the platform application-data directory at `recovery/<project-id>.protocad.recovery.json`. Native Rust validates the ID and schema, writes to a temporary file and atomically renames it. JavaScript serializes writes so older snapshots cannot overwrite newer ones. Recovery never overwrites a manually selected .protocad project, and no restore UI exists yet.

New Assembly, Open and native Close require Save / Don't Save / Cancel when the document differs from the manually saved snapshot. Canceling Save or failing to save cancels the destructive action. On Don't Save, a final recovery snapshot is persisted before replacing the document. Successful manual Save stores its exact document snapshot and path, without resetting undo history.

## Construction preview shading

Committed wire geometry always remains fully opaque, including the segment under an active gizmo. During a pointer drag, `previewWirePieces` partitions the current candidate polyline against the immutable committed route. Existing or retracted portions retain their normal material and CAD outline; only genuinely new lengths have a black helical/diagonal hatch wrapped around the cylindrical insulation. The hatch is procedural GPU shading, not stored geometry, and disappears on pointer release when the route is committed. Mouse reversal recomputes the partition from the original route rather than cumulatively recoloring old segments.

## Read-only KiCad integration, initial implementation

Native Rust exports KiCad XML netlists and one SVG per schematic sheet with the installed `kicad-cli`, resolves the component references and pin-to-net assignments, and stores an independent source snapshot in the existing ProtoCad document. The CLI process is launched on a blocking worker so the desktop UI can continue drawing. Native conversion, library preprocessing, 3D component placement, schematic modification and file watching are deliberately excluded from this milestone.

The frontend's schematic tab displays inert SVG images rather than injecting SVG markup into the DOM. Unplaced components appear under the assembly browser and in the inspector. Existing V1 .protocad files without KiCad data remain readable, and imported data survives subsequent manual saves without modifying KiCad source files.

## Read-only schematic camera

The KiCad CLI exports SVGs with the original drawing-sheet border and title block, but without an opaque page background. The SVG stays an inert image, while a React 2D camera uses CSS translation and scaling on a white, overflow-hidden, unbounded viewport. Dragging pans freely in both axes, wheel zooms about the cursor, and Fit recomputes the view from the SVG's intrinsic dimensions. Zoom is bounded relative to fit. No scrollbar controls the view. Changes to the active document and New Assembly clear prior tab, selection and transient interaction state; the imported source remains read-only.

## Schematic readability and panning limits

The read-only KiCad SVG is resized at its actual displayed CSS pixel dimensions rather than using a compositor-only scale transform, to retain sharp vector text during zoom on Windows WebView2. Pointer and toolbar zoom remain centered around the intended anchor. Panning is clamped against the page dimensions so a schematic edge cannot travel farther than halfway across the viewport in either axis, even after resize and zoom. The Tauri main-window capability grants `dialog:allow-message` for the existing Save / Don't Save / Cancel unsaved-changes confirmation.

## KiCad sheet presentation

The schematic export preserves the native KiCad page frame, title block and labels by not passing `--exclude-drawing-sheet`. Only the background fill is disabled (`--no-background-color`) so the page outline remains visually distinct on the continuous white pan/zoom canvas. Previously imported documents embed older SVG snapshots and require reimport to acquire this change.

## Schematic symbol mapping and two-way selection

The read-only KiCad schematic SVG remains a passive image, not interactive
SVG markup. During the original native import, Rust parses the KiCad S-expression
root and child schematics to extract symbol UUIDs, reference designators and
geometric placement. Symbol bodies are approximated by the embedded library
rectangle, polyline, circle and arc geometry, rotated and mirrored into sheet
coordinates. The SVG page's physical dimensions/viewBox convert millimetres
to normalized image locations, persisted under each imported sheet in the
existing ProtoCad document. XML netlist component IDs retain ownership of
electrical identity, with UUID matching preferred over annotation text.
Repeated hierarchical sheets without an unambiguous exported page/source
match deliberately do not invent mappings; the import exposes diagnostics.

Frontend hit tests and selected-symbol highlights use those normalized
rectangles, rather than trying to infer KiCad references from vector glyph
paths. Clicking the schematic selects the corresponding component in the
browser/inspector. Clicking or re-clicking a browser component chooses its
sheet and fits a focused, bounded camera view around its body. Pan and zoom
retain existing limits. Old saved projects without positional metadata remain
valid but need a KiCad reimport to enable the new mapping.


## Mandatory first-launch KiCad asset preparation (November 2026)

The Tauri startup path shows `KiCadAssetSetup` until the native
`inspect_kicad_assets` command verifies a completed source-index manifest.
Missing or unsupported KiCad installations are explained in the wizard; a
manually selected `kicad-cli.exe` location is retained under app data.
The user explicitly confirms library preparation. Browser-based Vite preview
does not require a locally installed KiCad CLI.

The Rust inventory indexes installed `.kicad_sym` symbols and
`.kicad_mod` footprints, scans installed `.step`/`.stp`/`.wrl`/`.glb`
model files and groups STEP and WRL siblings as one physical model family.
Each source file is SHA-256 hashed with the KiCad exporter version to produce
a reusable GLB cache key. A global manifest also retains its source aliases,
symbol IDs and footprint IDs. Subsequent starts compare the source inventory
signature and reuse validated existing files. Filesystem input remains
read-only, including all KiCad installations and project directories.

For conversion, Rust generates a temporary PCB with one footprint referencing
one original 3D model and calls `kicad-cli pcb export glb --no-board-body`
in a separate process. This uses KiCad's native C++ Open Cascade machinery
to tessellate STEP and export a coloured, binary glTF mesh; supported WRL
assets use the same CLI path. Native GLB files are copied and validated.
No tessellation runs in the frontend. Every exported file is checked for
glTF 2.0 headers, JSON, and nonempty mesh primitives before being committed
to the local cache. At most two separate CLI conversions run concurrently,
avoiding unbounded OCCT memory use. A previously corrupt GLB is removed and
reconverted automatically. Interruptions leave completed GLBs reusable.

A native event `kicad-assets-progress` provides the current phase, actual
processed and total counts, cached and newly converted counts, errors, elapsed
time and an estimated remaining time, calculated from observed throughput.
Hashing and conversion are separate stages. If any source fails, setup
reports the failure and does not pretend the cache is complete; Retry
continues from already cached models. The cache is located beneath the
platform's ProtoCad application-data directory, not beside KiCad files.

An additional project-local model inventory/prepare phase executes before
a new KiCad import when custom assets are detected recursively in its project
directory. Currently this does not resolve every external model referenced
through KiCad user-specific path aliases. Runtime conversion of representative
real STEP and WRL files on a Windows machine with KiCad installed remains a
separate acceptance test from GitHub Actions' Rust/frontend build checks.
