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
