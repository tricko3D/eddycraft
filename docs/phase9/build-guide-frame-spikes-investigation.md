# Build Guide: frame-time spikes during assembly rotation

Status: **investigation notes, unprofiled**  
Branch inspected: `p9`  
Date: 2026-11-16  
Scope: React / React Three Fiber / Three.js Build Guide, especially a fully assembled board.

## Reported behavior and constraints

- Rotating a fully assembled board in Build Guide produces noticeable frame drops and spikes.
- It is **not yet known** whether frame rate is also poor when the camera is stationary or with animation paused.
- In normal orbit navigation, **the camera orbits a stationary assembly**, not the board. Build Guide demonstration steps can separately animate a board group through `boardAngle`.
- These are static-code findings, **not measured bottlenecks**. Do not treat the rankings below as profiling results.

## Findings

### 1. Animation playback updates the top-level React App at frame cadence

**Code:** [`src/app/App.tsx`](../../src/app/App.tsx), `requestAnimationFrame` playback effect, approximately lines 1994–2024.

During most Build Guide animations, the RAF callback invokes `setPlayback` every animation frame, often approximately 60 times per second. Since the state belongs to `App`, it causes reconciliation of the parent containing Build Guide UI and `Workspace3D`. This could overlap costly React work with orbit rendering.

**Important exception:** wire insertion already uses `insertionClock.current` and only synchronizes React state approximately every 100 ms (or at completion), suggesting an existing pattern for avoiding high-frequency React state updates.

**Assessment:** **High priority to test when playback is active**; does not independently explain camera-only stutters with playback paused.

**Potential improvement:** keep animation progress in a ref / R3F `useFrame`, imperatively update animated objects, and synchronize visible React UI at a lower cadence. Preserve pause, scrub, completion, and substep semantics.

### 2. PlacementDimensions performs camera-dependent calculation and geometry mutation every render frame

**Code:** [`src/viewport/PlacementDimensions.tsx`](../../src/viewport/PlacementDimensions.tsx), approximately lines 65–94; [`src/viewport/dimension-label-layout.ts`](../../src/viewport/dimension-label-layout.ts).

Each `useFrame` invocation copies the label registry to an array, clones/projects anchor vectors, runs screen-space label collision placement, computes scale/unprojection for each sprite, mutates line-buffer vertices, marks geometry dirty, and recomputes bounding spheres.

The calculation happens even if the camera has not changed. The number of labels in any single step is small, so the severity cannot be inferred from source inspection alone.

**Assessment:** **Plausible secondary contributor** to per-frame scripting and garbage collection, especially alongside active playback. Not proven to be an FPS bottleneck.

**Potential improvement:** update when camera pose, viewport dimensions, or label inputs change; reuse temporary `Vector3`, arrays, and layout buffers; avoid repeated geometry bounding-sphere recomputation where bounds can be constant or culling disabled.

### 3. Crossing the board plane updates top-level React state

**Code:** [`src/viewport/Workspace3D.tsx`](../../src/viewport/Workspace3D.tsx), `CameraFaceObserver`, approximately lines 425–439; [`src/app/App.tsx`](../../src/app/App.tsx), `cameraFacingSide` state around line 1537; [`src/viewport/camera-view-side.ts`](../../src/viewport/camera-view-side.ts).

`CameraFaceObserver` checks camera height relative to orbit target every frame. It only calls the parent callback when the observed face actually changes. That callback sets `cameraFacingSide` in `App`, potentially causing one significant React reconciliation when moving from component side to solder side, or vice versa.

**Critical distinction:** `cameraFacingSide` is **not** the same state as `cameraViewSide` supplied to `SideAwareOrbitControls`. Ordinary orbiting across the board plane **does not by itself** re-key/remount OrbitControls or reflect the camera. The explicit view-side control and guided camera actions change `cameraViewSide`.

**Assessment:** **Conditional spike at face crossing**, not a credible cause of continuous stutter throughout every orbit.

**Potential improvement:** isolate the face-indicator update from the full `App` render tree, and confirm spikes correlate with face changes before optimizing it.

