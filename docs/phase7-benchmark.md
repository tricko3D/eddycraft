# Reproducible Phase 7 routing benchmark

Runs the **same Rust `solve` implementation** used by the desktop app, without a Tauri window. The captured input includes exact board transforms, KiCad routing groups and pad reservations, existing/manual wires, component obstacles, physical constraints and tuning settings. It does not modify the assembly.

## Quickest run (macOS)

In ProtoCAD on branch `p7`, open the target Botty Fisher project, switch to **Routing Manager**, select **All unrouted nets**, configure the physical constraints, and click **Copy benchmark input**. This works *before* starting any routing search.

From a terminal at the repository root:

```bash
pbpaste | npm run benchmark:route -- - --seconds 90
```

You can also save the input for repeating exactly the same test without opening ProtoCAD again:

```bash
mkdir -p .verification && pbpaste > .verification/route-input.json
npm run benchmark:route -- .verification/route-input.json --seconds 90
```

On Windows PowerShell, after clicking **Copy benchmark input**:

```powershell
Get-Clipboard | npm run benchmark:route -- - --seconds 90
```

Alternatively, **Copy diagnostic report** after an interactive run now embeds the same `benchmarkRequest` data. Both captured-file formats are supported.

The benchmark prints connected and unresolved links, native alternative/attempt counts, expanded A* nodes and nodes per second, generated-wire rip-up attempts/successes, and elapsed time. Results are written to:

```text
.verification/routing-benchmark-result.json
```

Use `--output path/to/file.json` to change the report path. Use `--seconds 300` for a longer run.

If the requested link count equals 43, the report prints the improvement or regression against the original **36/43** reference. This is a **numerical comparison only**: different constraints, existing wires, contacts, or board revisions invalidate an apples-to-apples benchmark.

The CLI reports **Rust route-search metrics** and does not have access to the independent TypeScript candidate validator. Route safety, export and final applicability still need to be verified in the desktop app. Multi-threaded searches may vary between runs. The first invocation compiles a release Rust binary, so compilation time is separate from the printed solver duration.

The benchmark runner and UI input export were added on `p7`, but they have **not been compiled or tested in this remote GitHub session**.
