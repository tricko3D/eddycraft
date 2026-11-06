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

## macOS setup and packaging

On a Mac with Node 22+, Rust and Xcode Command Line Tools installed:

```bash
npm install
npm run build:mac
```

This checks the code locally, generates macOS icons, then builds native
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

## Current physical placement limitation

The initial placement flow saves component anchors to perfboard holes and displays generic 3D placeholders. It does not yet resolve KiCad footprint coordinates, pad geometry or actual cached KiCad 3D models into the scene. Model preparation runs only for placed parts, or optionally for the entire library under Settings > 3D models. Bulk preparation may take 1–2 hours. Relevant errors and warnings are recorded in a single local app.log, available through Help > Application log. The viewport still uses generic markers until actual mesh rendering and footprint transforms are implemented.
