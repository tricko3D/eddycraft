# ProtoCad

ProtoCad is a Windows-first, 3D-first electronics prototyping CAD application. KiCad defines the circuit; ProtoCad defines its physical construction.

## Status

Early development (0.1 workspace prototype). Includes a 3D perfboard, manual wire geometry and a light-first CAD interface. **KiCad read-only schematic import and a preliminary physical placement workflow are implemented, but electrical connectivity and manufacturing validation are not yet implemented.** Do not use prototype wiring to manufacture a circuit.

## Windows setup

**A successful `npm install` is not enough to launch Tauri.** You also need Rust/Cargo and the Microsoft C++ native toolchain.

See **[Windows development setup](docs/windows-setup.md)** for the complete installation guide, including Microsoft C++ Build Tools, Windows SDK, Rust MSVC and WebView2.

Once installed:

```powershell
npm install
npm run doctor
npm run tauri:dev
```

A prerequisite check runs automatically before Tauri development and packaging. To preview just the frontend (without native file operations), use `npm run dev`.

## Mouse and trackpad navigation

ProtoCad's desktop backend reads the OS input-device inventory automatically
(Apple HID on macOS, Plug-and-Play on Windows). Navigation defaults to:

- **Mouse:** middle-click drag orbits, right-click drag pans, preserving the
  original CAD navigation.
- **Trackpad:** primary-click drag orbits, secondary-click drag pans, including
  Windows precision touchpads and Mac trackpads.

**Settings > Automatic navigation** uses detected connected devices. The
Settings menu also offers **Mouse navigation** and **Trackpad navigation**
overrides, saved across restarts. If a physical mouse and trackpad are both
connected, automatic mode prefers the original mouse controls. Device
enumeration cannot always attribute a synthesized WebView mouse click to a
specific connected device, so use the override for mixed-device setups.
If device discovery fails, macOS falls back to Trackpad, Windows to Mouse.

## Assembly layer visibility and display modes

Two small controls in the **3D Assembly** tab strip manage the viewport.
The **eye** menu independently shows or hides **Footprint component side**,
**Footprint solder side**, Components, Wires, Board and Grid. Footprints appear
on the solder side by default. Enabling the component-side option displays the
guides on both faces without changing the actual KiCad source. The **cube** menu
selects **Shaded**, **Unshaded**, **Wireframe**, or **See Through**.
The last mode combines see-through parts with geometric feature outlines,
filtering most triangle seams introduced when KiCad STEP models are
tessellated into GLBs. Controls change only the view and are remembered
on that device; they do not delete or modify physical assembly data.

## macOS setup and packaging

On a Mac with Node 22+, Rust and Xcode Command Line Tools installed:

```bash
npm install
npm run tauri:icon
npm run tauri:dev:checked
```

On a fresh Mac checkout, generate the Tauri icons before starting the native app, otherwise `tauri::generate_context!()` can fail because `src-tauri/icons/icon.png` is missing. For a packaged `.app` and `.dmg`, run `npm run build:mac` instead, which generates the icons automatically.

`build:mac` checks the code locally, generates macOS icons, then builds native
`.app` and `.dmg` bundles. See the [macOS build guide](docs/macos-setup.md)
for prerequisites, KiCad locations, outputs and signing limitations.
macOS packaging has not yet been verified on an Apple machine.

## Tests and packaging

```powershell
npm run typecheck
npm test
npm run test:doctor
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

`npm run tauri:icon` regenerates Windows icon resources from the SVG source when necessary.

## Architecture

Tauri 2 + Rust native backend, React 19 + TypeScript frontend and Three.js / React Three Fiber. Rust owns KiCad parsing, snapshots and change detection. The physical document and wire editing belong to TypeScript.

Read AGENTS.md, docs/architecture.md and docs/product.md before making changes. See docs/roadmap.md for current milestones.

This repository remains separate from Perfboard Studio. All code or assets reused from other projects require a license review.

## Physical placement and current limitations

ProtoCad now imports KiCad footprint definitions and can prepare and render
cached 3D component models, including in an isolated model viewer. The
`feature/phase-3-interactive-placement` branch adds drag-to-place, physical
3D axis/rotation/flip gizmos and conservative pad/hole placement warnings.

It remains a prototype, **not an electrical design-rule checker** or
manufacturing validation tool. Exact 3D model-to-board height alignment is
not yet reliable for every component, see
[issue #9](https://github.com/tricko3D/protocad/issues/9).
Important warnings and errors go into the single local app.log under
Help > Application log.

### Phase 4 preview (draft PR #11, unverified)

The draft Phase 4 branch adds multiple physical perfboards to the 3D
assembly. A **+** beside Boards opens a list-based board chooser with a
3D preview. A selected board's type can be changed in Properties. Common
pad-per-hole layouts and custom dimensions are supported, optionally with
solid surface copper solder fingers and four drilled mounting holes. The
documented 7 × 9 cm profile contains 806 regular holes and 48 solder fingers;
other sizes are nominal. Separate boards receive
a fixed initial gap, rotate in 90 degree increments when safe and can be joined
by clicking actual 3D puzzle-shaped geometry on one board edge followed
by an edge of another. No join handles appear for single-board assemblies,
and joined edges expose an orange 3D separate control. The app rejects
self-joins and conflicting board geometry.

Each KiCad component has a saved board assignment. The Place All dialog
assigns individual unplaced components, or whole KiCad schematic sheets, to
boards and selects the component or solder side. Existing placements are
preserved. A compact Problems drawer opens from anywhere on the bottom status
bar or its heading and reports placement warnings, board collisions and
import/model errors. Place All shows static component 3D snapshots (footprint
fallback if the model is unavailable) beside the actual KiCad pad diagram.
Native option selects have been replaced throughout the React UI with a
consistent custom keyboard-accessible dropdown.

**Limitations:** not compiled or native-tested on Windows or macOS in this
environment. Real 3D clearance is approximated with footprint bounds,
not full mesh collision testing. Wiring and hole editing on secondary boards
are not yet supported, and joined/occupied board rotation is restricted to
protect existing geometry. Electrical DRC and autorouting are not implemented.


#### Component inspection and Move sessions (Phase 4 draft)

In Place All, click the 3D snapshot to inspect the component's 3D model or
click the footprint thumbnail to open its dedicated Footprint tab. The model
viewer has **3D Model** and **Footprint** tabs; the first retains the
Show footprint and pads checkbox. The latter uses the same KiCad-derived
footprint drawing as the placed part, not a generic pad-only approximation.
If no imported source graphic exists, no replacement footprint is invented.

A selected component's Move gizmo owns selection until **Space** ends that
move operation. Other components cannot steal the arrows by being clicked
through the assembly; finish the current movement before selecting another.
In-progress drags still require releasing the pointer before the tool exits.


#### Place All, Problems and component selection (Phase 4 draft)

Place All is a compact control beside Components in the assembly browser.
It tests hole alignment and available 3D model collisions before placing
parts. Parts that do not fit are kept in a tidy floating row to the right
of the assembly, with a Problems warning recommending a larger board for
capacity failures. Once all components have positions, reopening Place All
asks for confirmation before rebuilding the placement. All wires stay in
place, so their component contacts may need reconnection.

Detected component intersections are Problems errors and appear with the red
3D highlight. Intentional wire routing under components is left unchanged,
without wire/body collision warnings. Problems can be temporarily dismissed,
and reappear after the underlying assembly changes. Ctrl+A/Cmd+A selects all
KiCad components. Unplace offers a session-only Don't ask this again option.

These refinements are committed in PR #11 but still require a real native
Tauri test and TypeScript/Vitest verification.
