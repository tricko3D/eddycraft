# Phase 7 V2 handoff: one negotiated-congestion autorouter + manual joinery

**Status:** Approved direction for the next implementing agent. **Design/implementation brief, not a completed implementation.** The user requested that this be recorded on GitHub so another assistant can take the lead. Do not claim V2 is working until built, measured and verified locally.

**Repository:** \`tricko3D/protocad\`. The active short development branch is \`p7f\`, draft PR **#26** targeting \`p7\`. Keep branch names short if another branch is necessary. Work in Rust for *all* search, scoring, congestion negotiation and physical route generation. TypeScript remains UI, serialization and independent acceptance validation.

## The user’s decision

Replace the current Phase 7 autorouting search **from scratch**, rather than continuing to patch its greedy, topology-first, first-feasible-path implementation.

Implement **one user-facing routing algorithm/style only**:

**Global net planning + negotiated congestion (PathFinder-style) + bounded rip-up and reroute + physical legalization.**

The key human insight from the provided manually routed Botty Fisher board is **multi-net corridor packing**. Several signal wires can coexist in parallel at the lowest legal board-clearance height when their corridors are coordinated globally; an earlier individually cheap blue wire must not permanently block a later simple L connection.

**Priority: complete electrical connectivity and legal physical routes, while minimizing elevation.** The user believes most of this board should fit on one physical elevation level. Start by searching for a fully connected solution using just the **lowest legal wire height** (level 0). Only introduce higher elevation once the low-level **bounded negotiated search** has made substantial attempts without achieving completion. This is **not mathematical exhaustive proof**: proving all planar arrangements impossible may be computationally intractable within the desired budget. Continue revisiting lower-level solutions after higher levels are enabled; never infer impossibility merely from timeout. If a full one-level solution exists and is discovered, it must rank ahead of equally complete multi-level options.

Distinguish **elevation level** from **board side**. “One level” means level 0 on an allowed side, not one net layer in KiCad, and does not imply silently switching to the component side when the user selects “solder side only”.

The next assistant should **implement** rather than re-open these already agreed architectural decisions, except for genuine constraints uncovered in code or verification. No AI/ML model is needed. Learned heuristics may be explored in a future phase only, separate from this rewrite.

## Non-negotiable behavior and invariants

- **All generated nets must be considered together before final physical placement.** Globally assign corridor demand, flexible forks/junctions and competing paths; not “shortest wire first, never reconsider”.
- **No generated wire is sacred.** Use temporary overlap/soft occupancy during global planning, iterative congestion penalties and removal/replacement of obstructing **generated** wires. **Never rip up user-authored / existing wires** without explicit user action.
- **No phantom contacts.** Lowering a wire toward the board at an intermediate vertex does *not* imply a valid solder connection; non-terminal board contacts must obey the manual editor's rules. Do not produce illegal intermediate substrate contact or misleading visual “thin solder bridge” artifacts.
- **Manufacturing methods supported by the same physical/electrical rules:** insulated wire, exposed/bare-wire segments, orthogonally adjacent solder bridges and shared cardinal solder joints. These are **construction primitives within the ONE solver**, not separate routing modes or ranked route algorithms. A “fork” is an electrical tree junction, not synonymous with a solder bridge.
- **Physical hard constraints** apply to every route after legalization: proper terminal pads, board bounds, side allowance, diameter and clearance, obstacle avoidance, no cross-net shorts, valid solder-pad capacity/approach directions, no unauthorized crossing/contact, and connectivity matching the netlist. Reuse existing editor validation as final independent safety boundary; extend Rust and TS checks together if model changes require it.
- **Completeness is the dominant objective.** Compare fully legal partial solutions first by number of required terminal-group connections completed / unresolved groups, then minimal elevation usage (maximum level, elevated distance, number of raised segments), then assembly quality (length, turns, solder complexity, accessibility, sides). Prefer fewer levels when **comparing equally complete** candidates. Search heuristics must not make longer multi-bend low-level contours undiscoverable.
- **90 seconds is a meaningful quality/performance target** on this modest real circuit, not an invitation to make the budget huge. Avoid expensive per-edge probes causing most of the budget to disappear in a few iterations. No guarantee of 43/43 if geometric constraints genuinely forbid it.

## Proposed algorithm architecture (Rust)

### 0. One canonical, immutable input + physical model

Consume the current \`NativeRoutingRequest\` generated by \`src/routing/native-autorouter.ts\`. Preserve board pose, pads, existing wires, component obstacles, named nets, allowed faces and physical constraints. Build a reusable occupancy/collision representation; use a common Rust geometry/kernel for checks and route projection. Think ahead to optimized spatial indexing for many segment collision checks. Do not port any search into JS/TS.

Build a **coarse global corridor graph** with capacity/cost over board regions (or grid cells / pad lanes), with a compatible, more detailed geometry graph for physical wire paths. Account for the actual clearance and available wire sides and heights; never allow negotiated provisional overlap to escape into accepted output.

### 1. Global net topology and corridor assignment

Identify all disconnected terminal groups per net. Build candidate low-cost multi-terminal trees (fork nodes as needed) but let path geometry and negotiated congestion feed back into them. Represent tracks as *provisional* graph paths so several nets can initially compete over the same corridor.

Preflight simple direct/L, parallel-corridor and bounded contour alternatives for all demanded connections against **fixed** geometry. Record per-net scarcity: limited available corridors or terminal approaches should receive early attention. Avoid prematurely burning a scarce corridor for a flexible route.

### 2. Negotiated-congestion optimization

Run iterative global route and reroute passes:
- Initially route **all pending nets**, even if provisional paths overlap other generated paths; fixed obstacles and user-owned wiring are never soft.
- Build congestion occupancy maps, identify overused edges/nodes and approach bottlenecks. Increase **history cost** for repeatedly overused locations and a present-iteration penalty for current occupancy.
- Reroute the conflicting nets in a globally informed order; allow a longer **low-level** perimeter/parallel detour to beat a short crossing that obstructs several nets.
- Try meaningful diversified orderings and corridor bundles, rather than tiny seed jitters. Evaluate total unresolved connectivity and conflicts every pass. Keep the best valid partial candidates as well as exploratory states.
- Apply **bounded physical rip-up and reroute** to a failed legal path: remove one or several *generated* blockers from the candidate, reroute the scarce path, then re-place the displaced routes by detour or another corridor. Accept only when the entire new candidate is physically valid and better under the objective.

Use explicit conflict/reservation and route-ownership tracking so the problem demonstrated by the blocking blue wire can be diagnosed and repaired, not merely detected.

### 3. Single-level-first, then progressive elevation

**Phase A, level 0 only:** Negotiate across the globally available low-level lanes, reroute, explore perimeters and 2/3+ turn contours, and reassign fork sites as needed. Allocate a **bounded configurable portion of the time budget or stagnation threshold** to this stage. Do not apply hard local maximum detour lengths that arbitrarily reject a useful low-level route.

**Phase B, level 0 + 1:** When phase A has stagnated after meaningful iterations or its reserved budget, introduce one higher legal level, with costly transitions and a preference to return to board height for *sustained* clear stretches. Keep low-level rerouting possible.

**Phase C, levels up to allowed maximum:** Open additional heights progressively only as needed; continue optimizing away elevations where possible. Final ranking uses lexicographic completeness and then minimal elevation, not a scalar preference that could rank an incomplete level-zero plan over a complete level-one plan.

**Important nuance:** “Exhaust single-level first” is *search-budget exhaustion* / plateau, **not a proof of planar infeasibility**. Define the plateau criterion and record it in diagnostics. Do not let a short pass declare level 0 impossible, but do not spend indefinite time there when the user has requested a 90 s overall search.

### 4. Physical legalization and post-optimization

Turn provisional corridor paths into **exact 3D wire geometry** with supportable bends, solder-pad joins, potential bare sections and solder bridges, and real endpoint anchors. Resolve all soft overlaps before output. Strip away unused fork stubs and redundant vertices. Keep longer, board-hugging parallel runs when they reduce conflicts and construction difficulty. Evaluate whether a fully routed physical plan can be shortened and its elevation reduced without breaking legality.

**Never** display or apply a plan with unresolved provisional overlaps as valid. Valid partial solutions may still be offered explicitly as partial, with remaining airwires visible.

### 5. Performance, parallelism and diagnostics

One shared deadline/cancellation token, per-stage caps and fairness across nets; parallel independent global attempts are fine in Rust. Keep top candidate solutions with meaningful diversity and early user-visible partial progress. Diagnose whether the bottleneck is geometry checks, congestion graph construction, A*, candidate scoring, or too few independent attempts.

Expose real counters: negotiated iterations, candidates inspected, completed/remaining links, temporary conflicts, rip-ups attempted/succeeded, number of actual A* nodes, time in each stage, level at which links were legalized, blocking wire IDs and segments for rejected simple routes. Fix prior report's **expandedNodes = 0** ambiguity instead of using a misleading progress label.

## Sidebar: intentionally much simpler

Remove the old routing “styles” (Easy / Flat / Single / Compact), six opaque weighted sliders, complicated **deep search** mode and technique-priority drag ordering from the user-facing router. There is **one routing strategy**.

Expose a **small, comprehensible** set of tuning values:
- **Search budget** (time, with 90 s baseline).
- **Congestion avoidance** (how strongly repeated shared corridor conflicts push paths apart).
- **Detour tolerance** (willingness to take longer board-hugging paths to preserve other nets).
- **Flat-search effort** (how much of the bounded budget is spent negotiating level zero before expanding to level one). Crucially this is **not** “prove impossible first”.

Retain essential **hard physical constraints** in a separate, less prominent section: allowed board side(s), maximum elevations / maximum height, conductor diameter and additional clearance. Default to seeking level 0 first, always. Provide sensible defaults, neutral styling with meaningful slider fill and numbers. Do not restore the old advanced complexity under new names. Scope all nets / selected net if already working. Preserve result preview and a clear “partial vs fully routed” distinction.

Defaults are **engineering starting values**, not yet tuned data. Do not hardwire 90 seconds or other numerical choices into the algorithm as proof; measure.

## Manual tools included in the same work

These have **not** been implemented yet. They are in scope alongside the autorouter. Use consistent monochrome icons that inherit existing hover/active styling:

1. **Bend Tool:** Rename the existing “Pencil” vertex tool. Icon: one continuous squared bent wire, asymmetric U/L-like profile, with **one shorter terminal leg**. Preserve hover snap/cube, selecting and adding vertices, pliers/scissors interaction, immediate preview, accept/discard, undo/redo and ESC handling.
2. **Strip Tool:** Icon shows an insulated wire with its jacket split and **peeled outward above and below**, revealing conductor. Support full segments and bounded subsegments, persistence of insulated/exposed intervals, toggling/restoring insulation, copper-like visual treatment, explicit electrical contact semantics and shorts/collision validation. Note: visually exposing copper does not automatically authorize contact through arbitrary points on another net.
3. **Bridge Tool:** Keep **git-merge** icon previously agreed. Manually paint/create solder bridges between **orthogonally adjacent 2.54 mm pads**, including chains, corners, T and center-plus-N/E/S/W five-pad crosses. No diagonal bridges, no cross-net shorts. Preview, delete, undo/redo, persistence and electrical graph integration.
4. **Four-cardinal shared solder joint:** **Not** an additional toolbar tool. Update placement/approach and collision/electrical validation so a pad can host **up to four distinct wire ends**, one from each N/E/S/W direction, when physically legal. Avoid permitting any unrelated crossing merely because wires share a nearby pad.

The autorouter and manual operations should share the physical fabrication rules and resulting project model. If a representation is missing (e.g. partially stripped subsegments), extend the wire schema and renderer with tests before claiming the tool works. Keep users' existing project files intact unless they explicitly accept edits.

## Acceptance criteria, real evidence

**Primary benchmark:** user's Botty Fisher perfboard, described as **ESP32, 2 capacitors, 4 connectors, 1 resistor, DC barrel jack**. Saved diagnostic from a 90 s Rust deep run on a single bottom-side board:
- 43 requested connections, **36 connected, 7 unresolved**.
- 36 generated wires, 3 physical fork sites, 3 bare wires, **zero solder bridges**, 33 other wires.
- **11** simple L probes become blocked by generated wiring (not 11 separate airwires); **3** simple routes remain feasible with the generated wires but were missed. **8** completed topology attempts, progress reports zero expanded nodes.
- Remaining net IDs: \`+3.3V\`, \`/L_DIAG\`, \`/R_DIAG\`, \`/R_EN\`, \`/R_DIR\`, \`/R_STEP\`.
- Manual comparison gives three parallel low-level routes **\`/R_STEP\` (12,27) to (2,8), \`/R_DIR\` (12,26) to (2,9), \`/R_EN\` (12,25) to (2,2)** and a long, relatively efficient perimeter route. The manual save is **unfinished** and other versions had connector relocation, so don't claim full solvability is already proven.

**At minimum**, a good V2 regression must show a real 90-second performance improvement over the 36/43 baseline, close known simple misses without sacrificing earlier valid links, and reproduce the **three parallel, nonconflicting low-level corridors** on an equivalent fixture while honoring all constraints. A fully connected **43/43 is the aspiration**, not a guarantee without proof of feasibility.

Add synthetic tests for:
- Two intersecting nets where the easy/short first route blocks the only L for the second: reroute the first; place both physically valid.
- Three simultaneous parallel corridor nets at **level zero** with a modest perimeter detour.
- Flat search stage plateau then progressive one-level-at-a-time height enablement under a bounded deadline, without losing cheaper flat candidate.
- Physical crossing constraints, cardinal shared joints, solder crosses and bare-strip shorts.
- Long no-wave board-hugging runs, no illegal intermediate board contact.
- Save/Load and Undo/Redo of each manual tool; short circuit detection; unchanged existing manual wires.
- Cancellation, diagnostics export, toolchain tests and real Mac/Windows interaction.

Run \`npm run verify:local\` (or equivalent \`npm run typecheck && npm test && npm run build && cargo test --manifest-path src-tauri/Cargo.toml\`) on a local checkout, plus real UI validation. This connector session does not compile or run the private repository.

## Existing code and cleanup targets

- \`src-tauri/src/routing.rs\`: **replace** current greedy topology planning + realize + limited contour + refine loop with the new negotiated-congestion architecture. Preserve/refactor reusable **correct physical validation primitives**, not obsolete decision rules. Maintain Tauri command contract or evolve it consciously with UI/tests.
- \`src/routing/native-autorouter.ts\`: request conversion and native API, no JS path search.
- \`src/routing/routing-model.ts\`: simplify \`RouteSettings\`, default values, candidate presentation and validation, bump solver cache key to invalidate legacy solutions.
- \`src/routing/RoutingPanels.tsx\`, \`src/styles.css\`: one style and few new meaningful controls, progress/diagnostics.
- \`src/app/App.tsx\`: integrate manual edit modes/tool icons/Save flow, routing settings and candidate preview.
- \`src/wiring/model/wire.ts\`, \`src/wiring/engine/collisions.ts\`, \`src/wiring/engine/electrical.ts\`, \`src/domain/electrical.ts\`, \`src/viewport/Wires.tsx\`: manual exposed intervals, solder bridge and shared joint support, shared validation, rendering.
- \`docs/phase7-routing-failure-analysis.md\`: full diagnostic and original hole coordinates.
- \`docs/phase7-topology-first.md\`: **historical** explanation of the V1 approach, not the target V2 algorithm.
- \`docs/phase7-physical-joinery.md\`: existing physical construct implementation details and limits.

Avoid a separate legacy UI mode, duplicate routing engines, dead compatibility scaffolding, or arbitrary heuristics specific to the example PCB. Work in well-contained Rust modules if \`routing.rs\` is becoming too large. Carefully preserve serialization/project compatibility where user project data exists, even if the autorouter's older internal state can be discarded.

## Suggested delivery sequence for the next agent

1. Read this handoff and the two analysis docs; inspect current \`p7f\` and any fresh verification failures. Establish a reliable test/benchmark and validate that current TS/Rust changes compile. Do **not** quietly merge unverified work.
2. Design and implement the **new global congestion-aware routing core** and its collision/electrical legalization, then bounded iterative rip-up and reroute, keeping a runnable vertical slice.
3. Implement **level-zero-first search with progressive elevation**, benchmark and instrument against the 90 s sample. Eliminate expensive search starvation, add reproducible synthetic regressions.
4. Simplify sidebar, migrate settings and cache version, preserve Save diagnostic report action.
5. Add Bend rename, Strip, Bridge, four-cardinal shared-joint semantics, tests and viewport visuals.
6. Run the entire local verification suite and manually test physical construction. Report real numbers and limitations. Leave draft PR until verification is actually green.

**Important explicit scope:** The user last asked to **write this handoff in GitHub for another assistant to implement**. This handoff commit alone must **not** rewrite Rust routing or claim manual tools were added.
