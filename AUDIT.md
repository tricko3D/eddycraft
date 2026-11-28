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
