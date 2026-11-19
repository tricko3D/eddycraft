# EddyCraft AI engineering contract

**Brand update (19 November 2026):** This application is now named EddyCraft.
Keep existing `.protobo` project documents, recovery names, Tauri identifier
`dev.protobo.app` and persisted `protobo:` event/storage keys compatible.
They are stable internal identifiers, not a reason to display the old brand.
The canonical flat coil/current logo is `src-tauri/icon.svg`, mirrored to
`public/eddycraft-icon.svg` and `public/favicon.svg`. The GitHub repository
remains `tricko3D/protocad` and the Docker runner labels remain unchanged.

> **Current focus (19 November 2026):** Phase 9 Interactive Build Guide is merged into `dev`. The immediate release task is the unsigned **0.3.0-beta.1** preview, with a narrowly scoped diagnostics correction and native packaging. The old `p9` implementation contract below is retained as a historical acceptance record, not an instruction to work on `p9`. The current roadmap is [docs/roadmap.md](docs/roadmap.md), and the beta scope and known gaps are in [docs/releases/0.3.0-beta.1.md](docs/releases/0.3.0-beta.1.md).

Read this file before modifying any code. The repository owner delegates technical development, but ownership does not excuse untested claims.


## Phase 9 execution contract (p9 branch)

**Scope:** These instructions control Phase 9 Build Guide work on `p9`. Keep the broader editor invariants in the rest of this file. Where old phase numbering or historical notes disagree with the current Phase 9 documents, the canonical Phase 9 requirements and implementation plan control Phase 9 scope. Do not rewrite unrelated editor behaviour.

### Required reading, in order, before a Phase 9 change

1. [docs/phase9/requirements.md](docs/phase9/requirements.md), all 19 sections and 217 requirements. This is the product acceptance contract.
2. [docs/phase9/implementation-plan.md](docs/phase9/implementation-plan.md), especially sections 1-7 (invariants, boundaries, source data and animations), section 11 (M0-M10 gates), section 12 (traceability), and section 16 (current checkpoint).
3. The **existing `dev`-derived source modules relevant to the current milestone**. Read the implementation and tests, not merely file names, before changing them.
4. [docs/local-verification.md](docs/local-verification.md) and package.json scripts for the verification commands available in this checkout.

Start from the present `p9` checkout, whose baseline is `dev`. **Do not consult, reuse, compare, cherry-pick, or port the earlier Phase 9 implementation branch.** Existing editor code inherited from `dev` is the only starting point.

### Session start and continuation protocol

- Check the active branch before any write. If not on `p9`, do not write Phase 9 work to the checked-out branch. Never commit or merge into `dev` as part of a Phase 9 coding task without explicit owner authorization.
- Check the implementation plan's **Current checkpoint** and prior milestone records. Identify the first incomplete prerequisite. Review any open blockers and unverified acceptance claims.
- Select **one milestone** and define the smallest useful, testable increment of it. Name the requirements it satisfies, the exact source modules it will reuse, the files likely to change and the verification evidence expected.
- Inspect affected code and tests fully enough to understand existing contracts. Prefer extending or parameterising a shared source function over copying or recreating it.
- Implement the increment and its tests. Keep committed code focused. If a proposed dependency is unavailable, record the limitation and adjust the plan openly instead of writing a shortcut that imitates a finished feature.
- Verify the changed behaviour and editor regressions. Record actual command results and, where applicable, native screenshots/video for animation steps.
- At the end, update the milestone record and **Current checkpoint** in the implementation plan with exact completed scope, changed files, verification results, remaining problems and next safe increment. Preserve these notes for another agent/session.
- A milestone is complete only when **its stated gate passes**. Do not mark downstream milestones complete or skip their foundations because a UI demo appears convincing.

### Owner questions and native visual acceptance

- Ask the owner whenever a missing, ambiguous, conflicting or newly discovered requirement affects an implementation decision. The owner explicitly requests questions, even frequent ones. State the missing fact and the consequence; do not invent a default, conceal the uncertainty or substitute a shortcut. Independent work can continue while the affected decision awaits a response.
- The owner will perform visual acceptance in the native EddyCraft application. Provide exact steps, project/fixture, substep and animation time to inspect. Record the owner's observed results, and do not claim native visual validation based on compilation or code inspection alone.

### Fixed architectural boundaries

