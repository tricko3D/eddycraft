# EddyCraft code audit

Branch `audit/code-audit`, based on `main` @ `0146be2`. (`dev` is at `ff40cfb`, the parent commit, so `main` and `dev` are the same code apart from the Protobo converter script.)
Environment: headless Linux container, no GPU. No source file was modified. Scripts and raw tool output are in `audit/`.

Labels used throughout: **[Fact]** means measured or seen directly in code or tool output. **[Judgement]** means my opinion.

> Sections 1–2 (executive summary, scorecard) are written last and sit at the top. Until then they are placeholders.

## 1. Executive summary

_(pending, written at the end)_

## 2. Scorecard

_(pending)_

---

## 0. Orientation (Phase 0)

### 0.1 Repository map [Fact]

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

### 0.2 Actual stack [Fact]

From `package.json`: `three@^0.180`, `@react-three/fiber@^9.3`, `@react-three/drei@^10.7` (only `OrbitControls`, `GizmoHelper`, `GizmoViewport`, `Html` are used), `three-mesh-bvh@^0.9` (mesh collision), `zustand@^5` for state, `lucide-react` icons, `@tauri-apps/api` v2. No router, no form/query library, no CSS framework.

State: **two zustand stores**.
- `useEditor` (`src/app/store.ts`, 2,344 lines): one store holding the document, undo/redo history arrays of whole documents, every tool mode flag, selection, hover, the live drag gesture, notices and dialogs, and about 150 actions.
- `useModelAssets` (`src/viewport/model-assets.ts:28`): decoded GLB scenes per footprint.
- Plus a small loading-task registry (`src/app/loading-tasks.ts`) and lots of local `useState` in `App()` (73 `useState` calls in one function).

### 0.3 Architecture overview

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
1. **UI → state.** Components call store actions (`useEditor.getState().foo()` appears 94 times in `App.tsx`). Every edit replaces `document` immutably and pushes the old one onto `history` (whole-document snapshots, `store.ts:48-53`, `store.ts:322-330`).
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
