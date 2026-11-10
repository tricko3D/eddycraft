# Phase 6: KiCad synchronization and recovery

> Development checkpoint, 10 November 2026. Phase 5 is owner-accepted. This
> document describes the Phase 6 working branch, not native acceptance or a
> release. Target base: `dev`, work branch: `phase6-kicad-sync`.

## Data ownership

- KiCad remains read-only. Rust imports the full schematic with its established
  `import_kicad_project` command; no code in this phase writes KiCad sources.
- `ProjectDocument` remains the sole authority for assembly state. No duplicate
  board, placement, conductor or connectivity graph is introduced.
- `compareKiCadSources` is pure. Its proposal is not document history.
- An accepted, conflict-free proposal is one immutable, undoable store revision.
  Existing board instances, component placement data, assignments, wire paths,
  solder junctions and net display colors are unchanged.
- Rejecting the review has no write side effects. A stale review cannot apply.

## Source detection

`src-tauri/src/kicad/watch.rs` owns native observation. It scans candidate KiCad
schematic/project/footprint/model inputs within the project directory, hashes
small files by content and observes metadata for large model files. Two stable
polls are required before a `kicad-source-changed` event is emitted. A
generation lease prevents an old project's cleanup from stopping a newer
watcher. Opening a project starts watching; replacing it stops watching.
The Tools command **Check KiCad Changes** is a manual fallback.

The watcher is not a guarantee of complete external-library coverage: KiCad
footprint libraries and models resolved outside the project directory require
additional dependency tracking. A touched file that makes no observable change
to the imported snapshot produces no review.

## Comparison and transaction

Stable KiCad component instance IDs identify components; references are labels
and can change. The comparator reviews:
- component addition, removal, reference, value, footprint library identity,
  sheet path;
- changed pin-number-to-net membership and resulting net membership;
- physical footprint geometry/model data indexed by imported footprint ID;
- schematic sheet artwork and symbol mapping.

Physical blockers include removed placed/assigned components, changed footprint
identity/geometry used by placed parts, duplicate instance IDs or an unrelated
source path. They appear with explicit explanations; **Accept is disabled**.
The user must reject, resolve the physical work in the editor and check again.

Netlist changes which do not invalidate physical identity may be accepted,
after which Phase 5 electrical diagnostics recompute for the new source.

## Recovery

Existing private files under app-data `recovery/` are discoverable at startup.
The user can explicitly restore or discard each entry. Native reads validate
the project ID, supported schema and size. Discard removes the private copy,
not a manually saved `.protocad` file. Recovery restoration sets no saved
project path and marks the document dirty, making the next Save an explicit
Save As. Successful manual saves discard their matching recovery copy, with
writes/deletes serialized so stale writes cannot race cleanup.

The recovery JSON intentionally does not embed the manually saved path.
Consequently the startup UI cannot yet compare each snapshot directly with
its last saved file. Recovery entries are shown conservatively, and the user
chooses whether to restore.

## Verification state and acceptance

Automated cases are added in `src/domain/kicad-sync.test.ts`,
`src/app/phase6-store.test.ts` and Rust recovery/watcher tests. They cover
stable IDs, additions/deletions, footprint conflicts, net changes, no-op imports,
undo/redo, project preservation and recovery discovery.

These tests have **not** yet been executed in a full native development
environment by this checkpoint. Run the repository's existing
`npm run test:local` and verify the Windows and macOS Tauri builds before
considering merge.

Native acceptance should include: edit a loaded KiCad schematic, wait for the
review, reject without state changes, accept a safe change with a single Undo,
repeat while a component is physically placed/wired, verify a blocking
footprint change, check missing/renamed source files and rapid multi-file
writes, confirm a full crash-restart restore flow and Save As behavior.

### Known remaining work

1. Track external KiCad footprint/model dependencies rather than only local
   project-directory inputs.
2. Handle conflicted source changes with richer guided resolution, including
   preserving orphaned physical parts if an explicit detachment workflow is
   desired.
3. Improve saved-project comparison for recovered snapshots, while keeping
   manual file paths private and never auto-overwriting them.
4. Native compile, unit/integration tests, and hands-on acceptance on Windows
   and macOS.
