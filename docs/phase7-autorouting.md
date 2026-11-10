# Phase 7, conventional physical autorouting

Status: active development on `p7`. This specification records the design decisions made with the project owner on 10 November 2026 and the current implementation.

## Product intent

ProtoCAD is a physical perfboard construction tool, not a PCB copper-trace router.
A successful route must be electrically correct, collision-free, feasible to assemble and editable with the existing manual conductor tools. Wire cost is deliberately a secondary objective.

## Manager layout

- Left sidebar has SolidWorks-style `CircuitManager` (existing component / net / wire browser) and `RoutingManager` tabs.
- Changing managers automatically changes the existing right Properties dock. In RoutingManager, the right dock lists candidate routing results.
- The central 3D viewport always remains the actual inspection workspace. No separate compare view.
- Selecting a candidate shows full-diameter, net-colored, non-pickable wire geometry, including opposite-face wiring that remains visible for inspection. The saved circuit remains unchanged. Only airwires still disconnected **after including the preview** are shown.
- Applying a result commits all generated conductors in a single Undo entry.
- Pressing W or invoking the editing ribbon while a preview is active asks to apply the candidate before continuing. The confirmation is informational, not a failure warning.

## Routing semantics

- Two faces are legitimate: component and solder.
- Multiple controlled elevations per face are legitimate.
- A route may cross a conductor only with physical clearance. Optical overlap never implies an electrical connection.
- Two-face transitions use a common real drilled hole with separately soldered conductors. No arbitrary penetration through perfboard substrate.
- Existing manual wires remain unchanged. Selected-net scope routes unresolved links for that net.
- Every generated wire is serialized using the existing `PhysicalWire` representation. Source net identity remains derived from physical anchors and the imported KiCad netlist, not a separate editable string on the wire.
- The search obtains connectivity via the existing electrical graph, valid through-hole contacts, existing wires and airwires.

## Preferences and hard constraints

The default Easy to Build preset weights fewer board sides, fewer distinct elevations, fewer bends, fewer side changes and accessible wiring above shorter total wire length. Other presets include Flat Wiring, Single Side and Compact, with fully editable weighting.

User preferences influence generation, not only ranking. The engine explores different face ordering, initial heights, Manhattan directions and net ordering to find genuinely different solutions. Hard constraints include allowed board sides, maximum elevations / height, wire diameter and clearance.

## Implementation architecture

- `src/routing/autorouter.ts`: bounded multi-objective A* over world-space X/Z board-hole coordinates and discrete Y elevations.
- `src/routing/autorouter.worker.ts`: runs search away from the rendering thread and can be terminated via Cancel.
- `src/routing/RoutingPanels.tsx`: manager controls and candidate cards.
- `src/viewport/AutoRoutePreview.tsx`: read-only 3D preview meshes.
- Existing `validateWireProposal` and `analyzeElectrical` reject physically invalid candidates and electrical shorts.
- `useEditor.applyRoutingCandidate` validates again against the current document and commits in one Undo snapshot.
- Candidate results are kept in memory and keyed by board geometry, placements and KiCad contacts. Ordinary wire edits do not destroy that key. Every proposal is revalidated before preview/application, so cached-but-conflicting routes are never applied silently.
- User presets persist locally; generated alternatives are transient, not serialized into the `.protocad` project.

## Limitations / remaining validation

- A* uses the existing TypeScript physical geometry engine in a worker. Moving the search engine to Rust is an optimization option, not currently implemented.
- The physical component-obstacle check is only as detailed as the loaded component model geometry. Missing 3D models reduce certainty; routing should be reviewed after models finish loading.
- The solver is intentionally bounded, and may return incomplete solutions for congested or large circuits. The UI reports unresolved nets.
- Existing conductors are preserved as obstacles rather than automatically ripped up and rerouted. Wire-specific locks and negotiated-congestion rerouting are future refinements.
- The route cache is in-memory and remains reusable only while the physical geometry signature matches and a new validation passes.
- Multi-board and side-transition geometry requires Windows/macOS manual inspection on actual assemblies, even after unit checks pass.
- Build, TypeScript, automated and native UI verification must be run on the `p7` head before the PR is accepted. No passing test status is assumed by this document.

## Search responsiveness and incomplete solutions

- Progress comes from the worker, not a simulated timer. RoutingManager and the results dock show completed search passes, current physical link and net, expanded search nodes, valid alternatives and elapsed time.
- The search streams valid candidates immediately, allowing direct viewport inspection while subsequent alternatives are still explored.
- Fast one-/two-bend routes are tried before expensive A*; each search has a bounded time and node budget. A timeout is reported as such.
- Every candidate's connected/unresolved link counts are calculated using the actual electrical graph after its wires are provisionally added.
- **Partial candidates are never represented as complete.** Result cards identify the unresolved links and net names. The Apply button explicitly says **Apply partial routing** if any physical links remain; those airwires stay visible after acceptance.
- Applying a partial candidate does not invent connections or delete unresolved airwires. The user may route the remaining links in another pass.
- The routing preview never hides unresolved connectivity behind cosmetic success markers.

## Routing completeness and negotiated search (iteration, November 10)

