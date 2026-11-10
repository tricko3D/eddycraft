# Phase 6: KiCad synchronization and recovery

> Development branch, 10 November 2026. Target: dev. PR #22 is a draft
> until native Windows/macOS acceptance. Phase 5 is owner-accepted.

## Ownership and synchronization

KiCad remains read-only. All import/reimport goes through the existing native
KiCad importer. The ProjectDocument retains authority for boards, assignments,
placements, wires and solder. No physical wire is deleted during source sync.

The native watcher scans local .kicad_pro/.kicad_sch/footprint/model files
and waits for stable changes. Externally located library dependencies remain
a known limitation. Manual synchronization is exposed in BOTH the Tools
ribbon and the application's top **Tools > Check KiCad Changes** menu. A
no-op reimport produces a toast rather than a review.

The review compares stable component IDs, changed pin/net membership,
footprint geometry, and sheets. Every accepted update is a single undoable
transaction, with explicit stale-review rejection.

### Physical conflicts

Removed components with physical placements or board assignments, and changed
footprints used by placed parts, require a per-conflict choice in the review.
**Unplace affected components** explicitly approves removing the specified
placements/assignments in the same transaction as the KiCad change. This
never removes physical wires; Undo restores the previous document. The
choice must be made for every affected conflict. Duplicate source identities
or a different KiCad source path remain blocking until corrected at source.

This is a destructive-to-placement but user-authorized resolution. Keeping
removed KiCad components as independent local/orphaned physical parts is not
implemented yet and must not be implied by the review.

### Red/white physical wire warnings

If a previously attached KiCad pad/net contact disappears or changes after a
source update, the affected existing physical wires retain their geometry.
The project stores the wire's **original pin/net contacts** along with a
mismatch warning. The 3D renderer uses a single red/white striped wire
surface, not an extra cylinder overlaid on a coloured wire.

Subsequent KiCad sync re-evaluates the original contact signatures. Undoing
a schematic wire deletion in KiCad and accepting the restored source
**automatically clears** the matching warning, with no manual acknowledgment.
Different connections continue to be flagged. Legacy warning IDs without
saved contact baselines are conservatively retained except when the physical
wire regains previously absent contacts.

Selecting a flagged wire opens the explanation in the Electrical Inspector;
**Mark wire reviewed** manually clears its warning and contact baseline as
an undoable revision. Simply moving a bend does not silently clear it,
and deleting the physical wire clears its associated metadata. These annotations
identify changes to historical net expectations, not a formal proof of
physical wiring correctness.

## Recovery history

The welcome dialog has three fixed choices: New, Open, and **Recover a
Previous Save**. Recovery history is a separate scrollable view grouped by
ProtoCAD project UUID and displayed project name; no KiCad source or KiCad ID
is required to restore a standalone ProtoCAD assembly.

Native snapshots remain private under app-data/recovery/, **not** in manually
saved .protocad files. Autosaves debounce document revisions and coalesce
updates into a two-minute bucket, preserving earlier buckets as independent
history entries. The history view uses a non-shrinking, vertically scrollable
project-group list so even dozens of snapshots keep their names and actions
visible. Every successful manual Save additionally requests a distinct
timestamped checkpoint. Native listing and writes delete entries whose file
modification time is older than seven days. A user can discard an individual
snapshot without touching any manually saved assembly.

Snapshot names embed the ProtoCAD document ID, not a KiCad identity.
Reading validates filename/project ID, schema and size. Restore sets the
project path to null and forces dirty Save As, so saving the recovered
assembly cannot automatically overwrite the previously saved original.
Manual Save no longer deletes all recovery history. Recovery JSON never
contains the original native save path; comparison against the last saved
project is therefore still not implemented.

## Verification

The user's first Windows local verification at commit 2d5b811 reported
442/442 Vitest tests, 42/42 Rust tests and 11/11 tooling tests passing;
TypeScript and build both failed on the missing Cancel dialog label.
That specific typing issue was corrected in commit 0ffc07d.

Additional Phase 6 tests now cover explicit unplacement, mismatched wire
annotation, standalone recovery and undoable acknowledgement. Rust tests
cover distinct manual checkpoints and independent project IDs. **These
new commits have not yet been run in a native build.** Re-run
npm run test:local and test the recovery history, conflict review, manual
Tools command and red/white wire rendering in the actual Windows UI.

### Still outstanding

- Monitor external KiCad libraries and model files outside project tree.
- Preserve removed KiCad parts as detached local physical entities if desired.
- Compare private restore points with the user's last manually saved file
  without creating unsafe automatic overwrites.
- Native test and owner acceptance on Windows and macOS before merge.

## Owner-reported regression fixes

- Recovery history with 24 available restore points displayed as empty,
  compressed rows: the scroll container now keeps each project group at its
  intrinsic height rather than shrinking grid rows.
- KiCad disconnected a wire, then restored the original connection by Undo:
  the red/white annotation now automatically disappears upon an accepted
  reimport that restores all original physical pin/net memberships.
- Double-wire visual appearance: source-warning shader replaces the one
  conductor's surface material; no second striped cylinder is drawn.

New regression cases cover delete/reconnect, reassign-to-different-net,
and retention of warnings across unrelated source edits. The recovery layout
requires visual verification on Windows.
**The branch changes still need a local Windows build and hands-on testing.**
