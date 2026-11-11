# Phase 7: rebuilt physical autorouting

The owner-approved behaviour is in [phase7-requirements.md](phase7-requirements.md).
Earlier algorithm proposals are not requirements. The old routing search has
been replaced on `p7-new`; desktop acceptance remains pending.

## Current implementation

`routing-core` is an independent Rust crate with serde/serde_json as its only
external dependencies. It contains input/output types, physical geometry checks,
a fine board-coordinate lattice, path search, whole-circuit iterations,
congestion history, generated-route replacement, legalization and ranking.
`src-tauri/src/routing.rs` only transports commands/events and exports session
files. No route search runs in JavaScript.

Independent workers repeatedly remove and reroute generated nets. Other generated
paths are soft reservations during exploration, while existing user wires and
loaded component obstacles are hard constraints. Conflicting generated paths
increase subsequent corridor costs. Every proposed candidate is independently
legalized against all retained wires; provisional overlaps never reach preview.
A hard-occupancy fill pass attempts remaining connections without discarding the
exploratory arrangement for the next iteration.

The search starts at the lowest legal height and opens additional heights using
the shared wall clock, one level at a time within the chosen budget. Later
restarts revisit the flat case. Per-net slices prevent one difficult net from
using an entire stage. Physical positions include board rotations/translations,
wire diameter/clearance and distinct cardinal terminal approaches.

Completion ranks first, then peak elevation, raised distance/segments, followed
by construction cost. The frontend uses the same ordering. It independently
checks geometry, shorts and actual remaining airwires before preview/application.
Native connection counts alone are never proof of full-circuit completion.

The replacement supports ordinary anchored wires, multi-terminal trees through
shared pads, explicit adjacent-pad solder bridges, and multi-board paths on a
common permitted face. Side changes can occur through shared through-hole
terminals across separate wires. It does not generate arbitrary free-standing
wire-to-wire solder taps. It uses a finite track lattice and bounded search;
there is no global-optimality or exhaustive-solvability claim.

Bent component leads now use the existing conservative per-axis reach limit,
allowing a short diagonal bend to its unique nearest hole. The unchanged Botty
Fisher fixture now sends all 45 missing connections to routing; C1 is no longer
excluded by a Euclidean-only cutoff. SMD, off-board and oversized-drill exclusions
remain, and overlapping pin assignments still produce diagnostics.

## Review and diagnosis

Results are previews; Apply remains one Undo operation and uses ordinary editable
wire geometry. Starting a run captures an immutable test input. **Export test
session** saves all runs, inputs, loaded obstacle boxes, model readiness, raw
native results, editor rejections, progress, build/platform details and notes.
It remains available with no candidates or after cancellation/failure. Run history
is in memory until export, app close or reload.

See [phase7-testing.md](phase7-testing.md) for the Windows testing and feedback
workflow. [phase7-benchmark.md](phase7-benchmark.md) describes headless replay.

## Verification boundary

The Rust core compiles and its focused geometry/search regressions pass. The
frontend typecheck, build and existing test suite pass in the development
container. A short replay using the older supplied collision capture also passed
independent editor validation, but the capture lacks source-save/model provenance
and is not a verified desktop benchmark of the latest assembly.

Native Windows/macOS build, UI interaction, loaded model correctness and practical
route quality remain for owner testing. The implementation is not accepted or
ready to merge solely on the basis of these local checks.


### November 11 search correction

Candidate ordering now compares completion, peak routing level, number of faces, raised distance, raised segments, then construction score. Both-side requests include dedicated single-face workers. Terminal ports include free adjacent pads reached by actual solder bridges. Each logical connection retains its bridge/wire pieces atomically during conflict removal and connectivity scoring; output contains ordinary editable wires and bridges. Reserved pads prevent cross-net borrowing during negotiated passes. The current escape covers at most one bridge at each terminal.

### Material suitability, engine 7

Supersedes engine 6's blanket bare-first preference. Search uses insulated
ordinary wires, then selects bare construction only for short, low, simple,
non-crossing links in the completed layout. Full pin/contact validation still
applies. Route ranking does not reward removing insulation. The routing setting
`allowBareWire` defaults true for old requests and can disable all new ordinary
bare runs without disabling solder bridges or exposed joint ends. Existing
manual wiring is unchanged. Explicit supported ground-rail generation remains
future work; net names alone do not justify turning long wires bare.

This policy follows the distinction between deliberate rails, suitable bare
connections and insulated signals illustrated in M. J. Bauer's Nano Waveform
Generator build (https://www.mjbauer.biz/Nano%20Wave%20Generator%20article.pdf).
The three-pitch length limit is a ProtoCAD heuristic, not a rule from that source.
