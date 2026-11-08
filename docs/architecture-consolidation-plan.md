# ProtoCAD architecture consolidation

> **Historical implementation plan, completed 8 November 2026.** PR #18 was merged into `dev` at `c74a636da149cb53b86a9a4fd598457794509a45`, and the resulting feature baseline was accepted by the project owner. The dated "still pending before merge" checkpoints below describe the **former draft state**, not a current backlog. Consult [roadmap.md](roadmap.md) for active Phases 5–9. Future work does not reopen the accepted Phase 4 refactor.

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

## Implementation checkpoint, 7 November 2026

**Integrated in PR #18, NOT yet merged into dev or main**

- Global/world-aligned component gizmos, group-selection precedence, staging validation and board ownership.
- Mandatory KiCad-project/new-or-existing startup; removed redundant Link/Unlink importer actions.
- Contextual S actions at the pointer, explicit assembly/board naming and developer inspector shortcuts.
- Every physical board now exposes selectable holes. New wires carry a board-specific starting anchor, world-space points, and board-specific soldered through-hole joints. Legacy missing IDs still resolve to the primary board.
- Wire route validation works against individual rotated/translated substrates. Solder geometry and endpoint gizmos are evaluated in assembly-world millimetres.
- An explicit board-ownership invariant blocks rotations, replacements, joins, and reflows that would silently shift or redrill a board carrying soldered wiring. This restriction is intentional until moving wires with boards is a proper transaction.
- Shared mode-exit cleanup, gesture-safe undo/redo and wire completion, explicit accept-first handling when confirmed unplace exits Move, and standalone group-flip without a phantom Move mode.
- An isolated React/R3F viewport render-error boundary logs errors, releases transient gesture locks, preserves the document/history and exposes a viewport-only retry. This does **not** capture process crashes or every GPU-context failure.
- Pure and store-level regression tests cover the above changes. The latest green frontend CI verifies typechecking, Vitest and the Vite renderer build, **not** native Tauri behavior.

### Still pending before merge

1. Consolidate all remaining ribbon/context/palette commands and editor selection flags behind one authoritative command/state machine. `App.tsx` and `store.ts` still contain transitional duplicate policies.
2. Complete the one-transaction history policy across all gestures and modals, including cases where legacy direct store calls bypass command preparation.
3. Validate manual routing across joined boards with real native mouse/trackpad interaction and visual clearance checks. Automated tests cover coordinates and board-owned data but not native pointer ergonomics or physical assembly collisions.
4. Audit all remaining pre-release fallback fields/paths and remove them after every consumer is migrated; do not pretend this schema cleanup is complete.
5. Validate native macOS/Windows Tauri build and interaction, persistent saves/reloads, log-file retrieval, and recovery from real renderer/GPU faults. Keep PR #18 open until native acceptance is documented.

**Current safety invariant:** When a physical board with soldered wire terminals needs a new frame, reject that transform rather than leaving saved world-space wiring behind. Moving that board and its wire geometry together must be a dedicated, tested operation.

## Further engineering checkpoint

Additional architecture changes after the initial checkpoint:

- A pure target-selection projection now drives mutually exclusive component, wire, hole, board and assembly selections. Store selection methods and S shortcuts share the same resolution logic.
- Menus, toolbars and command palette now derive command eligibility from one shallow-stabilized editor context. Mixed locked/unlocked or placed/unplaced groups cannot falsely advertise Move as available.
- Target selection, structural commands, rename/lock and legacy placement mutations share `editor/machine.ts` transition decisions. Standalone Move/Rotate gestures cannot start without a Move session, so they cannot leave `tool='move'` with no session.
- Committed wire drags validate immutable starting anchors, net/diameter identity, finite coordinates and actual substrate clearance; through-hole ownership is recalculated at commit.
- Camera ray projection tests every board's own visible plane and thickness, including bottom-side picking and rotated boards. Off-board staging falls back to the selected physical board.
- Project loading validation now rejects duplicate wire IDs and broken or cyclic board-join graphs.
- The Mac build script uses a dedicated Tauri `.app`/`.dmg` bundle config. Optional `run-native` CI now covers macOS as well as Windows; ordinary PR frontend CI remains fast.

The consolidated hands-on acceptance matrix is in [native-bulk-acceptance.md](native-bulk-acceptance.md). Native testing is intentionally deferred to one bulk review. The PR remains draft until that verification and final compatibility cleanup are completed.