### 4. Guided camera commands and selected-side changes restart viewport readiness/loading logic

**Code:** [`src/viewport/Workspace3D.tsx`](../../src/viewport/Workspace3D.tsx), `viewportEpoch` and loading effect, approximately lines 694–709; `SideAwareOrbitControls`, approximately lines 112–151.

`viewportEpoch` includes the project ID, `cameraCommand.revision`, selected `viewSide`, and project-loading epoch. A change triggers a new blocking `Preparing 3D viewport` loading session and resets the `ViewportReady` two-frame gate.

The `SideAwareOrbitControls` controller key includes selected side, top-down mode, and projection mode, so those **specific changes** can remount OrbitControls. Normal orbit `onChange` only copies the target into a ref, with no direct React state setter.

**Assessment:** **Plausible perceived interruption between guided steps or when explicitly flipping the view**; unlikely to explain continuous manual-orbit spikes while no command/side is changing.

**Potential improvement:** separate the *camera change* epoch from the *asset/viewport mount readiness* epoch. Only gate loading when a real remount or costly asset load occurs; verify behavior before altering guided camera controls.

## Factors tentatively ruled down by source inspection

- **BoardProjectionBridge:** receives `onProjector={undefined}` in Build Guide, so its ray projection callback is not used there during ordinary orbit. Source: `Workspace3D.tsx`.
- **Editor raycaster bounds:** `VisibleSceneRayBounds` is only mounted outside Build Guide. Source: `Workspace3D.tsx`.
- **Wire draw-call count:** shaded Build Guide wires use `StaticBuildGuideWires` to merge wire geometries into material groups. This is not a proof that all scene draw calls are inexpensive; component models, solder joints, bridge meshes, and other overlays can still contribute. Source: [`src/viewport/Wires.tsx`](../../src/viewport/Wires.tsx), approximately lines 370–443.
- **Board pads:** use `instancedMesh` rather than a draw call per pad. Source: [`src/viewport/Board.tsx`](../../src/viewport/Board.tsx).
- **GPU overdraw / transparent rendering / GLB complexity:** still possible; no GPU timing, draw-call count, or frame capture has been collected.

## Suggested diagnostic sequence

1. On the **same completed assembly**, compare the normal editor and Build Guide, using the same visibility, display style, camera angle, and approximate viewport size.
2. In Build Guide, compare **paused and stationary**, **paused while manually orbiting**, and **playing while manually orbiting**. The paused-orbit case isolates the complaint from `setPlayback`.
3. Test orbits that **remain entirely on one board face** versus orbits that **cross the board plane**. If there is a single spike at crossing, investigate `CameraFaceObserver`/App reconciliation. If spikes occur all along the orbit, that path is insufficient to explain them.
4. Capture a Chromium/WebView2 Performance trace, React Profiler timeline, and Three.js renderer counters (`gl.info.render.calls`, triangles, geometries) for each scenario. Distinguish scripting/GC, React commits, raycasting, and GPU/render time.
5. Temporarily disable **only** the dimension overlay during a paused orbit, then separately test a lower canvas DPR and reduced GLB/visual layers. Avoid changing multiple variables simultaneously.

## Priorities after measurements

- **Playback-specific spikes:** remove per-frame top-level React state updates and isolate animation primitives.
- **Paused orbit + annotation-specific spikes:** optimize `PlacementDimensions` temporary allocations and geometry work.
- **Single spike at face crossing:** isolate `CameraFaceObserver` state from the full app.
- **Spikes between guide steps:** inspect the `viewportEpoch` loading gate and OrbitControls remounts.
- **Consistently slow paused orbit in all modes:** prioritize draw calls, mesh count, transparent overdraw, and high DPR rather than assuming React is the cause.

## Verification status

- **Code reviewed:** `p9` source at the time of writing.
- **Runtime profiling:** not performed.
- **Root cause confirmed:** no.
- **Code changes:** none; this document intentionally records hypotheses and investigation paths only.