The first A* prototype froze a greedy minimum-spanning-tree list of pin pairs, routed each once, and retained the first physical paths found. In the user's actual 45-link prototype that produced only 20–32 connections per candidate, many near-identical alternatives, and excessive bends despite clear remaining board area. Repeated expensive A* alone is not a solution.

The current TypeScript experimental solver follows the approach used by established negotiated routers, such as [Freerouting's routing passes](https://freerouting.org/freerouting/autorouter-algorithm): connect the accessible network first, recompute live electrical connectivity, and retry blocked links by changing order or selectively removing generated routes.

- **Dynamic connectivity:** After each wire the electrical graph is recomputed. Subsequent links can use any accessible placed pin or already-joined wire endpoint belonging to either disconnected group on that same net. This avoids rerouting redundant original airwires and enables physical daisy chains.
- **Fast before complex:** Every allowed height is tested with simple Manhattan L routes first; costly A* is deferred until no simple links remain. A safe bounding-box broad phase narrows component/wire collision checks during A*.
- **Repair passes:** An incomplete candidate does not end the search. Another pass prioritizes previously unresolved nets, starting from an empty set of generated wires, thereby rebuilding the auto wiring under a different global order. Periodically a repair pass removes one or two generated conductors near an unresolved link and attempts to reconnect the affected groups. Existing **manual** wires are never removed.
- **Prefer two elevations:** Initial searches use at most two elevations per face. Every third pass can explore additional heights up to the user's hard limit.
- **Completion outranks cosmetics:** Every candidate is scored from its actual post-routing electrical graph. Zero missing connections ranks above any partially routed alternative, regardless of length or bends. The search budget is limited, and partial results remain clearly marked.
- **No disguised collisions:** The same conductor, board and component validators are used as for manually placed wires and for Apply.

This is a first negotiated-routing iteration, not a claim that the user's target assembly is fully routable with only two levels. The exact remaining blocking conditions can be investigated with **Copy diagnostic report** from the selected result. The diagnostic JSON compares simple-L feasibility with the original wiring versus with generated wiring, using current physical validation rules. That report can be inspected without accepting the route.

**Porting boundary:** Keep the experimental algorithm in TypeScript until its completion rate, stability and buildability are validated on real circuits; then migrate the geometric engine to Rust while retaining the validated behavior.

## Native Rust Deep Search (November 10, 2026)

The project owner explicitly requested a **Rust** router for Phase 7. The
production editor no longer calls the TypeScript routing generator.

- `src-tauri/src/routing.rs` owns native A* pathfinding, segment/board/component
  clearance checks, candidate pool ranking, parallel search threads, best-plan
  recombination and cancellation.
- `run_autorouter` and `cancel_autorouter` are registered Tauri commands.
  The search runs on a blocking thread pool and emits
  `routing:native-progress` and `routing:native-candidate` events.
- `src/routing/native-autorouter.ts` only packages physical boards, existing
  conductors and disconnected KiCad net groups for the Rust solver. It also
  performs a **second, independent validation** using ProtoCAD's existing
  TypeScript physical and electrical rules before displaying or applying
  native proposals.
- A configurable **Deep Search** mode explores many independent candidate
  layouts in parallel. It can evaluate very large numbers of attempts over
  a user-selected time budget, but retains **only the ten highest-ranked
  solutions**. No claim is made that a million candidates will always finish
  or that a mathematically exhaustive search of the continuous 3D space is
  possible.
- The search continues for the selected budget, even when some solutions are
  already found, to improve their quality. Rust can recombine physically
  compatible routes from high-ranking solutions.
- Routing quality ranks **complete electrical connectivity first**. Number of
  sides, elevation levels, bends and physical length are secondary.
- An incomplete candidate must remain explicitly labeled partial.
- The legacy TypeScript router is retained as reference code for tests and
  diagnostics, but the regular Generate button does **not** invoke it.
- A native build and regression test pass must be performed before merging:
  `cargo test --manifest-path src-tauri/Cargo.toml`,
  `npm run typecheck`, `npm test`, and `npm run build`.

## Level-first routing correction

The original native implementation searched for the first valid L-shaped route
at **any** elevation before considering horizontal detours. An unnecessary
second-level crossing could therefore win even when a simple same-level bend
would have cleared an existing solder-side wire.

The Rust solver now tries, in order:

1. The direct L at the lowest permitted elevation.
2. Short same-level Z/dogleg detours, including offsets around other conductors.
3. A planar A* path at the lowest elevation, provided the detour length stays
   within a reasonable multiple of the direct connection.
4. Higher-elevation direct routes, followed by full multi-elevation A* when
   lower-level paths are blocked or excessively long.

Random seeds no longer reverse height priority. Higher elevations have a larger
per-move A* penalty and an additional scoring penalty even when a higher
elevation is the *only* distinct level in the candidate. A local detour is
therefore preferred to an unnecessary elevated crossing, without banning
higher routes when a flat construction is genuinely impractical.

Rust regression tests include a blocked direct solder-side route with an
available higher straight crossing and a short lower-level dogleg; the
production path selection and the candidate score must prefer the lower route.
