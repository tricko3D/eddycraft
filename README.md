# ProtoCad

ProtoCad is a Windows-first, 3D-first electronics prototyping CAD application. KiCad defines the circuit; ProtoCad defines how it is physically constructed.

## Status

Early development (0.1 workspace prototype). The initial editor includes an interactive perfboard and wire geometry. **KiCad import, electrical connectivity, and manufacturing validation are NOT implemented yet.** Do not use prototype wiring to manufacture a circuit.

## Technology

Tauri 2 / Rust backend, React 19 / TypeScript frontend, Three.js / React Three Fiber 3D renderer. KiCad parsing, source snapshots and change detection belong to Rust. The physical document and interactive wire editing belong to TypeScript.

## Local development on Windows

Install Node.js 22+, Rust stable, Microsoft C++ Build Tools (Desktop development with C++), and WebView2. From the repo:

    npm install
    npm run tauri:dev

For frontend-only interaction development (native Save/Open commands unavailable):

    npm run dev

Checks:

    npm run typecheck
    npm test
    npm run build
    cargo test --manifest-path src-tauri/Cargo.toml

Windows package (once the native build is verified):

    npm run tauri:icon
    npm run tauri:build

## Project governance

Read AGENTS.md, docs/architecture.md, and docs/product.md before changes. Maintain automated tests for geometry and electrical rules. Never claim a build or runtime test passed without running it. See docs/roadmap.md for scope and current acceptance criteria.

This repository is intentionally separate from Perfboard Studio. Any code or assets taken from another project require a license review first.
