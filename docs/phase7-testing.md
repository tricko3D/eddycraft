# Testing the rebuilt Phase 7 router

The replacement is on `p7-new`, in draft PR #28. It is a new standalone Rust
routing core, not a patch to the previous search. Desktop acceptance and route
quality are for owner testing. Do not merge merely because compilation succeeds.

## Open this version on Windows

From your existing ProtoCAD folder in PowerShell:

```powershell
git fetch origin
git switch p7-new
git pull --ff-only
npm install
npm run tauri:dev
```

If Git reports local changes that prevent switching, keep those changes and
resolve that before continuing; these commands do not discard them. The new
Rust dependency is local to this repository and needs no separate installation.
The routing core is optimized even when running through `tauri:dev`.

Open `benchmarks/botty-fisher/board.protocad` from this branch, or your original
unchanged upload. Let the placed component models finish loading. If custom
models cannot be found, use the app's existing model repair workflow. You can
still export a session with missing models; their status is recorded explicitly.

## First test session

1. In Routing Manager, restore defaults, select **All unrouted nets**, and use a
   **90-second** budget. Choose **Solder side only** if you want the first run to
   stay underneath the board. Generate solutions. The source fixture should now
   provide **45** connections, including the bent C1 lead.
2. Inspect the best alternative and a few others. Check remaining airwires,
   crossings, unnecessary height changes, long detours and whether the wiring
   looks practical to build. Results stay previews until you press Apply.
3. Optionally run another search with **Maximum levels = 1**, or with **Both
   sides**. Keep these runs in the same app session so the export captures the
   comparison. A one-level failure is a search outcome, not proof that a flat
   solution is impossible.
4. To check editing, apply one alternative, make an ordinary wire edit, and
   undo it. Applying the alternative itself should also undo in one operation.
   Existing manual wires must not be changed by a later search.
5. Write what you observed in **Testing notes**, then click **Export test
   session** in Routing Manager and save the JSON. Attach that file in chat.
   Screenshots are useful for a specific visual problem, but the JSON carries
   the complete input and result data, so there is no need to paste huge text.

The export works with no solutions, after Cancel, after a native error and before
starting a run. Export **before closing or reloading the app**; run history is
kept in memory during this testing build. A session exported while running is a
snapshot up to that moment; export again after completion to include the final
native report. Cancelled runs may take a brief moment to return their final
native counters. Wait for the UI to settle before the final export.

Useful notes identify the run and alternative, what happened and what you
expected. For a physical wire problem, include the net name and a screenshot
showing its location. The session already records settings and counts.

## What the JSON contains

- Every run's exact starting project, native input (including collision boxes),
  settings, missing-contact information and original electrical diagnostics.
- Component model readiness, part cache identities and loading errors.
- Build revision, OS/architecture, logical processor count and engine version.
- Progress samples, actual expanded search nodes, passes, height stages and
  native rejection samples.
- Streamed candidates, final native alternatives, independent editor acceptance
  or wire-rejection reasons, cancellation state and runtime errors.
- Your notes, the current document after edits/Apply/Undo, selected candidate ID
  and current electrical graph.

It includes project data and source/model paths, like the original `.protocad`
file. It does not embed the full STEP/WRL/GLB models. Exact exported obstacle
boxes allow the captured router input to be replayed without those models.

## If it will not build or launch

```powershell
npm run verify:local
```

Send `.verification/report.md` and `.verification/last-run.log`. The verification
command now checks the standalone routing core as well as the desktop code.
If verification passes but launching fails, also include the terminal error.

## Replaying a captured run without opening the desktop

This is available for diagnosing returned sessions; it is not required for your
visual testing:

```powershell
npm run benchmark:route -- "C:\path\protocad-routing-session.json" --run 1 --seconds 90 --output ".verification\replay.json"
```

`--run` is one-based. Without it, replay uses the last run, or the current input
if the session was exported before any run. Original benchmark-input exports
are also accepted. The output includes all native alternatives and diagnostics.
This CLI performs native validation; the desktop session additionally records
independent editor validation and whole-circuit connectivity.

## Manual bridges, stripping and shared holes

Enter Wiring mode with **W**. The toolbar includes **Bridge Tool** and **Strip Tool** beside the bend and cutting tools. Bridge Tool connects consecutive neighbouring pads in N/E/S/W directions; keep clicking adjacent pads to make a chain. Bridges are shown as thin silver strips at the pad surface and consume no routing level. They retain lateral collision and electrical-short checks. Ordinary wires may pass above them on the first wire level.

Strip Tool toggles insulation on a clicked segment; Shift-click twice selects a bounded span. It does not create an electrical connection by itself.

In ordinary Wiring mode, click an occupied hole and choose **Add wire**. Up to four wires can meet on each face, using distinct cardinal approaches. A completed wire may also terminate at an occupied hole if its approach is free. Duplicate directions and a fifth arrival remain invalid. Escape exits a subtool before leaving wire editing; accept the edit to keep it.

