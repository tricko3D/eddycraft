# ProtoCAD Phase 7, Rust-only physical autorouting

Status: active development on `p7`, draft PR #24. This is the current implementation contract. Previous TypeScript routing experiments have been deleted, not retained as a fallback.

## Core architecture

**Rust exclusively owns route exploration, geometry search, candidate selection, scoring, collision probing for route diagnostics, and parallel optimization.**

- `src-tauri/src/routing.rs` implements all automatic pathfinding, direct routes, planar detours, 3D A*, board and component clearance, candidate recombination, native scoring and top-10 selection.
- `run_autorouter`, `cancel_autorouter`, and `diagnose_autorouter` are Tauri commands. Search runs outside the UI thread; progress and candidate events arrive through Tauri.
- `src/routing/native-autorouter.ts` **only marshals** placed KiCad electrical contacts, board geometry, existing wires and constraints into the Rust request. It checks incoming results with the editor's existing wire and electrical safety validators. It does **not** calculate routes, score alternatives or enumerate paths.
- `src/routing/routing-model.ts` defines the UI-facing preferences and result types, geometry cache identity and final editor safety gate.
- `src/routing/RoutingPanels.tsx` handles UI controls and candidate selection; `src/viewport/AutoRoutePreview.tsx` shows the colored, read-only 3D preview.
- The legacy `autorouter.ts`, `autorouter.worker.ts`, `autorouter.test.ts` and `route-diagnostics.ts` TypeScript routing code were removed. No TypeScript fallback is provided.

The existing editor continues to use TypeScript for manual wire editing, displaying electrical connectivity, live preview, undo/redo, persistence and **validating** wires returned from Rust. These are not alternative autorouting implementations.

## Physical routing constraints

- The solver explores insulated wire routes on the component side, solder side, and user-configured elevation levels. It never treats a visual crossing as an electrical connection.
- Existing manually placed conductors are protected from automated changes.
- Route generation respects diameter, physical clearance, height and allowed sides. Valid components are represented as physical collision geometry.
- A route candidate uses ProtoCAD's ordinary `PhysicalWire` endpoints and points, so it can be edited with W, pliers, scissors and pencil after Apply.
- The current native implementation routes each wire on one face; full multi-wire side transitions should not be assumed proven until tested on real multi-terminal circuits.

## Search objectives

- Electrical completeness takes priority over aesthetic scores. **Partial** candidates remain explicitly labelled partial, and their unresolved airwires stay visible in the 3D preview.
- Normal and Deep Search modes run Rust route attempts in parallel, using the configured time budget. Deep Search allows substantially more A* states per candidate and reuses compatible paths between strong candidates.
- The search can explore very large numbers of candidates but only stores the best 10. No promise of mathematical exhaustiveness or guaranteed complete routing is made.
- Ease of assembly, elevations, bends, board side usage, wire congestion and total wire length are weighted preferences.
- The Rust router tries a level-zero direct route, then short planar Z bends and planar A*, before trying higher elevations. Elevated-only routes carry an additional score penalty.

## UI and diagnostics

- Left sidebar switches between `CircuitManager` and `RoutingManager`. Switching also changes the right Properties dock to the matching results and settings.
- Selecting a result previews full-width net-colored conductors without saving anything.
- Manual editing during preview asks to apply the candidate first; Apply is one Undo operation.
- Cached alternatives are bound to physical placement geometry and revalidated before preview and application.
- **Copy diagnostic report** calls Rust `diagnose_autorouter` and exports JSON. Rust compares an unresolved connection's simple-route viability with original conductors and then with candidate wires. The report cannot modify the circuit.

## Validation

The Phase 7 implementation is not considered complete until a current-branch run of `npm run typecheck`, `npm test`, `npm run build`, and `cargo test --manifest-path src-tauri/Cargo.toml` passes, followed by real Windows/macOS routing tests. Tests must include both-sided routing, two-level solder-only routes, partial completion, multi-pin nets, clearance, board rotations, cancellation, and diagnostic export. A successful compilation is not evidence of complete routing on the user's 45-link assembly.
