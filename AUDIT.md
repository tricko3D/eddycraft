# EddyCraft code audit

Branch `audit/code-audit`, based on `main` @ `0146be2`. (`dev` is at `ff40cfb`, the parent commit, so `main` and `dev` are the same code apart from the Protobo converter script.)
Environment: headless Linux container, no GPU. No source file was modified. Scripts and raw tool output are in `audit/`.

Labels used throughout: **[Fact]** means measured or seen directly in code or tool output. **[Judgement]** means my opinion.

## 1. Executive summary

1. **The suspicion is half right.** Literal copy-paste is low (0.35 % of production TypeScript, 0.43 % of Rust, jscpd). The real duplication is conceptual: the same ideas (board transforms, hole keys, wire validity, wire and solder rendering, material switching) are implemented several times in different shapes (section 5). [Fact]
2. **There is a genuine, well-tested domain core.** `src/domain`, `src/wiring/engine`, `src/domain/build-guide` and `src/editor` are pure TypeScript with 90–97 % line coverage; 607 Vitest tests and 66 Rust tests pass; TypeScript is `strict` with zero `any` in production code. [Fact]
3. **Two god-modules carry everything else:** `App()` is one 2,699-line component (73 `useState`, 35 `useEffect`, 81 imports, 0 % covered) and the zustand store is one 2,007-line initializer that mixes the document, undo history, every tool's flags, hover and drag state. [Fact]
4. **3D performance is the code, not the shell.** On a generated large board (8,000 holes, 99 parts, 360 wires) the scene costs **15,539 draw calls and 11.2 M triangles per frame**, with **14,483 unique geometries and 14,509 unique materials**: nearly one of each per mesh. 45 % of draw calls are footprint outline lines. [Fact]
5. **Opening a large board spends 44.5 s of CPU building the drilled substrate** as one `ExtrudeGeometry` with 8,000 holes (800k triangles); a 10×15 cm board costs 2.5 s, and the cost grows faster than linearly. [Fact]
6. **React does far too much work.** Orbiting the camera (24 mouse moves) re-rendered 47,302 components; each solder-side toggle ~35,800. Every store write, including a hover, runs two full-document `JSON.stringify` calls through the dirty-check selector: **10.4 ms per hover update**. Each pointer move raycasts 4,093 objects (**6.5–13 ms**). [Fact]
7. **There is a leak:** each project reload keeps ~142 more GPU geometries and ~7.7 MB more heap, linearly over 10 reloads. The canvas also renders continuously when idle. [Fact]
8. **Rust is in reasonable shape.** `routing-core` is a standalone, testable crate with a clean request/response/cancel API; user-reachable panics are essentially absent. Weak spots: per-probe cloning of the occupied-wire list, 12-argument functions, no rustfmt, no benchmark harness in the repo, and a KiCad "watcher" that re-hashes the project folder every 900 ms. Run standalone by the audit, the router connects all 45 links of the Botty Fisher benchmark in its 10 s budget (§6.5). [Fact]
9. **Critical paths lack end-to-end tests:** no fully routed reference project, no real-project `.eddy` round-trip, no real KiCad fixture, no rendering or E2E test; lockfiles are not committed. [Fact]
10. **Recommendation [Judgement]: stay on Tauri and fix the rendering and state code (roadmap M1–M3, ~3–5 weeks), then decompose `App`/store (M4).** No rewrite is justified by the evidence. The verdict is provisional until the owner runs `audit/perf/LOCAL_CHECK.md`.

## 2. Scorecard

| Area | Score (1–5) | Justification |
|---|---|---|
| Architecture | 2 | Real pure domain layer, but a 2,700-line `App()` and a 150-member global store own all orchestration; domain imports three.js types. |
| Reuse | 2 | Little copy-paste, but board transforms, hole keys, wire/solder renderers and materials exist in 3–6 versions each; techniques used in the build guide (merging, instancing) are not reused by the editor. |
| Type safety | 4 | `strict`, 0 `any`, 84 casts in 24k lines; weakened at the Rust boundary (hand-mirrored types, JSON strings, 234-line hand-written validator). |
| Error handling | 4 | Errors logged and surfaced; swallowed catches are only storage/pointer-capture; Rust unwraps guarded. Minor: no `fsync` on save. |
| 3D performance | 1 | 15.5k draw calls/frame, 44 s substrate build, whole-scene React re-renders on camera moves, 10 ms per hover, a reload leak, continuous rendering. |
| Tests | 3 | 607 behavioural tests, domain 90 %+; but 0 % on all scene/UI code, no E2E, no routed reference project, no real KiCad fixture. |
| Rust quality | 3 | Clean crate split and APIs, guarded errors, tests pass; unformatted, dense hot loops, clone-heavy routing probes, polling watcher, no lockfile. |

---

## Architecture overview (Phase 0)

### A.1 Repository map [Fact]

| Path | What it is | Size (code lines, cloc) |
|---|---|---|
| `src/` | React 19 + TypeScript frontend (Vite 7) | 30,824 TS (287 files, ~116 of them tests), 2,615 CSS |
| `src/app/` | UI shell, zustand store, dialogs, preferences | `App.tsx` 4,179 lines, `store.ts` 2,344 lines |
| `src/viewport/` | react-three-fiber scene, board, wires, components, gizmos | `Wires.tsx` 1,285, `Workspace3D.tsx` 821 |
| `src/domain/` | Document types, geometry, validation, placement, KiCad sync, electrical graph | `document.ts` 492 |
| `src/domain/build-guide/` | Build guide planner, sequencing, animations, placement sheet | 33 files |
| `src/wiring/` | Wire model and pure wire-editing engine (extrude, cut, strip, collisions) | 28 files |
| `src/editor/`, `src/input/`, `src/cad-interaction/` | Small editor state machine, pointer drag helper, pick resolution | <200 lines each |
| `src/routing/` | Frontend side of the autorouter (request builder, result validation, panels) | 6 files |
| `src-tauri/src/` | Tauri 2 shell: commands, `.eddy` file codec, recovery, logging, KiCad import, model conversion | 6,594 Rust lines incl. routing-core |
| `src-tauri/src/kicad/` | KiCad CLI driver, footprint parser, library resolver, file watcher | 6 files |
| `src-tauri/src/assets/` | STEP/WRL → GLB conversion via KiCad CLI, cache | 4 files |
| `routing-core/` | Standalone Rust crate `protobo-routing` (the autorouter), only depends on serde | 4 files, ~2,600 lines |
| `benchmarks/botty-fisher/` | One KiCad benchmark project | |
| `scripts/` | Build/release/CI helper scripts and `node --test` checks | |
| `.github/workflows/` | `verify.yml` (self-hosted Linux Docker runner: `npm run verify:local`), `release.yml` (self-hosted Windows + macOS runners) | |
| `.github/runner/` | Dockerfile for the self-hosted Linux runner (node 24, webkit2gtk, rustup) | |

Entry points [Fact]:
- Frontend: `index.html` → `src/main.tsx:1-18` → `<App/>` (`src/app/App.tsx:1479`).
- Native: `src-tauri/src/main.rs:3` → `eddycraft_lib::run()` (`src-tauri/src/lib.rs:182-271`), which registers 34 Tauri commands (`lib.rs:234-268`).
- Autorouter: `routing-core/src/lib.rs:266` `pub fn solve(...)`, wrapped by `src-tauri/src/routing.rs:44-71`.

There is no `package-lock.json` in the repo [Fact]: `npm ci` fails, and every install resolves dependency ranges fresh. CI therefore is not reproducible.

### A.2 Actual stack [Fact]

From `package.json`: `three@^0.180`, `@react-three/fiber@^9.3`, `@react-three/drei@^10.7` (used: `OrbitControls`, `GizmoHelper`, `GizmoViewport`, `Html`, `Line`, `Billboard`, `Bounds`), `three-mesh-bvh@^0.9` (mesh collision), `zustand@^5` for state, `lucide-react` icons, `@tauri-apps/api` v2. No router, no form/query library, no CSS framework.

State: **two zustand stores**.
- `useEditor` (`src/app/store.ts`, 2,344 lines): one store holding the document, undo/redo history arrays of whole documents, every tool mode flag, selection, hover, the live drag gesture, notices and dialogs, and about 150 actions.
- `useModelAssets` (`src/viewport/model-assets.ts:28`): decoded GLB scenes per footprint.
- Plus a small loading-task registry (`src/app/loading-tasks.ts`) and lots of local `useState` in `App()` (73 `useState` calls in one function).

### A.3 Modules and data flow

```
               ┌──────────────────────────── React (src/app) ─────────────────────────────┐
 user input →  │ App.tsx (one 2,700-line component): menus, ribbon, tree, inspector,        │
               │ dialogs, keyboard, build-guide wizard, autorouter panel, camera commands  │
               └──────────────┬─────────────────────────────────┬─────────────────────────┘
                              │ useEditor(selector) / actions    │ props (≈25 props)
                              ▼                                  ▼
   ┌──────────── zustand useEditor (src/app/store.ts) ──┐   ┌── R3F <Canvas> (Workspace3D.tsx) ──┐
   │ document: ProjectDocument (plain JSON object)      │◀──│ Board, Wires, PlacedComponents,    │
   │ history/future: ProjectDocument[]  (snapshots)     │   │ gizmos; they read the store directly│
   │ tool, selection, hover, gesture, notices…          │   │ and call actions on pointer events  │
   └──────┬─────────────────────────────┬───────────────┘   └───────────────┬────────────────────┘
          │ calls pure functions         │                                   │ reads decoded GLBs
          ▼                              │                                   ▼
   src/domain, src/wiring/engine,       │                     useModelAssets (GLTFLoader cache)
   src/domain/build-guide (pure TS,     │                                   ▲
   tested at 90%+ line coverage)        │ invoke()                          │ invoke('read_cached_model')
                                        ▼                                   │
   ┌──────────────────────── Tauri commands (src-tauri/src/lib.rs) ─────────┴─────────┐
   │ save_project / load_project → project_file.rs: JSON string ⇄ serde_json::Value  │
   │   ⇄ MessagePack, header "EDDY"+ver+len+SHA-256 (.eddy)                           │
   │ recovery.rs (JSON snapshots in app data)  logging.rs (single app.log)            │
   │ kicad/* (kicad-cli subprocess, footprint parse, watcher)  assets/* (STEP→GLB)    │
   │ routing.rs → routing-core::solve (spawn_blocking, progress via events)           │
   └──────────────────────────────────────────────────────────────────────────────────┘
```