- **Original design:** `ProjectDocument` is the authoritative final design. Do not mutate it to play an animation. Use real `PhysicalWire.points`, `diameterMm`, `construction`, `exposedIntervals`, endpoint anchors, component placements, board transforms, solder sites and KiCad electrical graph.
- **Source fidelity:** `exposedSegments` in `src/wiring/engine/stripping.ts` represents persisted Strip-tool intervals and takes precedence. With no saved intervals, use the existing CAD tube's visible copper and sleeve boundaries. Bare conductors require no strip action. Never add cut allowances, fabricated bends or pin dimensions.
- **Planning:** Pure `src/domain/build-guide` modules derive deterministic major tasks, physical substeps, exact identities and dependency edges from the design and reviewed access findings. One component or wire is one major visible task; when dependencies force a later return, show a named continuation with the same source identity. Sidebar tasks and substeps must flatten to the exact execution sequence. Shared joints are dependencies, not merged "Wires 28, 41" tasks.
- **Physical build record:** Only explicit confirmation changes the completion ledger. Navigation, playback and design review never change completion.
- **Projection:** During instructional playback a pure function applies the physical effects of the prefix before the current operation, plus one transient current-operation preview. Confirmation controls original versus yellow materials, never visibility of future work. Backward navigation hides later geometry without clearing its completion record. A ledger-only projection is available for inspection without a playback cursor.
- **Presentation:** Reuse the existing `App.tsx` CAD frame, `Workspace3D`, `Wires`, `PlacedComponents`, board and component renderers, `ComponentSolder` and `SharedWireTwists`. Refactor their input boundaries minimally to accept a guide projection. No second app shell, no second Canvas, no duplicate CAD controls or mismatched materials.
- **Animation:** Use one deterministic, seekable timeline with clear start, intermediate and end frames. The sequence physically shows component alignment, actual pin insertion, assembled-board flip, pin soldering; and accurate wire cut, source-defined strip, insulation Sharpie mark, meaningful ordered bends, installation, twist and solder. Both the animation and final frame must match the original source geometry.
- **Review:** Every access finding names and visibly highlights the **actual** wires/components and their location in the normal CAD viewport. Distinguish confirmed geometry from conservative risk. Only confirmed, specific obstacles move particular wires earlier than components.
- **Persistence/export:** Persist physical build progress as a versioned optional project field without breaking older projects or editor save/undo/recovery. The 1:1 printable placement mask uses original board/pad geometry and scale-verification measurements.

These boundaries are intentionally **systemic**: do not add a "working" animation by substituting spheres, simplified lines, HTML label clouds, hidden completed objects, or an extra renderer for the underlying source and physical-state problem.

### Milestone order and what may be implemented

