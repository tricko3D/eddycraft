# Phase 7 V2 implementation status (11 November 2026)

**Branch:** `p7`. **Status:** implementation in progress, unverified. This document is not an acceptance signoff.

## Changes committed
- Routing UI: one user-facing algorithm; search budget, congestion avoidance, detour tolerance and flat-search effort; physical constraints are separate. Cache/settings version changed.
- Rust route planning: provisional corridor conflict and scarcity preflight shared across attempts, congestion-history penalties, generated-wire-only bounded rip-up and replacement, level-zero-first time allocation and revisit after raising permitted levels.
- Rust ranking: completeness first, then maximum elevation, raised distance/segments and construction quality. Surface solder bridges are not treated as raised wire levels.
- Physical joinery: retained independent editor checks and ported the Rust collision kernel for cardinal shared solder pads and orthogonally adjacent solder bridges. The solver can propose insulated wires, cardinal bare wires and solder bridges in the *same* search. Placed KiCad pad nets are sent to Rust to avoid foreign-net bridge contacts.
- Manual tools: Bend label/icon, Strip with reversible full-segment and bounded exposed intervals, copper rendering and pointer interaction, Bridge with cardinal pad pairs, chain continuation and hover preview. Both operations use editor document history and independent electrical safety checks.
- Tests committed for stripping intervals/render slices, manual joinery transactions, native pad reservations, flat-stage ranking, solder-cross capacity and invalid bridge geometry.

## Not verified or incomplete
- **No local checkout was available in the GitHub connector session.** The private GitHub repository could be edited, but not compiled or exercised with `npm run verify:local`, `cargo test`, the app viewport, or the user's benchmark file.
- The original 90-second Botty Fisher run (36/43) has **not** been rerun. There is no measured throughput or 43/43 claim.
- Congestion optimization is a bounded soft-corridor heuristic plus local rip-up, **not yet** a fully converged PathFinder global iterative router with freely renegotiated net trees. The source file should be reviewed and benchmarked before declaring architectural completion.
- No verified three-parallel-corridor fixture, no measured cancellation/parallelism performance or Mac/Windows interaction.
- Exposed interval metadata is indexed by segment and requires additional verification/remapping when editing, cutting or merging stripped conductors.
- The final Rust and TypeScript versions were committed from source inspection only and may contain compile, UI, or safety bugs.
- **Do not merge `p7` based on this status document.**

## Verification boundary
The independent editor validator in `candidateValid`/`acceptNativeCandidate` remains the final check before applying an autorouter candidate. A legal preview must not be treated as a complete circuit if airwires remain.

The next validation must run `npm run verify:local` on a full checkout, inspect any failures, and benchmark against the same 90-second board/settings. Check that no user-authored conductor is removed, that three parallel low-level corridors remain possible, and that all generated joinery passes the physical and electrical validators.
