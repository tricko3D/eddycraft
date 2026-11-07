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

### Phase 4 preview (unverified)

The draft Phase 4 branch adds a pad-per-hole perfboard library (common nominal
sizes and custom hole grids, with optional real edge tabs), a New Assembly /
Board Library picker, a compact Modified/Saved and mm status bar with a Problems
drawer, and conservative Place All for remaining KiCad through-hole components.
It retains manually placed components and reports unplaceable ones. Missing or
failed 3D models can be retried individually from Problems.

These Phase 4 changes are **not yet verified with a native Tauri build or a
real KiCad project**. The diagnostics drawer is physical/application guidance,
not electrical DRC. No auto-wiring or multi-board assembly is implemented.