`benchmarks/botty-fisher/manual-bridge-case.json` preserves the relevant geometry from the November 11 generated/manual comparison. Its regression check verifies that a pad bridge enables the user's solder-side correction without relocating the two neighbouring generated cables. This local check does not assert that the autorouter will discover that construction automatically.


## Search update after the November 11 side comparison

Both sides now runs dedicated solder-only and component-only searches alongside unrestricted searches and keeps their best candidates together. At equal electrical completion and maximum routing level, fewer used faces ranks ahead of reduced raised-wire length. Worker reports in the session export include `sideStrategy`.

The search can now use a free adjacent pad at either end of a connection: a real pad-plane solder bridge plus an ordinary wire. These pieces are validated and retained as one connected proposal, then exported as independently editable conductors. Pin pads, occupied pads and pads reserved by other generated connections cannot be borrowed. This introduces one-pitch terminal escapes, not arbitrary multi-pad bridge-chain search.

A focused replay of the supplied generated board found the troublesome connection on the solder side at the first wire level with the other 44 wires fixed; independent editor validation accepted it. Full-board desktop quality still needs comparison. Re-run **Both sides**, inspect the best candidate, then export the test session as before.

## Wire appearance and deletion

Bare conductors and stripped spans render as thinner copper metal with the insulation geometry removed. All ordinary wire ends show a short exposed section; this is display-only and does not alter saved stripping intervals or connectivity. Solder bridges remain flat silver. Shared holes with multiple wire ends show a small decorative twisted bundle, independent of the number of wires. Routing previews use the same material distinction.

In Wiring mode, **Delete Tool** removes a whole clicked wire or bridge and stays active for the next click. Ctrl+Z undoes deletions; Escape leaves the tool. Opening RoutingManager or starting generation on a fully connected board offers **Delete some wires**, **Delete all and reroute**, and **Cancel**. Clearing all includes manually drawn wires and solder bridges, and is one undoable operation.

The next search revision also removes the extra terminal-bridge penalty and accounts for destination bridge/landing cost symmetrically with the source. It compares complete terminal costs rather than accepting the first destination reached. Compare the reported rise-and-drop case again and export the session if it remains worse.

## Fewer height steps and opaque previews

The next revision ranks fewer intermediate height changes ahead of reduced raised-wire length, after completeness, peak level and number of faces. Search penalizes internal vertical moves more strongly. A candidate wire is straightened to its existing highest level when that leaves a collision-free run with only its two terminal legs. This never raises its maximum level or changes manual wires; necessary steps remain if the straightened route collides. Session statistics now include `heightChanges`.

Routing preview wires, flat bridges and decorative twists use normal depth testing. Rotate to the underside to inspect wires hidden behind the board.

Ordinary generated wire runs remain insulated. Bare construction is currently generated only for solder bridges, so the absence of other bare runs does not indicate that material alternatives were compared. Manual stripping remains available.

## Bare-wire generation

Ordinary bare-wire runs are now generated, not just solder bridges. Construction attempts prefer adjacent solder bridges, then reuse of existing solder joints (shown as twisted bundles), then bare-wire search. Insulated search remains a fallback. Bare runs must clear unrelated populated pin contacts as well as the ordinary wire, board and component checks. The independent editor validator applies the same additional pin-contact rule. At otherwise equal routing quality, fewer insulated runs is preferred.

Each routing result now lists bridge, bare-wire and insulated-wire counts. Engine `p7-rebuild-6` supersedes the earlier limitation to bare solder bridges. Re-run on the unrouted benchmark, inspect the copper runs and export the session for comparison.

## Construction suitability update (p7-rebuild-7)

Routing Manager now exposes **Allow bare wire**, enabled by default and saved
with routing preferences. Disable it for insulated ordinary autoroutes. Solder
bridges and stripped/twisted joint ends remain available. Existing manual wires
are preserved; reroute old generated wiring to compare the new policy.

Bare wire no longer gets a separate preferred search or a candidate-ranking
reward. The complete candidate is classified after geometric routing: ordinary
bare links must be on one board/face, at the lowest level, at most three pad
pitches long, with at most one horizontal bend and no intermediate height
changes. Projected crossings on the same face and contact with unrelated pins
keep a link insulated. Shared soldered endpoints are not treated as crossings.
The three-pitch rule is an initial construction heuristic, not an electronics
standard. Long runs stay insulated, including ordinary GND connections.

Deliberate ground-rail generation with planned supports/taps is not implemented
in this update. Manually designed bare rails are preserved. Conductor diameter
and insulated outside diameter are still represented by one conservative routing
envelope; this update does not change wire-clearance dimensions.

For comparison, generate with the option enabled and then disabled. The disabled
run should have zero ordinary bare wires, although its bridge count may remain
nonzero. Export the routing session with notes and both runs for review.