How data moves [Fact]:
1. **UI → state.** Components call store actions (`useEditor.getState().foo()` appears 94 times in `App.tsx`). Every edit replaces `document` immutably and pushes the old one onto `history` (whole-document snapshots: `pushDocument`, `store.ts:284-310`; edit sessions freeze copies of the history too, `store.ts:48-53`).
2. **State → 3D.** Viewport components subscribe to the store directly (11 components subscribe to the whole `state.document`, see finding F-PERF-3) and rebuild meshes from the document in `useMemo`.
3. **3D → state.** R3F pointer handlers call store actions (`setHoveredHole`, `updatePlacementGesture`, `setHoveredWireInsertion`). Hover is stored in the global store.
4. **State → Rust, save.** `App.tsx:285` runs `JSON.stringify(document)` and sends the string to `save_project`. Rust parses it into an untyped `serde_json::Value`, checks only `schemaVersion == 2` (`project_file.rs:19-24`), re-encodes it as MessagePack, prepends a 41-byte header with a SHA-256 of the payload, and writes temp-then-rename (`lib.rs:15-29`). Load reverses this, returns a JSON string, and TypeScript validates it with a hand-written type guard (`document.ts:259+`). **Rust never sees a typed project model.** All schema knowledge lives in TypeScript.
5. **Autorouter.** `src/routing/native-autorouter.ts` builds a typed `NativeRoutingRequest` (a hand-maintained TS mirror of `routing-core/src/types.rs`), calls `run_autorouter`, gets progress and candidate events, then **re-validates every returned wire in TypeScript** with `validateWireProposal` (`wiring/engine/collisions.ts`). The same wire-validity rules exist twice, in Rust (`routing-core/src/geometry.rs:179-300`) and TypeScript (`wiring/engine/collisions.ts`).
6. **KiCad.** `import_kicad_project` runs `kicad-cli`, parses footprints in Rust and returns a `KiCadImport` JSON that is stored *inside* the project document (`ProjectDocument.kicad`).
7. **Models.** `prepare_component_model` converts STEP/WRL to GLB in a cache. The frontend reads bytes with `read_cached_model` and parses them with `GLTFLoader`, cached per `cacheKey` in a module-level `Map` (`model-assets.ts:45-66`).

Documentation drift found during orientation [Fact]:
- `AGENTS.md` says "No autorouter in V1", but a full autorouter ships (`routing-core`, `RoutingPanels.tsx`).
- `AGENTS.md` describes the view-side toggle as a 3D HUD instrument in `CameraNormalGizmo.tsx`. That file is **not imported anywhere** (knip, and `grep -rn CameraNormalGizmo src` finds only the file itself). The live toggle is an HTML `<button>` in `App.tsx:3486-3500`.
- `AGENTS.md` refers to `.protobo` files. The code accepts only `.eddy` (`project_file.rs:11-17`) and rejects legacy JSON.

---

## 3. Metrics (Phase 1)

All numbers are **[Fact]**. Raw output: `audit/metrics/`.

### 3.1 Size

| Measure | Value |
|---|---|
| TypeScript code lines (cloc, incl. tests) | 30,824 in 287 files |
| Rust code lines (both crates) | 6,594 in 24 files |
| CSS | 2,615 lines in **one** file (`src/styles.css`, 2,808 lines) |
| Largest file | `src/app/App.tsx`, 4,179 lines / 225 KB |
| Largest function | `App()`, `App.tsx:1479-4177`, **2,699 lines**, with 73 `useState`, 35 `useEffect`, 35 `useCallback`, 18 `useMemo`, 16 `useRef` |
| Second-largest function | zustand store initializer `store.ts:337-2343`, **2,007 lines**, ~150 actions in one object literal |
| Components over 300 lines | 2 (`App` 2,699; `ProjectTree` 333). `SchematicViewer` (292) and `Inspector` (285) are just under. |
| Functions over 80 lines (non-test) | **60** (full list: `audit/metrics/functions-over-80.txt`) |
| Rust functions >100 lines (clippy `too_many_lines`) | 6: `routing-core/src/search.rs:534 route` (244), `lib.rs:266 solve` (168, very dense, several statements per line), `geometry.rs:269 valid_wire` (156), `search.rs:793 route_net` (149, 12 arguments), `search.rs:30 Grid::new` (111), `src-tauri/src/assets/mod.rs:418` (134) |
| rustfmt | Not applied. `cargo fmt --check` reports 330 diff hunks in `src-tauri` and 16 in `routing-core`. |

Top 20 functions by length (non-test):

| Lines | Location | Name |
|---|---|---|
| 2699 | `src/app/App.tsx:1479-4177` | `App` (component) |
| 2007 | `src/app/store.ts:337-2343` | store initializer |
| 333 | `src/app/App.tsx:581-913` | `ProjectTree` |
| 292 | `src/app/SchematicViewer.tsx:32-323` | `SchematicViewer` |
| 285 | `src/app/App.tsx:963-1247` | `Inspector` |
| 234 | `src/domain/document.ts:259-492` | `isProjectDocument` (hand-written validator) |
| 231 | `src/app/KiCadAssetSetup.tsx:46-276` | `KiCadAssetSetup` |
| 209 | `src/viewport/Workspace3D.tsx:613-821` | `Workspace3D` |
| 200 | `src/viewport/Wires.tsx:639-838` | `WireMesh` |
| 194 | `src/domain/build-guide/planner.ts:45-238` | `planBuild` |
| 192 | `src/viewport/Wires.tsx:842-1033` | `GizmoHandle` |
| 188 | `src/viewport/Wires.tsx:1097-1284` | `Wires` |
| 184 | `src/viewport/PlacementGizmos.tsx:28-211` | `PlacementGizmos` |
| 177 | `src/domain/place-all.ts:34-210` | `planPlaceAllSteps` |
| 175 | `src/viewport/PlacedComponents.tsx:146-320` | `PlacedComponents` |
| 162 | `src/viewport/WireSegmentGizmo.tsx:37-198` | `SegmentHandle` |
| 158 | `src/app/App.tsx:3102-3259` | `onKeyboard` (nested in `App`) |
| 142 | `src/viewport/Workspace3D.tsx:470-611` | `Scene` |
| 141 | `src/domain/build-guide/source.ts:26-166` | `deriveBuildSource` |
| 136 | `src/domain/electrical.ts:89-224` | `analyzeElectrical` |

### 3.2 Duplication (jscpd)

| Scope | Settings | Duplicated lines | % | Clones |
|---|---|---|---|---|
| `src/` incl. tests | min 6 lines / 60 tokens | 210 | 0.63 % | 26 |
| `src/` without tests | min 6 lines / 60 tokens | 85 | 0.35 % | 11 |
| Rust (both crates) | min 6 lines / 60 tokens | 30 | 0.43 % | 4 |
| Everything, sensitive | min 4 lines / 35 tokens, `--mode weak` | 934 | 2.31 % | 159 |

**Copy-paste at the text level is very low** [Fact]. For comparison, 5–10 % is common in hand-written apps. The 15 largest clone groups at the sensitive setting (`audit/metrics/jscpd-top.txt`) are mostly test setup. The production ones are:

| # | Lines/tokens | Copy A | Copy B | What it is |
|---|---|---|---|---|
| 1 | 7 / 123 | `src/viewport/Wires.tsx:151-157` | `Wires.tsx:171-177` | Same five pointer-handler props on two wire `<group>`s |
| 2 | 8 / 103 | `src/domain/board-replacement.ts:23-30` | `src/domain/geometry/board-frames.ts:49-56` | Board-local ↔ world quarter-turn rotation |
| 3 | 7 / 87 | `board-replacement.ts:24-30` | `board-frames.ts:40-46` | Same rotation, other direction |
| 4 | 6 / 85 | `board-replacement.ts:24-29` | `src/domain/placement-validation.ts:66-71` | Same rotation a third time |
| 5 | 13 / 99 | `src/app/store.ts:1187-1199` | `store.ts:1208-1220` | `rotateSelectedComponent` vs `flipSelectedComponent`: identical validate-then-commit body |
| 6 | 7 / 81 | `store.ts:552-558` | `store.ts:612-619` | Cut-wire result handling, single vs double cut |
| 7 | 6 / 80 | `store.ts:325-330` | `store.ts:639-649` | The list of ~20 transient tool/selection fields, written once as a reset and once as initial state |
| 8 | 5 / 77 | `src/viewport/Board.tsx:254-258` | `Board.tsx:259-263` | Top/bottom instanced matrix fill |
| 9 | 8 / 76 | `src-tauri/src/assets/mod.rs:572-579` | `assets/mod.rs:629-636` | Setup of `prepare_kicad_assets` vs `prepare_kicad_project_assets` (job lock, CLI detection) |
| 10 | 8 / 75 | `routing-core/src/lib.rs:606-613` | `lib.rs:684-691` | Test request builder (inside `#[cfg(test)]`) |
| 11–15 | | `edit-modes.test.ts`, `kicad-sync.test.ts`, `wire-insertion.test.ts` | | Test fixture setup |

The real duplication problem is **conceptual**: the same idea re-implemented in a different shape (section 5). jscpd cannot see that.

### 3.3 Dead code (knip)

| Kind | Count | Notes |
|---|---|---|
| Unused files | 2 reported, **1 real** | `src/viewport/CameraNormalGizmo.tsx` (112 lines) is not imported anywhere. `src-tauri/src/placement_print_macos.js` is a false positive; it is loaded with `include_str!` (`placement_print.rs:67`). |
| Unused exports | 24 | e.g. `wiring/engine/electrical.ts`: `candidateSolderTaps`, `candidateHoleTaps`, `validateInterWireSeparation`; `domain/board-assembly.ts`: `ensureBoardInstances`, `primaryDefinition` |
| Unused exported types | 15 | |
| Duplicate exports | 2 | `domain/geometry.ts` exports `DEFAULT_WIRE_DIAMETER_MM` and `VERTICAL_STEP_MM` as the same value; `wiring/engine/connections.ts` exports one function under two names |
| Rust dead code (rustc) | 4 items on Linux | `input_devices.rs:16,23,39` and `project_open.rs:12` are platform-gated (Windows/macOS only), so not truly dead. |

Dead code is small. The project does not suffer from abandoned parallel implementations in production code.

### 3.4 Dependency structure (madge)

- **Circular imports: 4** (`audit/metrics/madge-circular.txt`):
  `domain/document.ts ↔ domain/perfboard-library.ts`, `domain/document.ts ↔ wiring/model/wire.ts`, `build-guide/planner.ts ↔ build-guide/sequence.ts`, `planner.ts → sequence.ts → session.ts → planner.ts`. All are type-plus-constant cycles, harmless at runtime today but they show `document.ts` and `wire.ts` are not layered.
