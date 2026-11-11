# Botty Fisher routing benchmark

`board.protocad` is the owner's **unchanged** upload
`Botty_Fisher_Perfboard_V1(2).protocad`, supplied on 11 November 2026 and
explicitly authorized for inclusion in this repository. It is the source fixture
for the new autorouter, not an already routed reference solution.

SHA-256: `f79dbe4bacf2ff1d88c50a3b0ca2f950e9a72126cbde3b680f15a796819284a6`

## Compact 7 x 9 cm layout

[`compact-unrouted.protocad`](compact-unrouted.protocad) is the owner's compact
layout from `auto-partial(2).protocad` (11 November 2026), with **all wires
removed**. Board definitions, all 11 placements, assignments and the KiCad import
are unchanged. It has one 90 x 70 mm board, 31 x 26 holes and 45 missing links,
with no missing contacts in the native request.

Open it in ProtoCAD and select **2 levels** in Autorouting for a quick compact
layout check. Models must finish loading to include their collision geometry.
The file is an unrouted starting point, not a claim of full two-level completion.

`compact-terminal-case.json` separately preserves the owner's manual wiring
and unfinished `/R_B2` wire for regression testing. It is deliberately separate
from the wire-free benchmark. The test rebuilds a protruding J2 pin model,
checks termination at pin 4 and validates the same path on level two. This
synthetic model is not a copy of the owner's installed GLB.

```sh
npx vitest run src/routing/compact-benchmark.test.ts src/viewport/model-pin-trimming.test.ts
```

## Current rebuild result

The per-axis bent-lead mapping now recognizes both C1 and C2 without changing
the save. The request adapter passes all **45** missing connections to routing,
with no missing contacts. The fixture regression asserts this corrected result.
Desktop routing quality and model completeness remain for owner testing. Use
[Export test session](../../docs/phase7-testing.md) to capture exact geometry.

## Original measured input baseline (before the attachment fix)

Measured with the existing electrical graph and request adapter at `28fd09c`.
No autorouter was run to obtain these counts.

| Property | Value |
| --- | --- |
| Boards | 1, 100 x 150 mm, 35 x 55 holes, 2.54 mm pitch |
| Placed components | 11 |
| Existing wires | 0 |
| Electrical pins considered by the graph | 70 |
| Missing circuit connections (airwires) | 45 |
| Nets passed to native routing | 25 |
| Connections passed to native routing | 44 |
| Excluded physical contact | C1 pin 2, GND |

**44/44 native links would not establish a fully connected circuit.** The current
placement model does not assign C1 pin 2 a valid soldered hole. Its nearest-hole
offset is approximately 1.358 mm, above the current 1.15 mm lead-bend allowance.
The save includes a free-position offset for C1. The owner confirms that C1 and
C2 have bent leads and that this is allowed. C2 is already accepted by the
current attachment model; C1 exposes its cutoff limitation. This is an input
model defect to resolve, not evidence that the owner's placement is invalid.
Preserve the fixture and represent the intended bent lead consistently instead
of silently moving the part or omitting its connection from the completion goal.

`src/routing/benchmark-fixture.test.ts` exercises the real electrical graph and
native input adapter to verify the corrected 45-link result. Run:

```sh
npm test -- src/routing/benchmark-fixture.test.ts
```

This is a connectivity-input regression, not a test of routing performance or
physical collision avoidance. Historical 36/43 results use a different input;
they are not a comparable score for this 45-connection circuit.

## Missing physical benchmark data

The save contains netlist data, footprint geometry and placements, but the 3D
model entries are external STEP/WRL paths, including custom Botty Fisher parts.
It does not embed the loaded component meshes or the exact obstacle boxes used
by routing. Loading it without those assets must not be treated as a complete
physical replay.

A self-contained physical benchmark needs a matching request capture after the
models finish loading, including obstacles, settings and contact diagnostics.
The existing Routing Manager's **Copy benchmark input** exports that request.
Record the source save hash, code revision, model readiness, actual elapsed time,
machine/worker information, and both native and independently validated results.
Retain all unresolved circuit connections, including unavailable contacts.

An earlier supplied capture has matching board and terminal addresses, but lacks
a source-save hash and model provenance. Matching terminal coordinates alone
does not prove matching component collision geometry; it is not silently paired
with this fixture.

## Suggested supporting improvements

Bent component leads are confirmed supported behaviour. The following tools
are proposals for achieving and verifying that behaviour, not prescribed UI:

- A preflight explanation for unavailable contacts, with component/pin and
  reason, instead of only a net name. C1 pin 2 is the concrete case here.
- Explicit lead-to-hole assignment if the automatic placement mapping cannot
  represent the intended bent lead unambiguously. A new manual tool is not
  necessary if the existing placement workflow can model it correctly.
- A portable benchmark bundle containing the exact save, physical request,
  settings, model-readiness information and source hashes.
- A headless benchmark that runs the independent editor validation as well as
  the native search and reports full-circuit connectivity separately from the
  routable subset. This prevents a fast but rejected route from counting as an
  improvement.

The approved product behaviour is in
[`docs/phase7-requirements.md`](../../docs/phase7-requirements.md). Earlier
algorithm proposals do not constrain the from-scratch implementation.

