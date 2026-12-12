# EddyCraft

EddyCraft is an open-source 3D CAD application for designing and prototyping electronic circuits on perfboards (perforated prototyping boards). Import a KiCad schematic, arrange components on one or more perfboards, route wires in 3D, and plan solder connections before picking up a soldering iron. An interactive build guide helps translate the virtual layout into a physical circuit.

**KiCad defines the circuit; EddyCraft defines its physical construction.**

> **Alpha disclaimer:** EddyCraft is in alpha and has plenty of bugs, rough edges and unfinished features. I will most likely rebuild it in the future if I find the motivation to revisit it. For now, I've decided to open-source it because I think it's too cool to keep to myself. Treat it as an experimental project, not a production-ready CAD tool.

## Features

- Read-only KiCad project import and synchronization.
- 3D component placement with hole snapping, custom perfboard sizes and multi-board assemblies.
- Manual wiring, solder bridges and automatic routing.
- Electrical connectivity checks and problem reporting.
- Interactive Build Guide with a 1:1 placement PDF preview.
- Versioned `.eddy` project files with integrity checking.

## Current limitations

Full-assembly GLB export and persistent Build Guide progress are not yet available. Printing, native packaging and end-to-end electrical validation remain incomplete, and complex Build Guide views may have performance issues.

The existing [prerelease notes](docs/releases/0.3.0-beta.1.md) document the historical milestone and its verification status. The initial GitHub prerelease contains source archives only. Unsigned Windows NSIS and macOS DMG build jobs are defined in the [release workflow](.github/workflows/release.yml), but native installers have not been fully validated.

## On-demand GitHub Actions Docker verification

`npm run ci:docker` starts the isolated Docker runner and, when the
authenticated GitHub CLI is available, reruns the latest completed `dev`
Docker verification. Pushes to `dev` also queue that workflow automatically.
Use `npm run ci:docker:status` and `npm run ci:docker:stop` to inspect
or stop the runner. See [runner setup](docs/phase9/docker-runner.md).
The Linux Docker job verifies the frontend and Rust, not native installers.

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

## Circuit visibility and display modes

The **eye** control in the 3D Circuit tab independently toggles the Footprint component side, Footprint solder side, Components, Wires, Board and Grid. Virtual footprints are visible on the solder side by default. The **cube** control selects Shaded, Unshaded, Wireframe or See Through. See Through combines translucent surfaces with CAD-style geometric feature outlines. These are per-device view preferences, not changes to project geometry.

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

## New project format and frontend protection

EddyCraft writes only `.eddy` project files. These are versioned MessagePack
binary containers with an `EDDY` signature and SHA-256 integrity checks.
Legacy `.protobo` JSON files are not supported.

The production build compiles TypeScript, minifies the JavaScript bundles,
then obfuscates EddyCraft's first-party bundles using `javascript-obfuscator`.
React/Three.js vendor code is minified but not obfuscated to avoid a viewport
performance penalty. No source maps are included. Binary serialization and
obfuscation increase reverse-engineering effort, but do not encrypt the files
or prevent client-side code extraction.
