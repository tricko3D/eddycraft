# Reproducible Phase 7 routing benchmarks

| Fixture | Board | Starting state |
| --- | --- | --- |
| [Original Botty Fisher](../benchmarks/botty-fisher/board.protocad) | 100 x 150 mm, 35 x 55 holes | Original unmodified owner save |
| [Compact Botty Fisher](../benchmarks/botty-fisher/compact-unrouted.protocad) | 90 x 70 mm, 31 x 26 holes | All wires removed, 11 original placements preserved |

Both fixtures expose 45 missing links after the bent-lead attachment fix.
The [fixture README](../benchmarks/botty-fisher/README.md) records their provenance
and limits. Open the compact fixture directly in ProtoCAD for a quick test and
select **2 levels**. Wait for placed models to load so obstacles are included.
Full two-level completion is a benchmark goal, not an asserted result.

Compare runs using the same fixture, settings, loaded models and hardware.
A native count is not sufficient: the editor independently validates physical
geometry and actual electrical connectivity before applying a result.

## Automated regressions

```sh
npx vitest run src/routing/compact-benchmark.test.ts src/viewport/model-pin-trimming.test.ts
cargo test --manifest-path routing-core/Cargo.toml
```

The compact regression verifies the wire-free fixture's contacts and reproduces
the manual R_B2-to-J2-pin-4 terminal case using a synthetic protruding-pin model.
It verifies that matched pin trimming allows the connection, preserves unrelated
body obstacles, and passes the same prepared obstacles to the native router.
The visual geometry tests cover combined body/pin meshes, material attributes,
source asset preservation, off-board/SMD/NPTH exclusions, and flipped placements
on a rotated secondary board of different thickness.

## Matched pin tails

Assembly pin tails matched to real through-hole attachments are trimmed halfway
into their owning substrate. Rendering, wire obstacle preparation and native
request generation share this geometry policy. Source GLBs and standalone model
previews are unchanged. Only local pin columns are removed; this is not an
exemption for an entire mesh or component. Box subtraction happens before wire
clearance inflation, preserving obstacles beside each cutout.

The earlier export-session UI and `benchmark:route` command were removed from
p7-new. Historical references to those commands are not current test instructions.
