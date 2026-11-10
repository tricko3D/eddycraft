# Phase 7, routing failure analysis: Botty Fisher (10 November 2026)

**Status:** Evidence-based diagnosis and implementation strategy. Do not treat the present search output as proof that the layout is impossible, or treat increasing the search time as the fix.

## Test circuit and source

The user describes a modest, single-board circuit containing **an ESP32, two capacitors, four connectors, one resistor, and a DC barrel jack**. A **90-second** native Rust search should be sufficient to produce a substantially better result on a board of this scale.

Evidence is a user-supplied `protocad-p7-rust-route-diagnostics (4).json` captured after previewing a 90-second deep-search run, plus screenshots showing that an earlier blue route blocks a seemingly simple L-shaped airwire. Two manual vs. autorouted project saves informed the preceding contour benchmark in `docs/phase7-topology-first.md`.

The diagnostic is intentionally not committed because it contains a user's circuit data. Numbers below are transcribed directly from the report.

## What the diagnostic actually establishes

| Property | Observed |
|---|---:|
| Existing wires in request | 0 |
| Generated candidate wires | 36 |
| Original required connections | 43 |
| Connected / unresolved | **36 / 7** |
| Candidate physical forks | 3 |
| Bare wires / solder bridges / other wires | 3 / 0 / 33 |
| Wire length, bends, elevation levels | 941.42 mm / 120 / 3 |
| Net names still disconnected | `+3.3V`, `/L_DIAG`, `/R_DIAG`, `/R_EN`, `/R_DIR`, `/R_STEP` |
| Search budget / elapsed | 90 s / 91.271 s |
| Completed routing attempts | **8** |
| Expanded A* nodes reported | **0** |

The diagnostic probes **14 disconnected pairs of groups**, not 14 independent missing airwires or nets:

- **11 `blocked-by-generated-wiring`**, where a simple direct/L connection is valid against the original board and existing wires, but is not valid when the candidate's own 36 generated wires are included.
- **3 `simple-route-missed`**, where a simple direct/L remains feasible even alongside all generated wires.
- **0 `no-simple-route`** and **0 `missing-physical-contact`**.

This is strong evidence for poor **routing order, irrevocable early commitments, and insufficient exploration**. It is **not proof** of a complete solution: the diagnostic tests pairs, not joint satisfaction of all 43 connections. Nor does `blocked-by-generated-wiring` mean impossible in full 3D; this classification only tests simple L paths.

### Specific remaining simple routes

| Net | Endpoint A (column,row) | Endpoint B (column,row) | Valid simple route level (1-based) |
|---|---|---|---:|
| `+3.3V` | (32,4) | (2,3) | 4 |
| `+3.3V` | (32,4) | (7,8) | 4 |
| `/R_EN` | (12,25) | (2,2) | 3 |

The `/R_EN` example proves the selected candidate left a valid simple L unconnected, without requiring the obstructing blue wire to be removed. Investigate the difference between diagnostics' direct-at-level probe and the route planner's edge-generation, candidate ordering and budget exhaustion.

Other one-pair net failures are:

- `/L_DIAG`: (12,21) ↔ (22,2), blocked after candidate wiring.
- `/R_DIAG`: (12,22) ↔ (3,2), blocked after candidate wiring.
- `/R_DIR`: (12,26) ↔ (2,9), blocked after candidate wiring.
- `/R_STEP`: (12,27) ↔ (2,8), blocked after candidate wiring.

The plus-3.3-V net has six original groups and nine probed remaining group pairs (seven blocked, two feasible). These pairs are **alternatives** for connecting the remaining components, not nine independent required new wires.

## Confirmed architectural causes in source code

### A. Early placement by distance, not by scarcity or interference

`src-tauri/src/routing.rs:realize_topology` orders planned edges approximately by **Manhattan distance** plus a tiny seeded jitter and places each successful physical route immediately into the occupied geometry. Later edges can only avoid those immutable choices. A short blue route may destroy the only simple L corridor for another net. The algorithm currently has no global conflict reservation or scheduling based on flexibility.

### B. Geometry search commits a preferred route too early

`connect_method` returns the first technique that succeeds. `quick_route` returns its first accepted flat/dogleg/contour path. `route_edge` compares routes across a few endpoint pairs and technique-order variations, but has no information about **which other connections are blocked by that particular choice**. Consequently, an individually inexpensive route can be catastrophic globally.