Follow the concrete deliverables and acceptance gates in [section 11](docs/phase9/implementation-plan.md#11-incremental-milestones-and-acceptance-gates).

- **M0:** Requirements, implementation architecture and acceptance gates (documentation established).
- **M1:** Pure source contracts: exact wire lengths, stripping, bend classification, pins, joints, net labels.
- **M2:** Pure dependency planner, physical completion ledger and visible-scene projection.
- **M3:** Reusable read-only projection in the existing CAD renderer, with editor regression coverage.
- **M4:** Integrated wizard, reference dot, per-finding access review, native panels and central substep navigation.
- **M5:** One complete component physical build: alignment, pins into holes, board flip and eligible solder, with timeline.
- **M6:** Exact source-driven wire preparation: straightened wire, cutting, stripping, insulation mark, meaningful bends.
- **M7:** Progressive wire insertion into actual holes with earlier completed objects still visible.
- **M8:** Shared-hole twists, deferred solder and board-face-dependent physical actions.
- **M9:** Save/resume, design-change review, correct printable 1:1 PDF.
- **M10:** Integrated full-build verification and native animation/UI regression acceptance.

M1 and M2 must be proven with **pure tests before** building the visual system upon them. Each later milestone must preserve earlier behaviour. New features may require refinements to the milestone decomposition, but changing a source-data invariant requires updating the plan and explicit owner review, not an unrecorded workaround.

### On-demand Docker verification environment

- The owner can run an on-demand, Docker-isolated Linux GitHub Actions runner on their Windows PC. Instructions: [docs/phase9/docker-runner.md](docs/phase9/docker-runner.md). The workflow is `.github/workflows/p9-verify.yml`, restricted to trusted pushes to `p9`, using label `protobo-p9-docker`.
- After committing testable code on `p9`, inspect the latest GitHub Actions job and its uploaded verification report/log when a runner has executed it. An offline runner or merely queued job is **NOT RUN**, not a pass.
- The Linux runner checks TypeScript, Vitest, frontend build and Rust unit tests. It does not certify Windows installers or the native Windows GUI. Continue requesting owner-run visual checks at specified animation steps.

### What counts as verified

- Prefer focused unit tests for each source computation and graph operation, using real project fixtures when available; add fixtures for missing physical scenarios. Do not use an **unrouted** benchmark as evidence of wire-assembly correctness.
- For TypeScript/frontend verification, run `npm run verify:local:frontend` when dependencies and a runnable checkout are available. Run `npm run verify:local` for full verification where the native Rust toolchain is available. See [docs/local-verification.md](docs/local-verification.md). Focused `npm test -- <file>` and `npm run typecheck` may help during iteration but do not replace the milestone gate.
- An animation acceptance check requires actual native viewport observation at time 0, an intermediate frame and time 1, plus Replay/scrubbing and camera controls. Inspect physically installed object visibility **before and after** the operation.
- Build/test tools may not be available to every connected agent. If a tool cannot run, record **NOT RUN** with the reason. Never call a task tested, fully integrated or accepted when its actual verification was not executed.
- No milestone is accepted solely because files were committed, a widget appeared or a compile succeeded. State the known limitations directly and preserve the pending acceptance check.

### Commit and handoff discipline

Commit only the scoped milestone code, tests and accompanying progress record on `p9`; avoid unrelated refactors. Prefer several small, auditable, reversible changes over a large speculative rewrite. Never claim "finished" after a partial vertical slice.

For each handoff or resumed session, record in [docs/phase9/implementation-plan.md](docs/phase9/implementation-plan.md):

- The current milestone and exact finished subfeatures, with requirement section references.
- Changed files and any deliberate deviation from the recorded architecture.
- Commands executed, their **actual** results, and outstanding native visual validation.
- Open blockers/unknown source data, unresolved bugs, and the precise next increment.
- The branch and commit SHA supporting that record.

Check the current checkpoint in the Phase 9 implementation plan. Prove the physical source contracts before building the wizard or animation.


## Product invariants

- Windows desktop, not a browser-hosted product. Tauri 2 / React / Three.js.
- Viewport navigation uses immediate, non-inertial OrbitControls as in the
  original CAD interaction: middle drag orbits, right drag pans, regardless of
  auto mouse/trackpad detection; trackpad mode additionally allows primary drag
  to orbit. Camera may orbit over and under the board, with polar range 0..180
  degrees and unrestricted azimuth. Never replace the input model with kinetic
  TrackballControls to remove polar limits; never enable camera damping/drift.
- The bottom-right 3D viewport has a **view-only normal toggle** beside the
  orientation widget: Component up (+Y camera pole) or Solder up (-Y camera
  pole). Switching sides reflects the camera position over the *current orbit
  target*, preserving pan and zoom distance, with no change to board poses,
  component placements, physical normals or editing history. The reference
  grid moves from underneath the board to above its component face when
  Solder up is selected. OrbitControls caches its up quaternion at creation:
  unmount the old controls, change the camera up axis, and construct new
  controls only after that change, so both sides have the same 0..180 degree
  vertical orbit range and the original immediate CAD controls. The toggle is
  transient viewport state, not serialized into the project. Render the
  normal-selection control as a **clickable 3D instrument within GizmoHelper's
  HUD scene**, spatially associated with the orientation axes, not an HTML
  button over the canvas. The plate stays screen-aligned and position-fixed
  while the compass turns. It must be a **direct Scene child**, not a child
  of GizmoHelper's rotating scene. Use the main camera's world quaternion,
  CSS pixel viewport dimensions and camera FOV to anchor the mesh at a fixed
  bottom-right pixel position, so orbiting, panning and zooming never cause
  positional or orientation drift. It is a plain green rectangular **3D box mesh** and a black
  perpendicular 3D arrow made from shaft and cone meshes (not a 2D sprite).
  The plate geometry must lie in its own **local XZ plane**, with the
  perpendicular black cylinder+cone pointing along **local Y**. Do not put
  the plate on XY with the arrow along Z: from a front-facing HUD view that
  projects as a black dot rather than an upright shaft. Set
  `HUD_BOARD_PITCH_DEG` in `CameraNormalGizmo.tsx` (fixed at 0°) to keep
  the plate edge-on and the arrow upright. The camera-anchored HUD must use
  real depth testing and depth writes between the black shaft/cone and green
  board, so an arrow pointing behind the board is properly occluded instead
  of drawing through its surface. Preserve the near-camera HUD position,
  avoiding occlusion by the unrelated main 3D assembly. Keep thin black
  outlines on all visible box edges. The plate stays screen-stationary,
  while clicking reverses only the arrow's normal (up/down) and the
  camera's view normal.
  Avoid text, textures, or labels on the plate.
  The compass uses CAD-facing axis labels X/Y/Z with Z upward, even though
  Three.js internal axes remain X/Y/Z with Y upward. Map world X -> CAD X,
  world Z -> CAD Y, world Y -> CAD Z. Display the same mapping in the
  properties inspector without changing any serialized coordinates.
- Loading feedback is managed by one transient concurrency-safe registry in
  `src/app/loading-tasks.ts`. Track native KiCad import and project open as
  indeterminate tasks, native model preparation as completed/total footprints,
  selected/placed component models by their actual record readiness, and
  viewport canvas (re)mount/reset until its first rendered frames. The
  loading status lives **inside the viewport**, not in a separate fixed app
  footer. Foreground operations such as Place All and viewport resets blur
  the viewport with a centered loading card. Model conversion in the
  background uses a small nonblocking indicator inside the viewport, so long
  KiCad model conversions do not prevent editing. A startup import can use
  its existing dialog. Do not invent progress for an operation with no counts.
  **Project open and KiCad import are single architectural operations**,
  not just native file read tasks. The task starts after file selection,
  presents before document hydration, then transfers via
  `project-load-lifecycle.ts` to the viewport. The same task persists through
  the first rendered frames and terminal readiness of all *placed* model
  resources; unrelated background model conversions do not block project open.
  The scene coordinator checks current document object identity, not the
  reused saved project ID, so stale callbacks never finish a newer load.
  It also schedules final rendered frames after model readiness before
  releasing the blur. The startup dialog uses the same loading registry.
  A task's owner must finish it on failure, cancellation or cleanup.
  Place All is time-sliced across candidate checks with
  `planPlaceAllSteps` / `planPlaceAllAsync`, and must yield the UI frame
  before processing so the blur and progress paint instead of freezing.
  Both synchronous and asynchronous flows use the same planner and the
  same atomic document update for correct undo, validation, and collision
  behavior.

- The sole physical editing viewport is 3D. The read-only KiCad schematic viewer is implemented.
- SolidWorks-inspired left project tree, configurable inverted wheel zoom, rectangular S shortcut bar, W wiring tool. **Never overwrite mouse navigation for trackpads:** Mouse mode preserves middle-mouse orbit/right-button pan. Trackpad mode uses primary-button orbit/right-button pan. Settings has Auto, Mouse and Trackpad choices persisted across sessions. Auto uses Rust native device enumeration (Apple HID/Windows PnP) with a mouse-first mixed-device rule and a manual override, because WebView events cannot reliably identify which device produced an individual synthesized click.
- Wires are defined by structured geometry, never by Three.js mesh objects.
- Wire extrusion exposes six bidirectional endpoint-axis arrows (forward/backward/left/right/up/down). Dragging is constrained to axes, never freehand.
- Incomplete wires are allowed and saved. Diagnostics must never silently discard user geometry.
- Crossing conductors do not electrically connect automatically. Soldered taps and through-hole transitions must be explicit.
- Wire colour belongs to the electrical net when known.
- KiCad files are read-only inputs. Rust owns KiCad parsing, model/footprint mapping, source snapshotting, project diffing and filesystem watching.
- Source edits in KiCad cannot silently delete component placements or wires in EddyCraft; show a reviewable change set.
- No autorouter in V1. Ordinary wire extrusion already supports power buses and branches.
- Complete assembly GLB export preserving mesh hierarchy and materials is planned for Phase 7; individual model GLB conversion and caching already exist.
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

- Pad and hole picking is **always view-side and ray-distance based**: the
  physical top and bottom copper pads each have their own instanced hit
  targets, at their actual respective substrate Y surfaces. Never reuse
  the top-face hit targets for underside clicks or impose a constant
  top-face priority. The closest actual ray intersection wins, regardless
  of camera-normal mode. Hover/selection halos render on the face actually
  selected and do not themselves intercept pointer picking.
- A clicked underside hole is a transient selection annotated with
  `side:'bottom'`, so wiring from underneath starts below that board's
  physical lower surface, including its specific thickness on multi-board
  assemblies. Front-side clicks and legacy unannotated addresses start
  above the component face. Only drilled-hole columns/rows and board
  ownership persist in saved wire anchors, never the transient picked side.

- A wire may pass through the board only at a drilled hole wide enough for the wire. Continuing a downward drag through to the bottom creates a physical soldered-through-hole joint on the underside pad. It does not imply KiCad net connectivity.

- Vertical arrows must share the active wire tip's exact X/Z axis; do not visually move them sideways. Never fade committed wire segments. Only new, uncommitted drag-preview portions get black diagonal construction hatching wrapped around their cylinders.
- Solder graphics fill each occupied drilled hole with a barrel and fillets on both top and bottom pads, including the wire starting hole. They are visual geometry, not automatic KiCad net joins.

## Viewport visibility and CAD display styles

- The **3D Assembly document-tab bar** contains an Eye visibility menu for
  **Footprint component side, Footprint solder side, Components, Wires, Board and Grid**, and a Cube display-style
  menu with **Shaded, Unshaded, Wireframe and See Through**.
  A setting must alter rendering only; it must not remove a component, wire
  or footprint from the project. The eye menu's footprint option controls
  the **virtual footprint guides**, separately on the component and solder
  faces, not the underlying KiCad
  source or the physical model. The existing browser board-eye and View/Grid
  command operate on the same visibility state.
- By default only **Footprint solder side** is enabled. The user may enable
  **Footprint component side** as well to show both. Footprints are not
  dependent on Components visibility: hiding 3D meshes must preserve the
  virtual footprint guides on the enabled faces. Migrate the previous single
  Footprints visibility preference to the new solder-side setting.
- Persist these **per-device preferences** in localStorage using
  `src/app/assembly-view-settings.ts`, never in the project document. Loading
  corrupt/older preferences should fall back to visible/shaded defaults.
- Changing the display style repeatedly must preserve all board/pad geometry
  and source materials. Do NOT pass style-dependent materials via the
  instancedMesh constructor `args` when geometry is shared, because R3F may
  remount and dispose shared geometry. Keep pad meshes mounted and swap
  declarative material attachments. Shared cached feature-edge geometry and
  materials must not be auto-disposed when a style is hidden.
- Display styles apply to the 3D board, imported component GLBs, placed leads,
  solder and wires. In Unshaded use flat colors. Wireframe displays geometry
  lines. **See Through** uses faint transparent surfaces plus
  `THREE.EdgesGeometry` at a meaningful crease-angle threshold to avoid
  showing most triangles in tessellated STEP/GLB objects. Cache feature edges
  by source geometry and preserve original GLB materials. Keep the 3D
  interaction hit targets active and feature-edge lines non-raycast, so view
  modes never prevent part selection or hole wiring.
- If Components or Wires are hidden mid-gesture, cancel/release the relevant
  drag and camera lock. Visibility and shading controls should only appear
  while the 3D Assembly tab is active, with keyboard-accessible menus and
  checkmarks to reveal current settings.

## Component manipulation and staging

- Hovering a 3D component highlights the actual model. Clicking selects
  it and activates Move with its handles, unless the part is locked. Clicking
  empty workspace deselects. The Select and Move ribbon tools remain distinct.
- Component manipulation uses ONE **board-aligned, zero-thickness planar XY
  gizmo**: four arrow silhouettes for constrained world X/Z motion, a square
  center for free movement across the board, and a flat rotation annulus with a
  rectangular grab knob. All planar controls are real world geometry with camera
  perspective, not screen-space overlays, extrusions or 3D CAD handles. Their
  world Y coordinates must be identical, matching the owning board face.
- **Flip is an S-menu action, not a viewport control.** During Move mode,
  the S menu shows "Flip to Solder Side" when the selected component is on
  the component face, or "Flip to Component Side" when on the solder face.
  A group spanning both faces shows "Flip to Opposite Sides". Follow the Flip
  command with a visible separator and the existing Accept and Discard
  actions. Hide Flip when there is no movable selection. The flip operation
  must use the editor's existing single/group state transitions and remain
  reversible via Discard of the Move session.
- All planar controls use flat warm ivory #E5DCCD with near-black #141411
  edges; hovering an individual arrow, center square or rotation ring/knob
  changes only that control's fill to a lighter warm hue, without glow,
  lighting gradients, or altering the model. Keep independent hit proxies
  distinct from visible zero-thickness shapes. Component gizmo screen size is
  112px (2x prior 56px); wire gizmo stays 29px.
- Rotation uses 90-degree detents only (0/90/180/270, snapping at 45-degree
  thresholds), and the knob follows the component's yaw. Persist quarter-turns
  via `rotationQuarterTurns` and clear prior free-yaw override; historical
  documents with optional `rotationDeg` remain readable. Free and axis
  movement share the editor placement gesture, snapping, undo and validation
  policies; no free Y translation or pitch/roll.
- Component gizmo horizontal origin follows cached transformed visible model
  bounds instead of always using footprint pad 1; the rendering plane comes
  from the owning board face and must not move with model height.
- **No forced placement from outside the perfboard.** Anywhere over the
  board substrate, components snap to the closest drilled hole. Outside its
  outline, X/Z placement stays fully free with NO attraction back toward the
  substrate. The optional `ComponentPlacement.freePositionMm` persists
  staged coordinates, while older hole-anchored files remain valid.
- Right-clicking a component exposes **Lock placement** or **Unlock
  placement**. Optional `ComponentPlacement.locked` persists in the
  assembly. Locked parts can still be selected and inspected but not moved,
  rotated, flipped, or unplaced. Lock toggles are undoable; incompatible
  actions are hidden contextually.
- **Delete/Backspace** on a mounted/staged component opens an in-app
  confirmation and Unplaces the physical object only. The KiCad source is
  never deleted. Undo restores the placement.
- **Opposite-face footprint guide:** A committed KiCad component on the top
  face projects its footprint outline, pad rings, numbered pins and available
  KiCad pin/net labels onto the **underside** of the perfboard, as a white,
  silkscreen-style virtual marking. A component on the underside projects
  onto the **top**. Include reference/value labels. Use F.SilkS artwork when
  available, falling back to fab outlines or the footprint bounds. Do not
  invent electrical pin names: label pins with imported KiCad connection
  strings when present, omit unconnected placeholders.
  The projection follows the same footprint anchor and rotation as the
  component, and must disappear while staged off-board. It is a **single
  transparent, non-pickable texture**, not an actual edit to KiCad silkscreen
  or a new physical part. It must NEVER obstruct hole picking in Wiring mode.
- **Placed through-hole component pins receive visible solder joints.**
  Their physical joint assignment comes from the actual KiCad footprint
  through-hole pad instance, transformed by placement side, orientation and
  anchor, not from approximate GLB mesh bounds. Pad centers can reach the
  nearest drilled hole by a **short visualized bent lead** for small pitch
  mismatches (up to 1.15 mm on a 2.54 mm pitch perfboard, always below half
  the configured board hole pitch). Distinct pads can share a hole only with
  a collision warning. Off-board staged parts, SMD pads, non-plated mounting
  holes, holes too small for the pin, or offsets exceeding the bend allowance
  MUST NOT get fabricated solder.
- Draw a small silver lead inside the selected hole, a bent segment from
  pad to hole only when needed, and solder fillets on both pad faces, matching
  established Wire visual style. Avoid stacking solder if a wire already
  occupies that hole, and do NOT put the solder geometry in the component
  picking group, so Wire mode can still click a drilled hole through it.
  Lead geometry is illustrative, not actual model deformation; solder does
  NOT infer KiCad electrical connectivity automatically.
- **Wire tool has priority over 3D component meshes.** In Wire mode,
  placed component models and previews must not register R3F pointer
  interaction handlers or occlude the board's hole hit targets. Their
  3D render remains visible but left-clicking through them selects the
  underlying perfboard hole and starts a wire, not component Move/Select.
  Switching to Wire clears prior component selection. Restore all
  component hover, selection, context menu and manipulation interactions
  when leaving Wire mode. Regression tests cover this tool-specific policy.
- **Wire gizmo dragging always locks the orbit camera.** On arrow pointerdown,
  disable the active OrbitControls synchronously, then hold a transient
  `wireHandleDragging` store flag until pointerup/cancel or the wire/tool
  ends. This matters for Mac and Windows trackpads, whose primary drag
  otherwise rotates the viewport and the wire handle simultaneously.
  Never persist this gesture flag in the project document.
- **Native WebView context menus are suppressed globally** outside text
  inputs, including the schematic canvas and editor panels, so users never
  see "Reload / Inspect Element". Do not block React right-click handlers,
  since they open **EddyCraft-specific** context menus for components, wires,
  and schematic views. Text selection and native text context menus are
  permitted only in actual inputs (including readonly input/textarea),
  selects and editable text controls. All ordinary UI text is nonselectable
  on macOS/WebKit as well as Windows.
- The visible wire-creation command is called **Wiring** (shortcut W).
- Clicking empty board/canvas clears component selection. Hide contextually
  unavailable actions instead of leaving disabled clutter in ribbons,
  menus, and the command palette.

## Document lifecycle & recovery

- A document is dirty when any serialized field differs from the last successful manual Save/Open snapshot. Undo can make it clean again.
- New, Open and Close must ask Save / Don't Save / Cancel if dirty, and failing or canceling manual Save must leave the document intact.
- Automatically write a separate recovery snapshot in app data after every document mutation with a short debounce, using the stable project ID in its filename. Manual Save always remains a distinct operation to the selected .protobo file.
- All native recovery filenames are validated server-side. No restore screen is implemented yet. Never silently overwrite a manually saved project with recovery data.

## KiCad first slice
- Import through the Rust native KiCad CLI boundary, not frontend file parsing.
- The Schematic tab is read-only and uses inert SVG images. Imported components remain unplaced in the assembly browser.
- Never block first launch, schematic import, or physical editing on 3D model conversion. Models for placed components are prepared on demand from their KiCad footprint references.
- Whole-library 3D model preparation is an explicitly optional action under Settings, with an up-front approximate 1–2 hour warning. It must not be presented as a prerequisite.
- User-facing model dialogs use short plain-language explanations of purpose and elapsed/remaining time. Do not expose implementation machinery such as Rust, C++, Open Cascade, hashing, GLB cache schemas, or internal file preservation guarantees in promotional/supporting UI text.
- All meaningful native/UI warnings, errors, import lookup attempts, conversion failures, and uncaught exceptions go to the ONE persistent app-data `app.log`, using `src-tauri/src/logging.rs`. Do not add per-feature `.log` files, per-operation export commands, or logger panels in task dialogs. Help > Application log is the only viewer/export entry point. Imported models and schematic editing must remain usable when optional parts are missing.
- KiCad CLI native STEP/WRL tessellation uses validated reusable GLBs. At most two isolated conversion processes currently run in the bulk converter. Increasing parallelism requires future measurement on typical model sets and available memory.
- Never claim model display when the viewport still renders generic placeholders. Windows CI verifies compilation, not a real KiCad runtime tessellation on the user's computer.

## Phase 4 multi-board rules (implemented baseline, historical acceptance notes)

- Persist stable `boardInstances` in projects, preserve the older `board`
  field as primary compatibility geometry. Each independent board has an
  X/Z center, a quarter-turn orientation and optional join metadata. Never
  infer an electrical net from an edge join.
- Do not derive component board ownership from reference text or from the
  current viewport. Use `ComponentPlacement.boardId` for placed parts and
  `componentBoardAssignments` for unplaced destinations. Legacy placements
  and wires belong to the primary board.
- `edgeTabs` denotes non-drilled solid copper edge fingers and four true
  circular mounting bores, never oblong cutouts. The 7 × 9 cm profile uses
  documented 806-hole, 48-finger and 4 × Ø3 mm fixing-hole counts; precise
  manufacturer XY positions are NOT known. Other sizes remain nominal.
  Physical outlines and drilled-hole grids are distinct, and rendering and
  board collision bounds must agree.
- Only permit board edits and rotations when source geometry and existing
  assignments remain safe. Existing primary-board wiring is local to its
  original board; it must not be silently rebased or treated as secondary
  board wiring. Joined boards cannot be independently resized or rotated.
- Place All accepts an explicit board and side per component, defaults to
  component side and preserves all previously placed/locked components.
  The KiCad sheet grouping is a batch assignment affordance, not a new
  KiCad electrical association. No net-based routing is implied.
- The entire bottom bar opens the Problems drawer; its top heading also
  collapses it. Use the shared `CadSelect` instead of browser-native
  `<select>` controls. Per-row Place All previews are STATIC thumbnail images
  from the shared offscreen renderer, never interactive WebGL canvases.
  Board overlap reports
  a geometric error; footprint/courtyard overlaps are conservative warnings,
  not claims of precise imported mesh interference. Keep the single app.log.
- Phase 4 is merged and owner-accepted. Preserve these multi-board invariants;
  distinguish current feature status from future native, electrical or manufacturing
  validation. Never claim a test passed if it was only added to the repository.


## Component move-session and footprint preview rules

- The `move` tool is an exclusive per-component session. While selected,
  other component/browser/schematic selections and new placement gestures
  must not steal the gizmo. The `Space` shortcut calls
  `finishCurrentMove`; active drags must be released first, never silently
  discarded. Switching to other tools intentionally exits Move.
- The Place All footprint thumbnail and the Footprint-only model viewer tab
  **must** use the same `buildBacksideFootprintLegend` and canvas rasterizer
  as `BacksideFootprint` in the assembly. A fabricated bounding rectangle
  or simplified pad-only diagram is misleading. If the import lacks source
  geometry, show a clear unavailable state.
- Both thumbnails open `ModelPreviewModal` with separate initial tabs.
  Keep the 3D Model tab's footprint/pad overlay checkbox. Escape must close
  the top model viewer without closing Place All beneath it.


## Active Move input and collision visualization

- The selected component's Move gizmo exclusively owns pointer interactions.
  Disable board body ray picks, copper pad picking and HoleHitTargets while
  Move is active. Suppress stale hover/selected hole halos without triggering
  a rejection toast on the click. Normal hole picking resumes on Space.
- Compute symmetric collision pairs for component placements **on the same
  board** using actual imported footprint extents and shared drilled holes.
  Mark *both* participants, including when a drag candidate is colliding.
- Red glowing overlays are transient and must not mutate shared GLB models
  or their materials, intercept input events, or serialize to the project.
  Stagger each participant's pulse phase deterministically. This is not a
  complete 3D triangle intersection solver.


## BVH collision engine

- The collision detector combines original same-board footprint/occupied-hole
  warnings with real imported GLB triangle intersections. Do not replace the
  former with bounding-box-only contact tests.
- Model world matrices must match `PlacedComponents` / `PartMesh` exactly,
  including board transforms, mirror under the board, KiCad model transform,
  glTF metres-to-mm scale, and GLB child transforms.
- Cache acceleration data by immutable BufferGeometry using
  `MeshBVH(geometry,{indirect:true})` so shared GLB indices and materials
  remain unmodified. Broad phase is world-space AABB; narrow phase BVH
  triangle intersection, not just bounding box overlap. No exact mesh
  collision can be claimed without loaded 3D meshes.
- Preserve symmetric red feedback with a visible minimum opacity and staggered
  phases. A malformed imported model must not throw through the React scene.


## Problems and conservative automatic layout invariants

- Do not maintain stale non-undoable Place All warnings across history
  transitions. Staged placements carry their capacity/unsupported-pad reason
  in the project; Problems recomputes those live from the current document.
  Physical component collisions are errors, not warnings. Wire/component
  intersections are intentionally not a diagnostic at this stage.
- Problem dismissal is local to the current editor document/model revision.
  It should clear from the drawer and counters, then legitimately reappear
  when the underlying condition changes. Never persist dismissals to the
  project or quietly suppress a newly introduced error.
- Ctrl/Cmd+A multi-selects all imported components, including unplaced ones,
  while respecting text input focus. Single-component operations must not
  silently act on the entire multi-selection.
- An unplace confirmation's session suppression belongs only in React app
  memory, shared across its entry points, with a visible inline checkbox.
- Place All belongs beside Components in the browser tree, not in the command
  strip. Its bounded search validates pad/hole alignment, footprint
  collision and available 3D model interference. It must not place parts
  with detected collisions merely to maximize fitted count. Stage overflow
  components visibly in one row outside the assembly, retaining their board
  assignment and an undoable staging reason. Do not mistake incompatible pad
  geometry for board capacity.
- Re-place All requires explicit warning/confirmation after all parts have
  placements. Preserve the original wires, warn that physical connections
  may be broken, and push one undoable document edit.


## Phase 4 final UI acceptance notes

- A physical board's selected solder-finger sides are saved in
  `fingerEdges`. With no explicit selection, use only the two **short ends**,
  never both long rails by default; no corner contacts. Preserve presets
  and validate the side list during project deserialization.
- Joined-board detach handles are real 3D geometry, revealed only by an
  explicit board click and visually struck through with red. A first pending
  join dims other candidates without disabling them.
- Gizmo screen size is a presentation property tied to camera projection;
  drag distances, snap increments and persisted positions remain millimetres.
- Ctrl/Cmd+A must survive right-click on a selection member. The bulk
  context menu offers only Unplace selected. Backspace/Delete are also
  bulk actions; locked components remain unchanged, and one undo restores
  all removable placements. Session-only suppression of the confirmation
  must be visible in the dialog footer.
- Do not style custom sheet selectors with the schematic toolbar's icon
  button rule. Keep labels ellipsized and the chevron visible on one row.


## Final interaction expectations for Phase 4

A board's active selection visual state is separate from its persistent ID.
Space deselects the board and cancels a pending join in Select mode. Display
only one detach handle, above the true shared-edge midpoint, when either
board in the joined pair is explicitly selected. Dim only alternative edge
handles on the same board as the pending first join.

Component geometry is selectable, not a gizmo. Only visible translation
arrows, square free-move target and rectangular rotation knob/ring receive
grab pointer cursors; face flip is available through the S menu. Preserve 3D collision glow independently of selection/hover color.
Right-clicking a selected component keeps it selected.

Ctrl/Cmd clicks across the component browser, schematic and 3D models
toggle one ID in a multi-selection, without initiating drag. Treat
modifier-click during an idle Move state as an explicit switch into group
selection but never lose a live pointer gesture. The context menu must offer
Place for the unplaced subset and Unplace for the placed unlocked subset.
The selected-only Place planner must retain the entire KiCad import while
limiting its pending list, so pre-existing component footprints remain
available for collision checks. Do not silently move other placements.


## Gizmo appearance and ownership transfer

- Component manipulator silhouettes and the warm monochrome palette live in
  `src/viewport/gizmos/PlanarComponentControls.tsx`; their SVG references
  contain only the XY artwork. Screen dimensions live in
  `src/viewport/gizmos/gizmo-theme.ts`. Keep hit proxies and persisted
  physical measurements independent of those presentation values.
- On dragging between boards, convert from the source board local X/Z into
  common assembly world X/Z, select the board whose physical outline
  contains the target, and transform into that board's local X/Z and
  drilled-hole grid. Preserve the component's world-facing orientation
  across board quarter-turns and do not mutate the source placement while
  the gesture is live.
- `commitPlacementGesture` changes placement board ownership and the
  separate per-component board assignment in the SAME history snapshot.
  Undo/redo must revert both. The gizmo should be shown and positioned on
  any board, not only the primary board. Browser drag should obey the same
  coordinate mapping. Wires remain in place, so do not assert electrical
  continuity after a cross-board transfer.


## Exclusive editing sessions and grouped 3D transforms

- `editSession` is transient editor state, not serialized into the project.
  Starting Move/Wire or the first Board Join edge captures the immutable
  document plus undo/redo history. Accept drops the checkpoint and exits
  the mode. Discard restores the original document and histories, including
  any edits committed during the session. Do not permit implicit tool switches
  or lingering puzzle handles from board clicks while a mode is active.
- Only component-related Place/Unplace and move/rotate/flip operate within
  the current Move session. Wire and board tools cannot take control before
  explicit Accept/Discard. Space accepts, Escape discards except during an
  active drag when it first cancels that gesture. The viewport top-right
  check/X icons always expose both operations.
- Group transformations use common assembly-world anchor coordinates.
  Rotate around the group's centroid, translate all components by the
  same amount, and flip every member's face. Find a *single* snapping
  delta from one eligible component on a board, then apply it to the whole
  group to preserve rigid offsets. Don't individually snap every component
  and introduce distortion. Commit the group in one undo entry.
- Gizmo invisible pointer hit proxies must precede occluding model meshes
  in raycasting, even when the model is closer to the camera, while ordinary
  body clicks must not pretend to be handles. The selected GLB edges should
  be green. Browser drag must capture the pointer and suppress native HTML
  dragging on Mac trackpads.

