# ProtoCAD architecture consolidation

Development base: `dev` (all pre-existing Phase 4 and RFC Gate 0-5 commits).
Implementation branch: `refactor/architecture-consolidation`, PR #18. `main` is untouched.

## Product decisions
- Entry gate: create a new assembly by importing a KiCad `.kicad_pro`, or open an existing `.protocad`. No dismissible empty-editor state. No Link/Unlink KiCad actions.
- New assemblies use the 10 × 15 cm preset with the first board selected and its join edges visible.
- Assembly name and editable board-instance name are distinct from physical board type.
- All manipulation gizmos are in assembly-world X/Y/Z, never board-relative, using a consistent size and appearance for one or many components.
- Selection is all-or-nothing for transforms: any locked or unplaced component prevents moving the entire selection.
- The S menu appears at the pointer and exposes actions for the resolved selection; selected wire or pad primes Wire mode without redundant actions.
- Native debug builds: macOS Option+I, Windows Ctrl+Shift+I open inspector.
- Wire routing must work on all physical boards including joined perpendicular boards, maintaining explicit physical ownership and correct transforms.
- No compatibility obligation for older internal pre-release schemas.

## Migration gates
1. **World coordinates and crash safety:** one footprint-local, board-local, world pipeline; remove synthetic gizmo board; validate placement before rendering. Integrate error recovery for render failures.
2. **Project model and creation:** mandatory startup and KiCad identity, explicit board names and typed selection targets, one board-ownership rule.
3. **Commands, modes, history:** one contextual command registry, one authoritative mode and selection machine, single accept/discard/undo transaction contract.
4. **Multi-board routing:** wire endpoints and segments use explicit board instances and world coordinates; isolate routing geometry from visible wire meshes and from the primary-board fallback.
5. **Input, render and diagnostics:** shared pointer lifecycle and picking arbitration, eliminate React/Three.js from pure domain where possible; physical placement and collision systems share the same world transforms.
6. **Schema cleanup, native and regression verification:** remove superseded fields/fallbacks only after their consumers migrate; test save/reload, Tauri log recovery and native mouse/trackpad input.

Every gate requires focused regression tests. Fast CI verifies TypeScript, Vitest and frontend build. Native Rust tests/Tauri packaging are manual triggers. Do not claim native parity from headless tests; do not merge into `dev` until known native interactions are checked.
