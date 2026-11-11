# Reproducible Phase 7 routing benchmark

The unchanged owner-provided board is in `benchmarks/botty-fisher/board.protocad`.
The current input includes 45 missing connections after the bent-lead mapping
fix. Its original 44-link adapter baseline is recorded in the fixture README.
Historical 36/43 results are a different input and are not directly comparable.

**Export test session** in Routing Manager is the preferred capture. It includes
exact per-run boards, nets, pins, manual wires, component obstacles, settings,
raw native outputs, independent editor reviews and model readiness. It works
with zero candidates, cancelled runs and failures. It avoids clipboard limits.

Replay a captured session with the standalone Rust core:

```sh
npm run benchmark:route -- session.json --run 1 --seconds 90 --output .verification/replay.json
```

The run index is one-based; omit it to use the last run. A pre-run export uses
its current input. Older `benchmarkRequest` JSON exports are also accepted.
Compilation is separate from the printed search duration. The CLI requires
Rust, but no Tauri, window, WebView, KiCad installation or 3D model files.

Output contains the retained alternatives and native diagnostics, including
actual expanded nodes, global passes, physical rejection samples, worker count,
height-stage times and elapsed time. Native replay does not run the editor's
TypeScript checks. The desktop test-session export records those separately.

Use the same input, constraints, code revision and comparable hardware when
assessing performance. Parallel search is timing-dependent. Keep full-circuit
remaining airwires separate from the subset of physically routable groups.

See [the testing instructions](phase7-testing.md) for the desktop workflow and
how to send build failures and complete sessions back for diagnosis.
