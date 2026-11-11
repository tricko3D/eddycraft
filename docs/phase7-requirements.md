# Phase 7: approved autorouter requirements

Confirmed by the owner on 11 November 2026. This document describes the wanted
product behaviour, not a prescribed algorithm. It supersedes algorithm choices
in earlier routing handoffs as requirements for the from-scratch replacement.
Older roadmap phase numbers are stale; this work is called Phase 7.

## Result

Given the placed KiCad circuit, produce correctly connected, physically buildable
wiring. Handle multi-pin nets, branches and multiple boards with their actual
positions and orientations. A crossing is not an electrical connection.

Consider the quality of the whole circuit. An early generated wire must not
permanently prevent other connections when rearranging generated wiring would
allow them. Existing manually placed conductors must remain unchanged.

Electrical completeness has first priority. Among equally complete legal
solutions, prefer less elevation, then practical construction, fewer bends and
shorter wiring. Prefer useful low-level bends and parallel runs to unnecessary
climbing. Higher levels remain available when needed within the user's limits.

## Physical correctness

Respect actual board geometry, components, wire diameter, clearances, allowed
sides and maximum height. Generated connections obey the same physical and
electrical rules as manual wiring, including bare conductors, adjacent-pad solder
bridges and shared solder joints. No phantom connections, unintended shorts,
illegal substrate contact or collision may be presented as a valid route.

Component pins may bend to reach perfboard holes. The owner explicitly confirms
that C1 and C2 use bent leads in the benchmark. The current automatic attachment
cutoff must not be treated as proof that these intended contacts are physically
invalid. The replacement needs a consistent representation of those contacts in
the editor, electrical graph and router input, without inventing shorts or
silently moving the components.

Missing physical contacts are a separate input problem, not a successful route.
Completion must be measured against the full circuit, not only the subset of
connections the solver was able to accept as input.

## Interaction and performance

Offer up to ten useful best alternatives within the selected time budget.
The search may explore many more possibilities. Show truthful progress and
support cancellation without freezing the editor.

Preview before applying. Keep unresolved connections visible and label partial
results accurately. Applied wiring uses the ordinary editing tools and one Undo
operation. Preserve the project and manual work during search and cancellation.

The documented 90-second target is a meaningful benchmark on the real board,
not permission to hide poor results behind a larger timeout. Demonstrate the
straightforward connections and parallel low-level routes shown in the owner's
examples. Compilation and unit tests alone do not establish routing quality.

All automatic route computation must be in Rust. No AI/ML dependency is required.

## Implementation freedom

The replacement is to be designed from scratch. PathFinder, A*, negotiated
congestion, particular graph structures, crate layout and earlier heuristics are
possible engineering choices, not owner requirements. Select and justify them
with evidence against the behaviour above.

The benchmark source is [the owner's unmodified save](../benchmarks/botty-fisher/board.protocad).
See [its manifest and limitations](../benchmarks/botty-fisher/README.md) before
claiming a complete result or comparing historical connection counts.