### C. Topology refinement is not physical rip-up/reroute

After the realization pass, only up to five failing edges are given the expensive search (Deep Search); the previously generated physical conductors remain obstacles. `refine_topology` moves fork sites or replaces tree edges and rebuilds from scratch, but does **not** try removing the specific obstructing wire, routing the missed edge, and rerouting the removed conductor around it.

### D. Search throughput and missing instrumentation

Only **8 topology attempts in 90 seconds**, for a board with a few components. This is a throughput defect, not evidence that a larger budget is warranted. The report says `expandedNodes: 0`, which means either 3D maze search was not reached/expanded during this run or progress accounting is not correctly communicating the work. Track per-stage call counts and elapsed time before drawing conclusions. Full-board contour probes added recently can become expensive because each proposal runs full geometry and pairwise-wire collision validation.

### E. Tuning weights is not a substitute for completing nets

Current bend and elevation weights influence search choice and can favor short/simple wires that obstruct critical links. Preferences should not suppress a physically feasible candidate that increases the number of connected nets. **Completeness must dominate** preferences, and proposed route impact should be measured before final commitment.

## Implementation strategy and performance acceptance

**A practical 90-second budget is the target, not a workaround.** Aim to improve the 36/43 candidate substantially and close simple misses under the same constraints and settings, while guaranteeing the existing 36 valid links are not traded away by scoring tricks.

1. **Preflight all planned edges before placing any wire.** Probe cheap legal L candidates against the initial occupancy, track how many distinct feasible options each connection has. Prioritize the most constrained endpoints and paths, not simply the shortest distance. Use a cheap ranking pass, not a full 3D A* per edge.
2. **Measure route interference.** Before committing a proposed segment, check whether it invalidates all known cheap route choices for another pending net. Prefer a slightly longer or three-turn contour if it preserves those limited corridors.
3. **Bounded rip-up and reroute.** When an edge fails, identify nearby generated blockers, temporarily remove one or a small local group, route the blocked edge, then attempt a different contour/height for the displaced route. Accept the swap only when the complete partial solution is physically valid and connectivity or overall ranking improves. Never delete or rearrange user-authored wiring.
4. **Enforce global time fairness.** Give every planned edge a short cheap pass; use capped expensive search only on unresolved connections. A single blocked link must not consume the full budget. Make per-candidate exploration more varied than minor seeded jitter and try genuine alternative route orders.
5. **Improve diagnostic attribution.** Include the obstructing candidate wire IDs, segment ranges, collision reason, and whether removing each obstacle restores a simple route. Track completed topologies, L probes, candidate placements, rip-up attempts, collision checks, and expanded maze nodes independently.
6. **Add a reproducible regression benchmark.** On the user's saved board/project configuration, compare connected count, total wire length, bends, levels, physical validity and wall time. Keep uploaded projects private unless permission is granted to commit a minimized fixture.

### Important test cases

- A blue candidate wire blocks a different net's only low-level L: the solver must either route that constrained net first or reroute the blue wire, retaining both valid connections.
- A simple L is still feasible after the 36 generated wires: the solver must not leave that one out merely due to earlier unrelated failed pairs or search caps.
- More bends or longer low-level contours remain discoverable even with a high “fewer bends” preference.
- Deep Search under 90 seconds performs substantially more productive *independent* search on this example, or supplies instrumentation showing a true computational bottleneck.
- No illegal mid-wire contact with the substrate; intermediate changes in elevation must obey the same manual-editor geometry constraints.
- Revised candidate must not create electrical shorts, change placements, or violate existing manually placed wiring.

## Open uncertainties

- Which exact physical candidate wire/segment blocks each of the 11 simple-L probes, the current diagnostics do not identify it.
- Whether a complete 43/43 solution exists under the user's specified 0.54 mm diameter, 0.12 mm clearance, bottom-side-only, 4-level constraints.
- Why the progress report has 0 expanded nodes despite a slow search.
- Whether any native Rust candidate was discarded by the TypeScript/editor final validator after generation.

The next validation must use a new diagnostic and local Rust test results. These findings should guide **algorithmic repair and measurement**, not hardcoded special cases for Botty Fisher.
