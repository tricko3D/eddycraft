# Phase 7: Topology-first physical autorouting

The Rust autorouter plans **electrical branching topology first**. A "fork" means a shared net junction, **not** specifically a solder bridge.

## Planning and realization

1. **Topology search:** For each disconnected KiCad net, build a tree over terminal groups. Search attempts include a direct MST-style network and alternative networks with explicit fork nodes. A fork is a new board-pad junction shared by multiple wires. Terminal nodes retain every physically valid anchor in their electrical group, and new fork pads may not occupy pins or existing wire terminals.
2. **Global cheap routing pass:** Materialize the planned edges on actual board geometry using Rust clearance, component, substrate, solder capacity and height constraints. Cover *every planned edge* before spending the entire search budget on a single hard A* route.
3. **Bounded complex routing:** Retry a handful of blocked topology edges with deeper pathfinding. The budget remains global and configurable, with independent searches in parallel.
4. **Physical feedback:** A failed topology edge becomes a target for relocating an incident fork or replacing its tree connection. Costly routed edges also produce refinement targets. Rebuild the physical layout and retain revisions only if their completeness/assembly score improves; other variations remain independently discoverable.
5. **Electrical verification:** Union all contacts transitively across normal wires, bare wires, solder bridges and shared pad connections. Remove route components that connect fewer than two original terminal groups before accepting a partial solution. Independently revalidate against the editor's electrical and physical rules.
6. **Result ranking:** Missing electrical links dominate all construction costs. Then compare wire construction preference, height, bends, length and routing sides. Candidates are kept independently and the top ten remain available in deep search.

## Separating fork topology from construction techniques

An electrical fork is a node of degree three or four in the planned network, independent of how individual edges will be manufactured. The physical realization pass can use a bare wire, insulated routed wire/shared joint, or adjacent-pad solder bridge for a specific edge. Solving a branch never requires that the edge be a solder bridge.

In the current document format a new shared junction is realized at a free board pad, since an arbitrary split halfway along a conductor needs explicit solder-tap data in the output model. The topology layer is separate from that representation so mid-wire fork realization can be added without changing tree planning.

## Native tests and verification

Added tests cover multi-terminal fork trees (with degree limits), normal topology alternatives with no artificial forks, and rerouting a failed junction while respecting other nets. Existing physical tests cover cardinal bare conductors, five-pad solder crosses, transitive connectivity and elevation scoring.

**Build verification remains pending** in this connected session. Check `cargo test --manifest-path src-tauri/Cargo.toml`, `npm run typecheck`, `npm test`, and `npm run build` on a local checkout. Then run dense-circuit diagnostics to inspect physical fork usage and the remaining links.

## Not yet supported

- Arbitrary mid-wire taps that are not represented as board-pad contacts.
- Guaranteed full routing when physical clearances or topology choices leave no legal solution.
- Global optimality proof. Parallel multistart tree search with local revisions is heuristic, not exhaustive over all possible topologies and three-dimensional geometries.

## Vertical profile: rise, cross, settle

A planned physical wire is not required to remain elevated between its terminals. Level zero is now the minimum collision-safe board-clearance height, not an arbitrary full wire-diameter lift. Straight corridors are probed for routes that **rise locally**, cross a blockage, then **return to level zero** for a sustained clear run of at least two board-hole pitches, rather than alternating up/down at each hole.

The full three-dimensional A* search also assigns a per-millimetre penalty to travel at higher levels, while ascent, descent, and direction changes carry fixed construction costs. Both the topology optimizer's local wire cost and the global candidate score penalize the length of elevated runs, not merely the number of distinct levels or maximum height. Full clearance, self-contact, board-penetration and component validation remains mandatory. Where a short permanent elevated route is simpler or no descent fits, it is still permitted.

Rust regression coverage includes a low-level board clearance invariant and a blocked straight corridor where the wire must rise, clear the obstacle, descend, and stay low for multiple pitches.
