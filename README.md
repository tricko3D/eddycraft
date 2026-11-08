# ProtoCAD

ProtoCAD is a Windows-first, native, 3D-first electronics prototyping CAD application. **KiCad defines the circuit; ProtoCAD defines its physical construction.**

## Status (8 November 2026)

**Phases 1–4 and the architecture consolidation are merged into `dev` and accepted by the project owner.** The original 0.1 prototype and draft Phase 4 descriptions are historical, not the current development status.

The implemented workspace includes read-only KiCad project/schematic import, footprint and cached 3D model support, physical component placement and Place All, multi-board assemblies and joined-board wiring, constrained manual 3D wire routing, solder/leads visualization, physical collision diagnostics, project save/open/undo/redo, and a light-first CAD interface.

**Next development:**
- **Phase 5:** physical electrical connectivity, advanced wire editing, net colors, airwires and electrical DRC.
- **Phase 6:** KiCad source-change watching/review and recovery restoration.
- **Phase 7:** complete GLB/optional OBJ assembly export and release distribution.
- **Phase 8:** conventional, non-AI automatic routing.
- **Phase 9:** free accounts, transparent routing-event collection and private dataset preparation.
- **After Phase 9:** separate open-source AI routing research; the training dataset remains private.

See the [current roadmap](docs/roadmap.md) for implementation order, existing foundations and completion criteria, and the [product contract](docs/product.md) for boundaries and ownership.

**Electrical safety:** Physical collision checks and imported KiCad net metadata are **not** electrical connectivity validation or manufacturing DRC. Until Phase 5 is implemented and verified, do not rely on ProtoCAD alone to establish that a physical wiring assembly is electrically correct.

## Windows setup

A successful `npm install` is not sufficient to launch Tauri. You also need Rust/Cargo and the Microsoft C++ native toolchain. See [Windows development setup](docs/windows-setup.md) for Microsoft C++ Build Tools, Windows SDK, Rust MSVC and WebView2.

```powershell
npm install
npm run doctor
npm run tauri:dev
```

A prerequisite check runs before Tauri development and packaging. The frontend-only `npm run dev` preview cannot perform native file operations.

## Mouse and trackpad navigation

The desktop backend automatically inventories OS input devices (Apple HID on macOS, Plug-and-Play on Windows).

- **Mouse:** middle-click drag orbits and right-click drag pans.
- **Trackpad:** primary-click drag orbits and secondary-click drag pans.

Settings provides Automatic, Mouse and Trackpad navigation modes, persisted across restarts. Auto prefers Mouse when both device types are detected. Because a synthesized WebView pointer event cannot always be attributed to its source device, the override remains useful for mixed setups.

## Assembly visibility and display modes

The **eye** control in the 3D Assembly tab independently toggles the Footprint component side, Footprint solder side, Components, Wires, Board and Grid. Virtual footprints are visible on the solder side by default. The **cube** control selects Shaded, Unshaded, Wireframe or See Through. See Through combines translucent surfaces with CAD-style geometric feature outlines. These are per-device view preferences, not changes to project geometry.

## macOS setup and packaging

On a Mac with Node 22+, Rust and Xcode Command Line Tools:

```bash
npm install
npm run tauri:icon
npm run tauri:dev:checked
```

Run `npm run tauri:icon` in a fresh checkout before starting the native app to generate the required icon resource. `npm run build:mac` packages `.app` and `.dmg` artifacts. See [macOS setup](docs/macos-setup.md) for prerequisites and signing limitations. Distributable-release validation remains part of Phase 7.

## Development verification

```powershell
npm run typecheck
npm test
npm run test:doctor
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build
```

## Architecture and documentation

Tauri 2 and Rust handle native filesystem and KiCad operations; React, TypeScript and React Three Fiber/Three.js handle the application UI and the 3D viewport. The versioned physical document is authoritative; cached GLBs and displayed meshes are derived. Problems and native/import errors are logged to the app-data `app.log` accessible from Help > Application log.

Before modifying the product, read [AGENTS.md](AGENTS.md), [architecture](docs/architecture.md), [product contract](docs/product.md) and [roadmap](docs/roadmap.md). Historical implementation plans are not future-feature checklists.

This project is distinct from Perfboard Studio. Reuse of external code or assets requires license review.