- **Fan-out (imports per file):** `App.tsx` **81**, `Workspace3D.tsx` 44, `store.ts` 33, `Wires.tsx` 31, `PlacedComponents.tsx` 18. Everything else ≤10.
- **Fan-in:** `domain/document.ts` 86, `domain/geometry.ts` 41, `domain/geometry/board-frames.ts` 27, `wiring/model/wire.ts` 26, `app/store.ts` 16.
- **God-modules [Judgement, backed by the numbers above]:** `App.tsx` (UI, keyboard, menus, build-guide wizard, autorouter orchestration, camera commands, file I/O) and `store.ts` (document, history, every tool's transient state, selection, hover, drag, notices). Both are change magnets: any feature touches them.
- **Layering violations** (`audit/metrics/madge-structure.txt`):
  - `src/domain` imports from `src/viewport`: `component-collisions.ts:4`, `diagnostics.ts:8`, `place-all.ts:8`, `mesh-collisions.ts:1,7` import `ModelRecord` (a type that holds `THREE.Group` scenes) and `mesh-collisions.ts` imports runtime functions from `viewport/model-pin-trimming.ts`. So "pure domain" depends on three.js scene objects.
  - 12 `src/viewport` files import `app/store.ts` directly. The viewport is not a pure function of props. It reads and writes the global store.

### 3.5 Type safety

| Check | Result |
|---|---|
| `tsc --noEmit` | **Pass**, 0 errors, 12.6 s |
| `strict` | **On** (`tsconfig.json`), plus `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `isolatedModules` |
| `any` (production / tests) | **0** / 4 |
| `as` casts, excluding `as const` (prod / tests) | 84 / 94, of which `as unknown as` 5 / 9 |
| Non-null `!` (prod / tests) | 149 / 257 |
| `@ts-ignore` / `@ts-expect-error` | 0 / 0 |
| `eslint-disable` | 1 |

Type safety is **good** [Judgement]. The weak point is the boundary: data from Rust arrives as JSON strings and is checked by a hand-written 234-line guard (`document.ts:259-492`), and the TS mirrors of Rust structs (`NativeRoutingRequest`, `KiCadImport`, `PhysicalFootprint`) are maintained by hand (see F-ARCH-4).

### 3.6 Lint

- **ESLint: not configured.** No ESLint config or dependency exists in the repo. I ran an **audit-only** baseline config (`audit/eslint.audit.config.mjs`: `@eslint/js` recommended, `typescript-eslint` recommended, `react-hooks` recommended). Result: 13 errors, 40 warnings (`audit/metrics/eslint-summary.txt`).

  | Rule | All | Prod |
  |---|---|---|
  | `react-hooks/exhaustive-deps` | 40 | 40 |
  | `no-case-declarations` | 5 | 5 |
  | `@typescript-eslint/no-explicit-any` | 4 | 0 |
  | `prefer-const` | 2 | 0 |
  | `no-control-regex` | 1 | 1 |
  | `@typescript-eslint/no-unused-vars` | 1 | 1 |
  | `react-hooks/rules-of-hooks` | **0** | 0 |

  The `exhaustive-deps` hits cluster in `Wires.tsx:338,886`, `ComponentSolder.tsx:39`, `PlacementDimensions.tsx:48`, `WireSegmentGizmo.tsx:59` (dependency lists built from tuple elements like `start[0],start[1]`), and six effects in `App.tsx` (2033, 2109, 2146, 2431, 2441, 2979).
- **Clippy, default lints:** `src-tauri` 12 warnings, `routing-core` 14 warnings (`audit/metrics/clippy-default-*.txt`): `too_many_arguments` (3, worst `route_net` with 12), `needless_borrow` (7 in `search.rs:742-751`), `no_effect` struct update (`kicad/mapping.rs:312`), "replacing text with itself" (`kicad/mapping.rs:460`).
- **Clippy `-W clippy::pedantic`:** `src-tauri` 139 warnings, `routing-core` 109 (`audit/metrics/clippy-tauri.log`, `clippy-routing.log`). By category:

  | Category | src-tauri | routing-core |
  |---|---|---|
  | Docs (`doc_markdown`, `missing_errors_doc`, `missing_panics_doc`) | ~45 | 0 |
  | Pass-by-value not consumed (`needless_pass_by_value`; Tauri command args are mostly forced to be owned) | 25 | 2 |
  | Numeric casts (`cast_precision_loss`, `cast_possible_truncation`, `cast_sign_loss`, `cast_possible_wrap`) | ~10 | **~48** |
  | Style (`semicolon_if_nothing_returned`, `uninlined_format_args`, `redundant_closure`, `push_str` chains) | ~20 | ~13 |
  | Complexity (`too_many_lines`, `too_many_arguments`) | 3 | 6 |
  | Naming (`many_single_char_names`) | 0 | 6 |
  | `must_use_candidate` | 5 | 3 |

  The routing-core cast warnings come from mixing `usize` grid indices with `f64` geometry, which is normal for a grid router and mostly benign at these sizes. Nothing alarming. The default-lint findings are cheap fixes.

### 3.7 Tests

| Suite | Result |
|---|---|
| Vitest (`npx vitest run`) | **116 files, 607 tests, all pass**, 12.3 s |
| `routing-core` (`cargo test --release`) | **18 pass**, 3.3 s |
| `src-tauri` (`cargo test`) | **48 pass** (after generating icons with `tauri icon`, see coverage log) |

Line coverage (Vitest v8, `audit/metrics/coverage-by-dir.txt`):

| Directory | Lines covered |
|---|---|
| `src/domain` | 92.6 % |
| `src/domain/build-guide` | 94.0 % |
| `src/wiring` | 90.4 % |
| `src/editor` | 96.7 % |
| `src/routing` | 47.8 % |
| `src/app` | 24.4 % (`App.tsx` 0 %, `store.ts` 82 %) |
| `src/viewport` | **13.7 %** (every `.tsx` scene component is 0 %) |
| **Total** | **40.7 % lines**, 81 % branches, 84 % functions |

The pure modules are well covered. The whole React/three.js layer (App, viewport components) has no test that renders it.

---

## 4. Findings

Severity scale: **Critical** (blocks the product goal or risks data), **High** (large measurable cost or structural blocker), **Medium**, **Low**.

| ID | Severity | Category | One line | Details |
|---|---|---|---|---|
| F-PERF-1 | Critical | 3D performance | 15,539 draw calls/frame; ~one geometry + material per mesh; 6,993 outline lines | §6.3 |
| F-PERF-2 | Critical | 3D performance | Drilled substrate = 44.5 s CPU, 800k triangles at 8,000 holes | §6.3 |
| F-ARCH-1 | High | Architecture | `App()` is a 2,699-line god-component | below |
| F-ARCH-2 | High | Architecture | One store for document, history, tools, hover, drag | below |
| F-PERF-3 | High | 3D performance | Camera orbit re-renders 47k components; no memoisation; fresh `[]` on clear | §6.3 |
| F-PERF-4 | High | 3D performance | Two full-document `JSON.stringify` per store write (10.4 ms per hover) | §6.3 |
| F-PERF-5 | High | 3D performance | Wire tubes 7.46 M triangles, hidden copper core drawn | §6.3 |
| F-PERF-6 | High | 3D performance | 6.5–13 ms raycast over 4,093 objects per pointer move | §6.3 |
| F-ARCH-3 | Medium | Architecture | Domain depends on three.js scene types | below |
| F-ARCH-4 | Medium | Architecture / bridge | Untyped command strings, hand-mirrored Rust types, JSON-string project transport | below |
| F-ARCH-5 | Medium | Reuse | Wire validity rules in both TS and Rust | below |
| F-ARCH-6 | Medium | Reuse | Board transforms and hole keys re-derived in many places | below |
| F-ARCH-7 | Medium | Reuse | Material switching and solder/wire renderers re-implemented | below |
| F-PERF-7 | Medium | 3D performance | +142 GPU geometries, +7.7 MB heap per reload | §6.3 |
| F-PERF-8 | Medium | 3D performance | Continuous rendering when idle | §6.3 |
| F-PERF-10 | Medium | Rust / background | KiCad watcher re-hashes the project folder every 900 ms | §6.3 |
| F-TEST-1 | Medium | Tests | No routed reference project, real-project round trip, KiCad fixture, or E2E | Phase 4 below |
| F-BUILD-1 | Medium | Build | `package-lock.json` and `src-tauri/Cargo.lock` not committed; `npm ci` fails | §3.7, §9 |
| F-ARCH-8 | Low | Docs | AGENTS.md contradicts the code (autorouter, HUD toggle, `.protobo`) | below |
| F-PERF-9 | Low | 3D performance | Camera buttons raise a blocking loading overlay | §6.3 |
| F-RUST-1 | Low | Rust | No `fsync` before rename on save; unformatted crates; clone-heavy routing probes | below |

### Phase 2: architecture and reuse

#### F-ARCH-1 · High · Architecture · `App()` is a 2,699-line god-component
- **Evidence [Fact]:** `src/app/App.tsx:1479-4177`. One function holds 73 `useState`, 35 `useEffect`, 35 `useCallback`, 18 `useMemo`, 16 `useRef`, a 158-line keyboard handler (`App.tsx:3102-3259`), the startup/open/save/import flows (`App.tsx:2600-2700`), the autorouter orchestration (`App.tsx:2190-2400`), the build-guide wizard state (from `App.tsx:1930`) and transport bar (`App.tsx:3667-3800`), camera commands and every dialog. It imports 81 modules. Line coverage 0 %.
- **Why it matters:** every state change inside `App` re-renders the whole shell; it subscribes to `state.document` (`App.tsx:1757`), so *every document edit* re-renders 2,700 lines of JSX and passes fresh props to the viewport. Nobody can test or reason about one feature in isolation. This is where agents have been adding code because there was nowhere else to put it.
- **Fix:** split by feature into self-contained containers that own their state: `BuildGuideController`, `RoutingController`, `DocumentLifecycle` (open/save/import/recovery as a hook + service module), `KeyboardShortcuts` (a command registry instead of a switch), `CameraCommands`. `App` should end up as layout only (<200 lines).

#### F-ARCH-2 · High · Architecture · One global store holds document, history, all tool state and hover
- **Evidence [Fact]:** `src/app/store.ts:72-228` declares `EditorState` with ~150 members; the initializer is one 2,007-line object literal (`store.ts:337-2343`). It mixes persistent data (`document`, `history`, `future`), per-tool modes (`wireCutMode`, `wireStripMode`, `wireBridgeMode`, `wireVertexMode`, `wireDeleteMode`, `stripFirst`, `bridgeFirst`, `wireCutFirst`), per-pointer hover (`hoveredHole`, set by `setHoveredHole` at `store.ts:731`; `hoveredWireInsertion`), drag gestures (`placementGesture`) and UI (`notice`, `shortcutOpen`). The list of transient fields is spelled out by hand at least twice (`store.ts:323-330` and `store.ts:638-650`; jscpd clone #7).
- **Why it matters:** (a) performance: every hover writes to the same store that 11 components read the whole document from, and the dirty-check selector runs on every write (F-PERF-1); (b) correctness: adding a tool means remembering to reset its fields in several hand-written lists; (c) it makes the undo model all-or-nothing whole-document snapshots.
- **Fix:** split into slices with separate stores or at least separate subscriptions: `documentStore` (document + history, the only thing undo touches), `toolStore` (active tool as a discriminated union `{kind:'wire-cut', first?}|{kind:'strip', first?}|…` instead of six booleans), `hoverStore` (transient, high-frequency, never read by heavy components), `uiStore`. Model each tool as a small state machine object (`src/editor/machine.ts` already started this and is well tested, 96.7 %).

#### F-ARCH-3 · Medium · Architecture · The "pure domain" depends on three.js scene objects
- **Evidence [Fact]:** `src/domain/mesh-collisions.ts:1,7`, `component-collisions.ts:4`, `diagnostics.ts:8`, `place-all.ts:8` import `ModelRecord` from `src/viewport/model-assets.ts:17-22`, whose `parts[].scene` is a `THREE.Group`. `mesh-collisions.ts:1` imports runtime functions from `viewport/model-pin-trimming.ts`.
- **Why it matters:** Place All and diagnostics cannot run without loaded three.js scenes, and cannot move to Rust or a worker.
- **Fix:** define a domain-level `ModelGeometry` (triangle buffers + transform) in `src/domain`, produced once by the viewport/model loader. Domain code consumes that.

#### F-ARCH-4 · Medium · Architecture · The Tauri bridge is untyped strings and hand-mirrored types
- **Evidence [Fact]:** 35 commands are called with string names via `invoke('name', {...})` from 8 files (17 call sites in `App.tsx`). No codegen (`tauri-specta`, `ts-rs`, `typeshare`) is used. Rust structs are re-typed by hand in TS: `routing-core/src/types.rs` ↔ `src/routing/native-autorouter.ts:10-38`; `src-tauri/src/kicad/footprint.rs:9-50` ↔ `src/domain/document.ts:72-101`; `kicad/mod.rs:13-30` ↔ `KiCadImport`. The project file crosses the bridge as a **JSON string**: TS `JSON.stringify` → Rust `serde_json::Value` → MessagePack (`project_file.rs:26-42`) and back. Rust only checks `schemaVersion == 2` (`project_file.rs:19-24`); all schema validation is the 234-line hand-written TS guard `isProjectDocument` (`document.ts:259-492`), which itself validates the board definition twice (once for `board`, once inline for each `boardInstances[].definition`).
- **Why it matters:** a renamed field in Rust silently becomes `undefined` in TS. The MessagePack layer gives a checksum and compactness but no typing, since it encodes an untyped JSON tree.
- **Fix:** generate TS types from Rust (`tauri-specta` gives typed command wrappers too). Replace `isProjectDocument` with one schema (zod/valibot, or a Rust `serde` model that both validates on load and generates the TS type). Validate a board definition with one function.

#### F-ARCH-5 · Medium · Reuse · Wire validity rules exist twice, in TypeScript and Rust
- **Evidence [Fact]:** `src/wiring/engine/collisions.ts` (`separatedAboveBridge` line 17, `validateConductorGeometry` 26, `validateBoardGeometry` 128, `validateComponentGeometry` 205, `validateWireProposal` 279) and `routing-core/src/geometry.rs` (`separated_above_bridge` 179, `wires_conflict` 196, `bare_segment_clear` 247, `valid_wire` 269). The frontend re-validates every autorouter candidate with the TS rules (`src/routing/native-autorouter.ts:130-244`).
- **Why it matters:** two implementations of the same physical rules will drift. Today the TS re-check is the safety net, which means a Rust/TS disagreement shows up as "router found N solutions, UI rejected them".
- **Fix [Judgement]:** make Rust the single source. Expose `validate_wire` as a Tauri command (it is cheap and not per-pointer-move) or compile `routing-core` to WASM for interactive use. Keep one shared fixture suite run against both until the TS copy is deleted.

#### F-ARCH-6 · Medium · Reuse · Board ↔ world transforms and hole identities are re-derived in many places
- **Evidence [Fact]:** quarter-turn rotation math is copied in `src/domain/board-replacement.ts:23-30`, `src/domain/geometry/board-frames.ts:40-56`, `src/domain/placement-validation.ts:66-71` (jscpd clones #2–#4). The effective-yaw expression `rotationDeg ?? rotationQuarterTurns*90` (+ board turns) is hand-written in `PlacementGizmos.tsx:51,88`, `component-group-transform.ts:55`, `component-board-transfer.ts:17`, `physical-placement.ts:15`. Hole keys are built ad hoc as strings in 14 places with three different formats (`'hole:'+board+':'+c+':'+r` in `electrical.ts:45` and `selection-resolver.ts:43`; `board+':'+c+':'+r` in `native-autorouter.ts:39,226`, `wiring/engine/electrical.ts:57,102,112`, `Wires.tsx:240,1111`; `c+':'+r` per-board in `PlacedComponents.tsx:168`, `ComponentSolder.tsx:114`, `component-collisions.ts:23`, `place-all.ts:128`). I checked the per-board ones: they are scoped inside a per-board map, so they are not bugs today.
- **Fix:** one `BoardFrame` module (`localToWorld`, `worldToLocal`, `effectiveYaw(placement, board)`) and one branded `HoleKey` type with `holeKey(boardId, hole)`. `board-frames.ts` is the natural home; make the other copies call it.

#### F-ARCH-7 · Medium · Reuse · Display-style switching and solder/wire rendering re-implemented per component
- **Evidence [Fact]:** the shaded/unshaded/wireframe/see-through material switch is written inline in `Board.tsx` (14 branches), `Wires.tsx` (13), `PhysicalComponent.tsx` (3), `ComponentSolder.tsx` (3), plus `display-material.ts`. Solder joints have three renderers: per-site meshes (`Wires.tsx:224-262 SolderedTerminations`), instanced (`Wires.tsx:574-627 StaticBuildGuideSolder`), and component-lead fillets (`ComponentSolder.tsx`). Wires have six: `WireSegment`, `ContinuousWireBody`, `StaticBuildGuideWires` (merged, 2 draw calls), `ExposedCopperSpan`, `FinishedWireSketch.tsx`, `BuildGuideWirePreparation.tsx`.
- **Why it matters:** fixes and performance work (instancing, merging) are applied to one copy and not the others. The build guide already uses merged/instanced renderers, while the editor path uses one mesh per segment (see section 6).
- **Fix:** one `useDisplayMaterial(style, role)` hook returning shared cached materials; one `SolderJoints` instanced renderer and one `WireBatch` renderer used by both editor and guide, with per-instance colour for selection/warnings.

#### F-ARCH-8 · Low · Architecture · Documentation contradicts the code
- **Evidence [Fact]:** `AGENTS.md` says "No autorouter in V1" (there is one), mandates a 3D HUD normal toggle in `CameraNormalGizmo.tsx` (that file is dead; the toggle is an HTML button at `App.tsx:3486-3500`), and refers to `.protobo` files (only `.eddy` loads). The benchmark projects in `benchmarks/botty-fisher/*.protobo` are plain JSON, which `load_project` rejects (`project_file.rs:45-47`), so the app cannot open its own benchmark.
- **Why it matters:** agents are told to "read AGENTS.md first". A 47 KB instruction file that disagrees with the code steers future work wrong.
- **Fix:** cut AGENTS.md to current invariants that are enforced by tests; move history to `docs/`.

#### Domain model separation [Judgement, backed by facts]
There **is** a real domain layer, and it is the best part of the codebase: `src/domain` (92.6 % covered), `src/wiring/engine` (90.4 %), `src/domain/build-guide` (94 %), `src/editor` (96.7 %). Document types are plain serialisable data; wire editing, placement validation, electrical graph, KiCad diffing and build-guide planning are pure functions with focused tests. The problems are at the edges: the store and `App.tsx` contain a lot of orchestration that belongs in domain commands (e.g. `rotateSelectedComponent`/`flipSelectedComponent` in `store.ts:1180-1220` duplicate validate-then-commit logic), and the domain imports three.js types (F-ARCH-3).

#### Error handling [Fact]
- Frontend: 15 empty or ignoring `catch` blocks, **all** around `localStorage` or pointer capture, which is legitimate. Native actions go through `runNative` (`App.tsx:2457-2464`) which logs and shows a notice. A global `unhandledrejection` handler logs to `app.log` (`app-logging.ts:49`). 57 `void promise()` call sites; the ones I traced (`saveAssembly`, `openAssembly`, `refreshKiCad`, `openRecentProject`) catch internally. **No swallowed user-visible errors found.**
- Rust: 18 `unwrap`/`expect` in non-test code. I checked each: the routing ones follow a successful lookup or a length check (`geometry.rs:276` checks `points.len() < 2` before `points[0]`/`last().unwrap()`), the GLB header ones follow a length check (`assets/convert.rs:72-74`). The only user-reachable panics are `Mutex::lock().unwrap()` in `src-tauri/src/routing.rs:17,26,96` (only on a poisoned lock after an earlier panic) and `child.stdin.take().expect` in `placement_print.rs:36` (stdin is always piped there). **Rust error handling is acceptable.**
- `save_project` writes temp + rename but does not `fsync` (`lib.rs:24-28`). A crash during save can leave a truncated file on some filesystems; the SHA-256 would detect it on load but the user's last good file would already be replaced. Low severity.

#### Rust crates [Fact unless marked]
- **Layout:** `routing-core` is a clean standalone crate (only `serde`, `serde_json`), so the autorouter **can be tested and benchmarked in isolation**: `solve(input, token, run_id, emit)` is a pure function with a cancellation token and a progress callback. 18 tests. There is no benchmark harness in the repo (no `benches/`, no criterion), and the TS "benchmark" test (`src/routing/compact-benchmark.test.ts`) only builds a request, it never calls the router. The audit added one outside the repo's crates (§6.5): it routes all 45 connections of the compact benchmark.
- **API design [Judgement]:** good shape (request in, ranked candidates out, events for progress, generation counter for cancel). Weak points: settings use stringly-typed enums (`settings.side == "both"`, `lib.rs:293,316`), `route_net` takes 12 arguments (`search.rs:793`), and `solve` packs a 168-line multithreaded loop into dense one-line statements (`lib.rs:315-430`), which is hard to review.
- **Allocation hot paths:** `SearchMemory` reuses stamped `distance/previous/stamp` buffers across searches (`search.rs:263-298`), which is the right design. But each route attempt clones the occupied wire list (`search.rs:469` `occupied.to_vec()` in `valid_bundle`, `search.rs:669` `q.occupied.to_vec()`, `lib.rs:363` `input.existing_wires.clone()` per iteration), and `Wire`/`Anchor` hold `String` ids, so each clone allocates per wire. With hundreds of existing wires this is O(wires) allocation per probe. Fix: pass `&[Wire]` plus a small "added" vector, or intern ids as `u32`.
- **Formatting:** neither crate is rustfmt-formatted (16 and 330 diff hunks).
- **Reproducibility:** `src-tauri/Cargo.lock` and `package-lock.json` are not committed (`.gitignore` does not exclude them; they are simply absent). Release builds resolve fresh dependency versions every time.

### F-TEST-1 · Medium · Tests · Phase 4: test quality

**Sample [Fact].** I took every 20th test across all 116 Vitest files (30 tests, list reproducible with `grep -rnE "^\s*(it|test)\('" src --include=*.test.ts* | awk 'NR%20==3'`) and read the bodies, plus about a dozen others in store, planner, router, KiCad sync and persistence.

| Verdict | Count of 30 | Examples |
|---|---|---|
| Asserts behaviour with concrete inputs and expected outputs | 24 | `component-collisions.test.ts:51` (shared hole across faces is reported and both parts flagged), `gizmo-movement.test.ts:9` (signed axis snapping), `snap-solver.test.ts:80` (cross-board transfer keeps world yaw), `kicad-sync.test.ts:129`, `pointer-controller.test.ts:22`, `store.test.ts:356` (flip + undo restores both sides) |
| Pins a constant or a list, so it fails on any change but proves little | 5 | `gizmos.test.ts:16` (`GIZMO_PIXELS.component === 112`), `context-actions.test.ts:7` (exact menu id list), `cad-axis-labels.test.ts`, `board-naming.test.ts:57`, `component-animation.test.ts:17` |
| Only executes code / snapshot | 1 / 0 | No snapshot tests exist anywhere (`toMatchSnapshot` 0 hits). 2,443 `expect(` calls in 116 files. |

**[Judgement]** The tests that exist are honest: they check results, not "it didn't throw". Test files are often named after delivery phases (`phase5.33-pliers.test.ts`, `phase7-joinery-store.test.ts`, 11 such files) rather than the module they cover, which makes it hard to see what a module's contract is.

**Critical paths without a meaningful test [Fact]:**

| Path | What exists | Gap |
|---|---|---|
| Autorouter correctness | `routing-core` 18 Rust tests: candidates pass `valid_wire`, bare-wire policy, terminal clearance, cancellation (`routing-core/src/lib.rs:450+`). TS tests build requests and re-validate candidates. | No test runs the router on the real benchmark (`compact-unrouted.protobo`, 45 connections) and asserts completion rate or that a known-routable board gets fully routed. No benchmark/timing harness. |
| `.eddy` save/load round trip and checksum | `project_file.rs` tests: tiny 5-field JSON round-trips, tamper/truncation/version rejection (`project_file.rs:65-106`). TS: `document-integrity.test.ts` round-trips `createDocument()` through `JSON.stringify`. | Nothing round-trips a **real** project (with KiCad import, footprints, wires, placements) through `encode → decode → isProjectDocument` and compares deep-equal. MessagePack-specific risks (integer vs float, `-0`, large ints, key order) are untested on real data. The TS↔Rust command boundary is never exercised. |
| KiCad import | `kicad/importer.rs` 4 tests on inline netlist strings; `mapping.rs` 7, `library_resolver.rs` 6, `footprint.rs` 2. | No `.kicad_sch`/`.kicad_pcb` fixture exists in the repo (`find . -name "*.kicad_*"` → none). The `kicad-cli` invocation path, the end-to-end import of a real project, and footprint parsing of real library files are untested. |
| Build-guide step generation | Good: `planner.test.ts` uses a real routed excerpt (`fixtures/target-assembly.json`, `target-wire-excerpt.json`) and checks ordering, twists, bridges and completion of the full target (`planner.test.ts:196`). | Covers one design. No property test ("every wire and component appears exactly once, dependencies respected") over generated boards. |
| 3D scene / React UI | None. Every `.tsx` in `src/viewport` and `App.tsx` is at 0 % line coverage. | No render test, no Playwright E2E. Nothing would catch "the board no longer renders" or a draw-call regression. |

**End-to-end test with a fully routed reference project: none [Fact].** The only full projects in the repo (`benchmarks/botty-fisher/board.protobo`, `compact-unrouted.protobo`) have **0 wires**, and they are legacy JSON that the app refuses to open. The routed build-guide fixtures are excerpts. The audit harness in `audit/perf/` (mocked IPC + Playwright) is a working starting point for an E2E smoke test.

---

## 5. Duplication map and unifying abstractions

Text-level copy-paste is low (0.35 % of production TS, section 3.2). The duplication is **conceptual**: the same idea implemented several times in different shapes. **[Fact]** for the copies listed; **[Judgement]** for the proposed abstraction.

| Concept | Copies (evidence) | Proposed single abstraction |
|---|---|---|
| **Board ↔ world frame** (quarter-turn rotation, board position) | `domain/geometry/board-frames.ts:40-56`, `domain/board-replacement.ts:23-30`, `domain/placement-validation.ts:66-71`, Rust `routing-core/src/geometry.rs:23-33` (`Board::xz`); effective yaw re-derived in `PlacementGizmos.tsx:51,88`, `component-group-transform.ts:55`, `component-board-transfer.ts:17`, `physical-placement.ts:15` | `BoardFrame` in `domain/geometry/board-frames.ts`: `localToWorld`, `worldToLocal`, `holeWorld`, `effectiveYaw(placement, board)`. All other copies call it. |
| **Hole identity** | 14 ad-hoc string keys in 3 formats (F-ARCH-6): `electrical.ts:45`, `selection-resolver.ts:43`, `native-autorouter.ts:39,226`, `wiring/engine/electrical.ts:57,102,112`, `Wires.tsx:240,1111`, `PlacedComponents.tsx:168`, `ComponentSolder.tsx:114`, `component-collisions.ts:23`, `place-all.ts:128`. Types: `BoardHole` (with transient `side`/`boardId`), `WireAnchor.hole`, Rust `Hole`/`Anchor`. | `type HoleKey = string & {__brand}` + `holeKey(boardId, hole)`; `BoardHole` without transient UI fields, and a separate `PickedHole = {hole, face}` for selection. |
| **Primary board definition** | `ProjectDocument.board` *and* `boardInstances[0].definition` (`document.ts:177-200`, `assemblyBoards` fallback `document.ts:38-41`); validated twice inline in `isProjectDocument` (`document.ts:270-330`); `validationDocument` rewrites `board` per placement (`store.ts:237-243`). | `boardInstances` only. Migrate `board` on load; delete the duplicate validation. |
| **Wire validity rules** | TS `wiring/engine/collisions.ts:17-367`; Rust `routing-core/src/geometry.rs:179-330` (F-ARCH-5). | Rust as the single implementation (command or WASM), with a shared fixture suite during the transition. |
| **Wire rendering** | `WireSegment` (`Wires.tsx:129-218`), `ContinuousWireBody` (`Wires.tsx:349-381`), `StaticBuildGuideWires` (`Wires.tsx:386-418`, merged), `ExposedCopperSpan` (`Wires.tsx:327-350`), `FinishedWireSketch.tsx`, `BuildGuideWirePreparation.tsx`. | One `WireBatch` renderer: builds merged geometry for all wires with per-vertex colour (selected/hover/warning are colour changes, not new meshes), used by editor and guide. Picking via a separate merged pick mesh or analytic segment distance. |
| **Solder joint rendering** | per-site meshes `SolderedTerminations` (`Wires.tsx:227-259`), instanced `StaticBuildGuideSolder` (`Wires.tsx:574-627`), per-lead `ComponentSolder.tsx:41-92`. | One instanced `SolderJoints` renderer fed by a domain list of joint sites (wire joints and component leads together). |
| **Display-style materials** | Inline switches in `Board.tsx` (14 branches), `Wires.tsx` (13), `PhysicalComponent.tsx` (3), `ComponentSolder.tsx` (3), `display-material.ts`. | `useDisplayMaterial(style, role)` returning cached shared materials per (style, role, colour). |
| **Model status / preparation** | `prepareProjectModels` vs `retryProjectModel` repeat the invoke-busy-retry, GLB decode loop and status derivation (`model-assets.ts:82-151` vs `163-202`). | `loadFootprintModel(footprint)` used by both. |
| **Component transform commands** | `rotateSelectedComponent` / `flipSelectedComponent` identical bodies (`store.ts:1180-1220`, jscpd #5); single vs group transforms in `component-group-transform.ts`. | One `applyPlacementTransform(doc, ids, op)` domain command returning `{document, validation}`; store only commits. |
| **Transient tool state reset** | Field list written out in `store.ts:323-330`, `store.ts:638-650`, `clearSelection` `store.ts:944-949`, `setDocument` `store.ts:2257-2266`. | Tool state as one discriminated-union field (`tool: {kind:'wire-cut', first}` …) so "reset" is one assignment. |
| **Rust ↔ TS types** | `routing-core/src/types.rs` ↔ `src/routing/native-autorouter.ts:10-38`; `kicad/footprint.rs:9-50` ↔ `document.ts:72-101`; `kicad/mod.rs` ↔ `KiCadImport`. | Generate TS from Rust (`tauri-specta` or `ts-rs`). |

Done well, for contrast: pointer dragging is already unified. `startPointerDrag` (`src/input/pointer-controller.ts`, 100 % covered) is used by `App.tsx:1669`, `Wires.tsx:952`, `PlacementGizmos.tsx:190` and `WireSegmentGizmo.tsx:104`.

Dialogs and panels [Fact]: there is no shared `Dialog`/`Modal` component. 14 files render their own `role="dialog"` markup (`App.tsx`, `ApplicationLogDialog`, `BoardLibraryDialog`, `ConfirmUnplaceDialog`, `DiscardChangesDialog`, `KiCadAssetSetup`, `KiCadSourceReviewDialog`, `MissingFootprintDialog`, `ModelPreviewModal`, `PlaceAllDialog`, `RecentProjectsDialog`, `SaveMergeReviewDialog`, `SettingsDialog`, `StartupDialog`), each with its own backdrop, header, footer and Escape handling. `CadSelect` is the one shared control. A `Dialog` primitive (backdrop, title, footer actions, focus trap, Escape/stacking rules) would remove that repetition. [Judgement]

---

## 6. 3D performance report (Phase 3)

### 6.1 Method [Fact]

- **Harness** (`audit/perf/`): `vite.harness.config.mjs` serves the real app with one injected module, `harness-entry.ts`, which mocks every Tauri command with `mockIPC`/`mockWindows` (project load, model preparation, GLB bytes, recovery, watcher, routing cache) and instruments the live renderer through R3F's exported `_roots`. Nothing in `src/` was changed. Projects are opened through the app's real path (`eddycraft:open-project` event → `openRecentProject` → `load_project` → `setDocument`).
- **Fixture** (`audit/perf/generate-project.ts`, output `fixtures/large-board.json`): the real Botty Fisher KiCad import tiled 3×3 onto a 100×80-hole board: **8,000 holes, 99 placed parts (7 footprints), 360 wires (683 segments) on the solder side, 976 KB document** (664 KB of which is the schematic SVG that the project embeds). Wires join the real pin holes of each net, found with the app's own `analyzeElectrical`. Component GLBs are synthetic (body + cap + one cylinder per pin, metres like KiCad exports, ~1–3k triangles per part), which is **lighter** than real tessellated STEP models.
- **Runner** (`run.mjs`): Playwright + headless Chromium (SwiftShader WebGL). Pass A without instrumentation for CPU/heap; pass B with a DevTools-style React commit hook (counts components whose render function ran, using the `PerformedWork` flag and skipping bailed-out subtrees). Main-thread time comes from CDP `Performance.getMetrics` (`ScriptDuration`, `TaskDuration`); heap from `Runtime.getHeapUsage` after forced GC.
- **Micro** (`micro.mjs`): GPU-independent costs: the raycast R3F performs per pointer move, one hover store update, `JSON.stringify(document)`.
- **Substrate** (`substrate-cost.mjs`): builds the board substrate exactly as `Board.tsx:30-66` does, in Node, at five board sizes.
- **What is not meaningful here:** frame rate and wall-clock interaction times (SwiftShader renders one frame of this scene in ~2 s, and Playwright waits for frames). They are recorded but not used for conclusions. Counts and CPU time are used.

Raw data: `audit/perf/results/pass-A.json`, `pass-B.json`, `micro.json`, `substrate-cost.jsonl`, `summary.md`.

### 6.2 Measurements [Fact]

**Scene after loading the large board:**

| Metric | Value |
|---|---|
| Draw calls per frame | **15,539** |
| Triangles per frame | **11,183,154** |
| JS time inside `gl.render()` per frame | 147.6 ms (software GL; see 6.4 for what transfers to real hardware) |
| Scene objects / meshes / groups | 28,815 / 15,696 / 12,986 |
| `InstancedMesh` | 7 (33,581 instances) |
| Unique geometries / unique materials | **14,483 / 14,509** (about one of each per mesh) |
| Geometries / textures / programs held by the renderer | 13,981 / 103 / 17 |
| Meshes with opacity ≈ 0 that are still drawn | 2,224 |
| Interactive objects R3F raycasts on every pointer move | 4,093 objects (incl. 16,000 instanced hole targets) |
| JS heap after GC: empty app → large board loaded | 20.9 MB → **421.3 MB** |

**Where the draw calls and triangles come from** (mesh count ≈ draw calls):

| Geometry type | Meshes | Triangles | Source in code |
|---|---|---|---|
| `LineGeometry` (drei `<Line>`) | **6,993** | 41,958 | Footprint outlines: every outline drawn as two `<Line>`s per face (`BacksideFootprint.tsx:172-176`), plus Fab/Courtyard graphics (`PhysicalComponent.tsx:160`) |
| `CylinderGeometry` | 3,131 | 150,288 | Per-segment wire hit proxies (1,403 of them invisible, `Wires.tsx:186-193`), straight copper leads (`wire-tube-clean.ts:76`), component leads (`ComponentSolder.tsx:41-45`) |
| `BufferGeometry` (GLB) | 1,300 | 182,288 | Component models: a deep clone per placement, one draw per GLB mesh (`PhysicalComponent.tsx:29-49`) |
| `TubeGeometry` | 1,006 | **7,460,416** | Wire bodies: copper core tube + insulation sleeve tube per wire at 32 radial segments and up to 480 tubular segments (`wire-tube-clean.ts:10,105-121`). The core is drawn in full even where the sleeve hides it. |
| `SphereGeometry` | 900 | 411,840 | Wire elbows (`wire-tube-clean.ts:83`) and component solder fillets, 2 per lead (`ComponentSolder.tsx:83-92`) |
| `RingGeometry` / `CircleGeometry` | 720 / 720 | 46,080 / 23,040 | Sleeve rims and copper caps, 2 each per wire (`wire-tube-clean.ts:68,71`) |
| `BoxGeometry` (all invisible) | 720 | 8,640 | Wire endpoint pick targets (`Wires.tsx:263+`) |
| `ExtrudeGeometry` | 1 | **800,012** | Board substrate with 8,000 holes cut into it (`Board.tsx:30-66`) |
| Instanced cylinders / rings / spheres | 7 meshes | 2,143,104 | Hole hit targets (16,000, drawn at opacity 0.001), copper pads (16,000), wire solder joints |

**Scenarios, pass A (CPU) and pass B (React):**

| Scenario | Main-thread script ms (A) | Store updates (A) | React component renders (B) | Top re-rendered components (B) |
|---|---|---|---|---|
| Load large board | **58,816** | 1 | 170,789 | `Line` 64,791, `SolderSurface` 20,412, `LeadSegment` 15,552, `WireSegment` 12,627 |
| Idle 3 s | 472 (4 frames) | 0 | 0 | |
| Orbit, middle drag, 24 moves | 9,666 | 8 | **47,302** | `WireSegment` 12,639, `Line` 7,137, `WireVertex` 6,487, `WireMesh` 3,243, `ContinuousWireBody` 3,243 |
| Pointer sweep, Select tool, 62 moves | 11,814 | 0 | 2,573 | `SolderSurface` 896, `LeadSegment` 692, `Line` 392 (component hover state) |
| Pointer sweep after `W` key, 62 moves | 13,178 | 0 | 2,848 | same (the `W` key did not enter Wiring with nothing selected; see micro run) |
| Toggle underside view ×4 | 26,997 | 0 | **143,073** (~35,800 per toggle) | `Line` 55,944, `SolderSurface` 18,144, `WireSegment` 11,224, `TreeToggle` 3,992 |
| Reload large ↔ small ×10 | 667,327 | 20 | 419,086 for 2 cycles | |
| Build guide (micro run) | ~19,000 to open the tab | – | not profiled | Stepping past the review screen was not achieved in the time available; only "Mark the board" was exercised. |

**Micro measurements (GPU-independent):**

| Measure | Value |
|---|---|
| R3F raycast per pointer move (`intersectObjects` over its interaction list) | **6.5–13.1 ms** (two runs) |
| `JSON.stringify(document)` (976 KB) | 2.9–12.2 ms (three runs) |
| One `setHoveredHole` store update, synchronous listener time (median of 10) | **10.4–10.7 ms** (two runs) |
| Opening the Build Guide tab on the large board (incl. terms + "Mark the board") | **~19 s** main-thread script; the guide scene itself then renders only 14 draw calls / 1.57 M triangles |
| Board substrate build, 806 / 1,925 / 3,600 / 8,000 / 10,000 holes | 0.8 s / 2.5 s / 8.9 s / **44.5 s** / 80.2 s; 80k → 1.0 M triangles |

**Leak check, reload loop (pass A, after each large load, after GC):**

| Cycle | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| JS heap MB | 442.6 | 449.9 | 458.0 | 462.7 | 473.6 | 478.4 | 489.1 | 496.4 | 504.3 | 512.1 |
| Renderer geometries | 14,369 | 14,511 | 14,653 | 14,795 | 14,937 | 15,079 | 15,221 | 15,363 | 15,505 | 15,647 |

Textures stay at 105. **Heap grows ~7.7 MB and the renderer keeps +142 geometries per cycle, linearly.** That is a leak.

### 6.3 Ranked causes and fixes

Ranked by measured cost. Each finding is also in section 4's ID scheme.

#### F-PERF-1 · Critical · Draw-call explosion: one mesh, geometry and material per tiny thing
- **Evidence [Fact]:** 15,539 draw calls per frame, 14,483 unique geometries, 14,509 unique materials for 99 parts and 360 wires (6.2). 45 % of all draw calls are footprint outline lines (6,993). Each wire is ~8 separate meshes (`wire-tube-clean.ts:90-140`) plus one hit cylinder per segment (`Wires.tsx:186-193`). Component solder and leads are a mesh per lead (`ComponentSolder.tsx`), while wire solder is already instanced (`Wires.tsx:574-627`) and the build guide already merges wires into 2 draw calls (`Wires.tsx:386-418`). So the team has the right techniques; the editor path does not use them.
- **Why it matters [Judgement, see 6.4]:** three.js submits draw calls on the main thread. At ~15k calls, the CPU cost of `gl.render` alone exceeds a 16 ms frame budget on any desktop CPU, before React, raycasting or the GPU do anything.
- **Fix (ordered by payoff):**
  1. Footprint outlines: build **one** `LineSegments` (or `LineSegments2`) per component face, or bake the outlines into the footprint texture that `BacksideFootprint` already renders (`BacksideFootprint.tsx:27-96`). 6,993 → ~200 draws.
  2. Hit proxies must not render: set `visible={false}` on invisible pick meshes or move them to a separate layer that the raycaster tests but the camera does not render. Removes ~2,200 draws and the 16,000-instance hole hit cylinders (818k triangles).
  3. Wires: merge each wire's parts into one `BufferGeometry` with vertex colours (as `StaticBuildGuideWires` already does), and batch all non-selected wires into one or two meshes; draw the selected/hovered wire separately.
  4. Instance component leads, fillets and pads per board (one `InstancedMesh` each), like wire solder.
  5. Components: share materials across clones (they already share geometry); for repeated footprints, use `InstancedMesh` or `BatchedMesh` per GLB mesh.
  **Expected:** from ~15,500 to well under 1,000 draw calls for this board.

#### F-PERF-2 · Critical · The drilled board substrate is a 44-second, 800k-triangle CSG triangulation
- **Evidence [Fact]:** `Board.tsx:30-66` cuts every hole into one `THREE.Shape` and calls `ExtrudeGeometry` (earcut). Measured: 0.8 s for 806 holes, 2.5 s for the 10×15 cm board (1,925 holes), **44.5 s and 800k triangles for 8,000 holes**, 80 s for the 100×100 maximum. Cost grows faster than linearly. It runs on the main thread during load (load-large: 58.8 s of script), and again for any new `BoardDefinition` object (the `WeakMap` cache at `Board.tsx:19-21` is keyed by object identity, so every project open and every board edit rebuilds it).
- **Fix:** draw the substrate as a plain box (12 triangles) and draw holes as instanced short open cylinders (hole walls) plus the existing dark `HoleDots` discs (`Board.tsx:231-264` already implements an instanced hole look for the simplified mode). Or use a single fragment shader that discards inside the hole radius on the top and bottom faces. Either is O(holes) and instanced. **Expected:** load time for this board drops by ~45 s of CPU; −800k triangles per frame.

#### F-PERF-3 · High · React re-renders the whole scene for camera moves, toggles and unrelated store writes
- **Evidence [Fact]:** orbiting the camera (24 moves) caused 47,302 component renders; each view-side toggle ~35,800. No list component in the editor path is memoised: `WireMesh` (`Wires.tsx:639`) receives the whole `project` as a prop and is rendered by `Wires` (`Wires.tsx:1214-1227`) for every wire on every `Wires` render. `Wires` subscribes to 20+ store fields including `hoveredHole` (`Wires.tsx:1136`). 11 components subscribe to the whole `state.document` (`Workspace3D.tsx:320,380,411,478,730`, `Wires.tsx:1101`, `PlacedComponents.tsx:159`, `BoardsScene.tsx:146`, `ElectricalOverlay.tsx:86`, `DiagnosticsStatusBar.tsx:13`, `ElectricalInspector.tsx:9`), as does `App()` itself. `Scene` is re-rendered with a new inline `onViewportReady` closure on every `Workspace3D` render (`Workspace3D.tsx:809`). `clearSelection` writes fresh `[]` arrays every time, even when nothing is selected (`store.ts:940-950`), so every subscriber to `selectedWireSegmentIndices`/`selectedWireVertexIndices` (each `WireMesh`, `Wires.tsx:655-659`) re-renders. [Judgement] The 8 store writes during the orbit drag are most likely this: a pointer-up that R3F reports as "missed" calls `clearSelection` (`Workspace3D.tsx:802`).
- **Fix:** `React.memo` on `WireMesh`, `WireSegment`, `PlacedModel`, `BacksideFootprint`, solder components, with primitive props (pass `color`, `netId`, not `project`). Return the same empty-array constant from `clearSelection`/`selectTarget` when already empty, or use `useShallow`. Move high-frequency transient state (hover, gesture candidate) to a separate store that only the overlay components read. Subscribe to slices (`s.document.wires`) instead of the whole document.

#### F-PERF-4 · High · Every store write pays two full-document `JSON.stringify` calls
- **Evidence [Fact]:** `isDocumentDirty` stringifies the whole document (`store.ts:66-68`) and is used as a zustand **selector** in `WindowChrome.tsx:17` and `DiagnosticsStatusBar.tsx:14`. Zustand runs every selector on every `set`, so each hover, selection or tool change stringifies the 976 KB document twice (2.9–12.2 ms each). Measured: one `setHoveredHole` costs **10.4 ms** synchronously. `discard-confirmation.ts:6` and `store.ts:382,401` do the same comparison on session exit.
- **Fix:** keep a `revision` counter on the document (increment in `pushDocument`) and `savedRevision`; dirty = `revision !== savedRevision`. If undo-to-clean must stay exact, compare object identity against the saved document reference (`document === savedDocument`), since edits are immutable. Cost becomes O(1).

#### F-PERF-5 · High · Wire tubes are over-tessellated and partly hidden
- **Evidence [Fact]:** 7.46 M of the 11.2 M triangles per frame are wire tubes. `RADIAL=32` (`wire-tube-clean.ts:10`), up to 480 tubular segments at 3.2 per mm (`wire-tube-clean.ts:105`), and the insulated copper core tube is generated for the full length even though the sleeve covers it (`wire-tube-clean.ts:106-108` vs `118-121`). A 0.54 mm wire is a few pixels wide at normal zoom. [Judgement] These buffers (position, normal, uv, colour) are also most of the 400 MB heap after load.
- **Fix:** 8 radial segments for insulated wire, tubular segments only at bends (straight runs need 1 segment), generate the core only where exposed. **Expected:** ≥ 10× fewer wire triangles.

#### F-PERF-6 · High · Pointer moves raycast thousands of objects
- **Evidence [Fact]:** R3F's interaction list holds 4,093 objects including two 8,000-instance hole hit meshes (`Board.tsx:322-339`); `InstancedMesh.raycast` tests every instance. One raycast costs **6.5–13.1 ms** of CPU per pointer move (two runs). Hit targets are separate meshes per wire segment (683) and per wire endpoint (720).
- **Fix:** replace the per-hole instanced raycast with arithmetic: intersect the ray with the board top/bottom planes (`domain/geometry/board-projector.ts` already does this) and round to the nearest hole. Keep R3F raycasting for wires/components only, and give those a BVH (`three-mesh-bvh` is already a dependency) or a single merged pick mesh per wire layer.

#### F-PERF-7 · Medium · Geometry and heap leak on every project reload
- **Evidence [Fact]:** +142 renderer geometries and ~+7.7 MB heap (after GC) per large↔small reload cycle, linearly over 10 cycles (6.2). Known contributors in code: the substrate geometry is never disposed by design (`dispose={null}` + `WeakMap` cache, `Board.tsx:19-21,73`), and `clearModelResources` drops decoded GLB scenes without calling `dispose()` on their geometries/materials (`model-assets.ts:153-158`). I did not attribute all 142 per cycle.
- **Fix:** an explicit resource owner per project: on project close, dispose the substrate cache entries, decoded GLBs, and featureEdge caches; assert in the harness that `renderer.info.memory.geometries` returns to its baseline after a reload.

#### F-PERF-8 · Medium · The canvas renders continuously, even when idle
- **Evidence [Fact]:** `<Canvas>` has no `frameloop` prop (`Workspace3D.tsx:788-810`), so R3F renders every animation frame. Idle 3 s: 4 frames, 472 ms script, all draw calls every frame. The code already calls `invalidate()` in many places as if it were on-demand.
- **Fix:** `frameloop="demand"`, and call `invalidate()` from the few `useFrame` animations (airwire dash, pulses, build-guide playback) while they run. On real hardware this removes idle GPU/CPU load completely.

#### F-PERF-9 · Low · View-side toggle and camera presets raise a blocking loading overlay
- **Evidence [Fact]:** `viewportEpoch` includes `cameraCommand.revision` and `viewSide` (`Workspace3D.tsx:737`), and every epoch change starts a `blocking: true` "Preparing 3D viewport" task (`Workspace3D.tsx:741-748`) until two frames render. On a slow frame this shows as a blur flash on every camera button.
- **Fix:** key the readiness gate on project identity and canvas remount only.

#### F-PERF-10 · Medium · Background KiCad "watcher" re-reads the project folder every 900 ms
- **Evidence [Fact, static; not measured here]:** `src-tauri/src/kicad/watch.rs:101-127` loops every 900 ms and calls `fingerprint` (`watch.rs:57-84`), which walks the KiCad project directory up to 6 levels and 5,000 files (`watch.rs:37-55`) and **reads and SHA-256-hashes the full contents** of every `.kicad_*`, STEP, WRL, GLB and OBJ file up to 16 MB, for the whole session.
- **Why it matters:** a project folder with a local 3D library (tens or hundreds of MB of STEP files) is re-read every second, competing with the UI for CPU and disk, and draining laptop batteries.
- **Fix:** use the `notify` crate (file-system events), or compare size+mtime first and hash only files whose metadata changed.

### 6.5 Autorouter benchmark (standalone) [Fact]

To check that `routing-core` can be benchmarked on its own, `audit/routing-bench/` builds the **real** request for `benchmarks/botty-fisher/compact-unrouted.protobo` with the app's own `buildNativeRequest` (`make-request.ts`; 25 nets, 45 connections, default settings, both sides, 4 levels) and runs `protobo_routing::solve` from a 40-line Rust binary, with no Tauri. Component 3D obstacles are empty because no models are loaded outside the app.

| Budget | Wall time | Best candidate | Candidates | Expanded nodes | Route probes | Rip-ups |
|---|---|---|---|---|---|---|
| 10 s | 10.0 s | **45/45 connected**, 0 unrouted, 138 bends, 1,507 mm, 2 sides | 10 | 18.7 M | 12,430 | 9,373 |
| 30 s | 30.0 s | **45/45 connected**, 211 bends, 1,748 mm, 1 side | 10 | 59.9 M | 38,778 | 30,018 |

(4 cores in this container.) The router finds complete solutions and always runs to the full budget (it is an anytime search collecting alternatives), so the user waits the whole budget even when a complete route was found early. [Judgement] An early-exit option ("stop when N complete candidates exist") would make the common case faster. Raw output: `audit/metrics/routing-bench.jsonl`.

### 6.4 What transfers to a real GPU [Judgement]

- The **CPU-side** numbers transfer: substrate triangulation (44.5 s), whole-document stringify per store write (10.4 ms per hover), raycasting (6.5–13 ms per move), React re-rendering tens of thousands of components per camera move, and three.js issuing 15,500 draw calls per frame. A modern desktop CPU might be 2–4× faster than this container, which still leaves each of these at or above a 16 ms frame budget on this board.
- The **GPU-side** numbers (11 M triangles) would be fine on a discrete GPU and heavy on integrated graphics.
- Conclusion: on this board the bottleneck is **the code's CPU work per frame and per interaction**, not the webview. Section 7 says what would change that.

---

## 7. Tauri verdict (provisional, Phase 5)

**Verdict [Judgement]: the evidence points at the code, not at the Tauri shell. Stay on Tauri. Do not rewrite.** This is provisional until the owner runs `audit/perf/LOCAL_CHECK.md`.

Why:
1. The costs measured in section 6 happen **before anything reaches the webview's compositor**: 44.5 s of earcut triangulation for the board, 10.4 ms of `JSON.stringify` per hover, 6.5–13 ms of raycasting per pointer move, ~35,000 React component renders per view toggle, and three.js preparing 15,500 draw calls per frame. Each of these would cost the same in Electron (same V8, same three.js) and would still need rewriting in a native engine.
2. The renderer's draw-call count is 15–50× what this scene needs (section 6.3). Fixing that is a few weeks of focused work in the existing code. Every fix is local to `src/viewport` and the store.
3. The non-UI core is already in Rust (`routing-core`, KiCad import, file format), so a native rewrite would mostly redo the editor UI, which is the part with the least test coverage and the most domain behaviour.

| Option | Expected performance gain | Rewrite cost | Risk |
|---|---|---|---|
| **Stay on Tauri, fix the code** (roadmap M1–M4) | Large. Removing F-PERF-1…6 should cut per-frame CPU by an order of magnitude and load time by ~45 s on this board. | 3–6 weeks for M1–M4 | Low. Incremental, each step measurable with the harness. |
| Move to Electron | ~None for this problem: same V8 + WebGL + three.js. Chromium's GPU process can be more predictable than WebView2 on some drivers; that only matters if LOCAL_CHECK shows Tauri-only lag. | 1–2 weeks to port the shell (commands, menus, file association, single instance, dialogs, updater) | Low–medium. Bigger installer (~+100 MB), still carries all the code problems. |
| Native Rust (wgpu + egui, or bevy) | Potentially highest ceiling, but only after re-solving the same batching/instancing problems in a new engine. | Many months: rewrite of ~31k TS lines of UI, editor, build-guide animation and 3D interaction, with 0 % UI test coverage to check parity | High. Long feature freeze, regression risk across every editor invariant in `AGENTS.md`. |

**What would change the verdict:**
- If LOCAL_CHECK shows the **same scene runs clearly faster in plain Chrome than in the Tauri window** (say ≥1.5× FPS) on the owner's machine, WebView2 or its GPU selection is part of the problem. First check the reported WebGL renderer string: if Tauri reports "Microsoft Basic Render Driver"/"SwiftShader", fix GPU selection (hybrid-graphics laptops often hand WebView2 the integrated GPU) before considering Electron.
- If, **after** M1–M3 bring draw calls under ~1,000 and per-interaction CPU under a few ms, Tauri still lags while Chrome does not, then Electron becomes worth evaluating. A native rewrite is not justified by anything measured here.

---

## 8. Refactor roadmap

Ordered: quick wins first, then structural work. Every milestone has a measurable gate using the harness in `audit/perf/` (extend `run.mjs` with assertions) or the test suite. Effort estimates are **[Judgement]** for one developer familiar with the code.

### M0 · Guard rails (1–2 days, risk: none)
- **Scope:** commit `package-lock.json` and `src-tauri/Cargo.lock`; add the audit ESLint config (or a stricter one) to CI; run `cargo fmt` on both crates; turn `audit/perf/run.mjs` into a CI-runnable smoke test with a reduced fixture that asserts counts (draw calls, scene objects, React renders on orbit, geometries after reload).
- **Files:** `package.json`, `.github/workflows/verify.yml`, `audit/perf/*` → `e2e/perf/*`.
- **Gate:** `npm ci` works; CI fails if draw calls on the fixture rise above the current baseline.

### M1 · Quick wins in the render loop (3–5 days, risk: low)
- **Scope:** F-PERF-4 (dirty flag by revision/identity instead of `JSON.stringify`); F-PERF-3 part 1 (`React.memo` on `WireMesh`, `WireSegment`, `PlacedModel`, `BacksideFootprint`, `ComponentSolder`; stable empty arrays in `clearSelection`/`selectTarget`; stable callbacks into `Scene`); F-PERF-8 (`frameloop="demand"` + `invalidate()` in animations); F-PERF-1 part 2 (invisible pick meshes `visible={false}`/layer); F-PERF-9 (readiness gate keyed on project only); F-PERF-5 (8 radial segments, no hidden copper core).
- **Files:** `src/app/store.ts`, `src/app/WindowChrome.tsx`, `src/app/DiagnosticsStatusBar.tsx`, `src/editor/selection.ts`, `src/viewport/Wires.tsx`, `src/viewport/wire-tube-clean.ts`, `src/viewport/PlacedComponents.tsx`, `src/viewport/Workspace3D.tsx`, `src/viewport/Board.tsx`.
- **Gate (large fixture):** one hover update < 1 ms sync; orbit drag causes **0** React component renders; draw calls < 13,000; wire triangles < 1 M; idle renders 0 frames per second when nothing changes. Native visual check by the owner that wires, solder and selection still look the same.

### M2 · Board substrate and picking (3–5 days, risk: medium)
- **Scope:** F-PERF-2 (box substrate + instanced hole walls / shader holes, reusing `HoleDots`); F-PERF-6 (analytic hole picking from the ray-plane hit via `board-projector.ts`, removing the two 8,000-instance hit meshes from R3F raycasting; BVH for remaining pick meshes); dispose-on-close for substrate/model caches (F-PERF-7).
- **Files:** `src/viewport/Board.tsx`, `src/viewport/Workspace3D.tsx`, `src/cad-interaction/*`, `src/viewport/model-assets.ts`.
- **Gate:** large fixture loads with < 2 s of substrate CPU (from 44.5 s); raycast per pointer move < 1 ms; 10 reload cycles leave renderer geometries and post-GC heap flat (±1 %); all hole-picking tests plus the AGENTS.md picking invariants (near face wins, underside clicks) still pass, verified natively by the owner.

### M3 · Batched rendering for wires, solder, footprints, components (1–2 weeks, risk: medium)
- **Scope:** F-PERF-1 parts 1, 3, 4, 5 and F-ARCH-7: one `WireBatch` (merged, per-vertex colour, selection as colour), one instanced `SolderJoints`, one `LineSegments` per footprint face (or outlines baked into the existing texture), shared display materials via `useDisplayMaterial`, instanced or batched GLB parts for repeated footprints. Editor and build guide use the same renderers.
- **Files:** `src/viewport/Wires.tsx` (split into `wires/WireBatch.tsx`, `wires/WirePick.tsx`, `wires/WireGizmos.tsx`), `src/viewport/ComponentSolder.tsx`, `src/viewport/BacksideFootprint.tsx`, `src/viewport/PhysicalComponent.tsx`, `src/viewport/display-material.ts`.
- **Gate:** large fixture < 1,000 draw calls per frame, < 2,000 scene objects, unique materials < 100; build-guide animation frames visually unchanged (owner check at t=0, mid, t=1 as AGENTS.md requires).

### M4 · Store and App decomposition (2–3 weeks, risk: medium-high, do in slices)
- **Scope:** F-ARCH-1, F-ARCH-2. Split the store into `document` (+history), `tool` (discriminated union), `hover/gesture` (transient), `ui`. Extract `BuildGuideController`, `RoutingController`, `DocumentLifecycle`, `KeyboardShortcuts` (command registry), `CameraCommands` out of `App()`. Move validate-then-commit logic (rotate/flip/etc.) into domain commands.
- **Files:** `src/app/App.tsx`, `src/app/store.ts`, new `src/app/controllers/*`, `src/domain/commands/*`.
- **Gate:** `App.tsx` < 400 lines, no function > 150 lines in `src/app`; the existing 607 tests pass unchanged in behaviour; new component tests for each extracted controller (Testing Library); no change in the harness counts.

### M5 · One source of truth across the bridge (1–2 weeks, risk: medium)
- **Scope:** F-ARCH-4, F-ARCH-5, F-ARCH-6. Generate TS types for commands and Rust structs; replace `isProjectDocument` with one schema; drop the legacy `board` field in favour of `boardInstances` (with load-time migration); `BoardFrame` and `HoleKey` modules; Rust as the only wire validator (command or WASM) with a shared fixture suite.
- **Files:** `src-tauri/src/*`, `routing-core/src/types.rs`, `src/domain/document.ts`, `src/domain/geometry/board-frames.ts`, `src/wiring/engine/collisions.ts`, `src/routing/native-autorouter.ts`.
- **Gate:** a real-project round-trip test (`benchmarks` converted to `.eddy` → `decode` → schema → deep-equal); TS build fails if a Rust field is renamed; zero duplicated board-transform code (jscpd clones #2–#4 gone).

### M6 · Test the critical paths (ongoing, start alongside M1)
- **Scope:** routed reference project committed as `.eddy`; E2E (Playwright + mocked IPC) for open → place → wire → save → reopen; autorouter benchmark in CI (`audit/routing-bench` → `routing-core/benches`, assert completion on the compact benchmark); real KiCad fixture project for the importer (`.kicad_pro`/`.kicad_sch`/`.kicad_pcb`); property tests for the build-guide planner.
- **Gate:** coverage of `src/viewport` and `src/app` > 40 %; an E2E run in CI on every PR.

### M7 · Background work hygiene (2–3 days, risk: low)
- **Scope:** F-PERF-10 (replace 900 ms full re-hash polling with the `notify` crate or mtime/size checks plus hashing only changed files); `fsync` before rename in `save_project`; reduce allocation in `routing-core` hot paths (borrowed `&[Wire]` instead of `to_vec()`, interned ids).
- **Gate:** idle CPU of the native process ≈ 0 with a project open; routing benchmark not slower.

---

## 9. Coverage log

### Directories reviewed

Every directory was covered by the automated tools (cloc, jscpd, knip, madge, tsc, audit ESLint config, Vitest coverage, clippy default + pedantic, cargo test). "Read" below means I read code by hand, beyond tool output.

| Directory | Files | Depth of manual reading |
|---|---|---|
| `src/app/` | 79 | `App.tsx` structure, startup/open/save/import flows, runNative, Shortcuts, view-toggle, build-guide transport (selected ranges); `store.ts` types, selection/placement/clear actions, setDocument; `model`-related, recovery, project-file, loading-tasks, navigation-input, dirty check; dialogs only via grep (`role="dialog"`) |
| `src/assets/` | 1 | listed only (one SVG) |
| `src/cad-interaction/` | 9 | tool output + selection-resolver key format |
| `src/domain/` (+`document/`, `geometry/`) | 52 | `document.ts` types and validator, `electrical.ts` graph/airwires, imports/layering, board-frames duplicates, collisions/place-all key usage |
| `src/domain/build-guide/` (+`fixtures/`) | 35 | tests and fixtures sampled (planner, animations); planner by tests, not line by line |
| `src/editor/`, `src/input/` | 10 | selection.ts, machine usage, pointer-controller usage |
| `src/routing/` | 6 | `native-autorouter.ts` request builder, benchmark test |
| `src/viewport/` (+`gizmos/`, `gizmos/assets/`) | 59 | Read in depth: `Workspace3D.tsx`, `Board.tsx`, `Wires.tsx` (rendering, WireMesh, Wires root, solder), `wire-tube-clean.ts`, `PhysicalComponent.tsx`, `PlacedComponents.tsx` (parts), `BacksideFootprint.tsx` (parts), `ComponentSolder.tsx`, `ElectricalOverlay.tsx`, `model-assets.ts`, `display-material.ts`, `PlacementGizmos.tsx` (drag path); all `useFrame` bodies |
| `src/wiring/` (`editor/`, `engine/`, `model/`, `ui/`) | 30 | `wire.ts`, `collisions.ts` exports, `connections.ts` anchors |
| `src-tauri/src/` | 12 | `lib.rs`, `project_file.rs`, `project_open.rs`, `routing.rs` fully; `recovery.rs` structure; `placement_print.rs`, `input_devices.rs`, `logging.rs` via unwrap/clippy scan only |
| `src-tauri/src/kicad/` | 6 | `watch.rs` fully; `importer.rs` structure and tests; `mapping.rs`, `library_resolver.rs`, `footprint.rs` via clippy, struct definitions and tests |
| `src-tauri/src/assets/` | 4 | via clippy, unwrap scan, jscpd clone #9 |
| `routing-core/src/` | 4 | `types.rs` fully; `lib.rs` `solve`; `search.rs` route/route_net allocation paths; `geometry.rs` `valid_wire` |
| `.github/` | 5 | workflows and runner Dockerfile (summary level) |
| `benchmarks/botty-fisher/` | 5 | contents inspected; used as the fixture base |
| `docs/` | | only where AGENTS.md claims were checked against code |

### Skipped or limited, and why
- **`src/styles.css` (2,808 lines):** not reviewed; out of scope for architecture/perf beyond noting it is one file.
- **`scripts/`:** only `convert-protobo.py` read (to write LOCAL_CHECK). Release/CI helper scripts not reviewed.
- **Build-guide planner internals, KiCad mapping/library resolver internals, asset conversion internals:** reviewed through tests, tools and signatures, not line by line. No findings are claimed about their internal correctness.
- **Native visual behaviour:** not observable here. Every rendering fix in the roadmap needs the owner's native check.

### Tools and builds in this environment
| Item | Result |
|---|---|
| `npm ci` | **Failed**: no `package-lock.json` in the repo. Used `npm install` (resolved versions not pinned by the project). |
| `tsc --noEmit`, Vitest, Vitest coverage (v8) | Ran. Coverage plugin `@vitest/coverage-v8@3.2.4` installed with `--no-save`. |
| jscpd, knip, madge, cloc | Ran (installed globally). knip has one false positive (`include_str!` file). |
| ESLint | **No repo config.** Ran with an audit-only config (`audit/eslint.audit.config.mjs`); packages installed with `--no-save`. |
| `cargo test` routing-core | Ran, 18 pass. |
| `cargo test` / `clippy` src-tauri | First attempt **failed**: `generate_context!` needs `src-tauri/icons/icon.png`, which is generated by `npm run tauri:icon` and not committed. Installed `libwebkit2gtk-4.1-dev` and friends via apt, generated icons with `npx tauri icon`, then 48 pass. The icon generation overwrote the tracked `src-tauri/icons/icon.ico`; I restored it with `git checkout` and did not commit any generated icon. |
| Tauri desktop app | Not run (no display), as instructed. |
| Perf harness | Ran in headless Chromium with SwiftShader. Frame rate meaningless and not used. The `W` key did not enter Wiring in the first runner (nothing selected), so Wiring-mode hover was measured separately in `micro.mjs` via the store's `setTool('wire')`. |
| Build-guide stepping | Opened the guide, accepted the terms, skipped the tour and pressed "Mark the board"; the runner did not reach "Start assembly"/substeps, so per-substep counts are **not measured**. The first runner looked for the tab as a button and missed it (it is `role="tab"`). |
| Routing benchmark (`audit/routing-bench`) | See section 6.5. |
