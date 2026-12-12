# Local check: is it the code or the Tauri webview?

About 15 minutes. Run this on your own Windows machine with a real GPU.
The cloud audit could only count work (draw calls, triangles, objects, CPU time).
FPS needs your hardware.

## What you compare

The same large project, the same camera moves, in two shells:

- **A. Tauri:** the EddyCraft dev build (`npm run tauri:dev`). This uses WebView2.
- **B. Plain Chrome or Edge:** the same frontend from `vite dev`, with the Tauri calls mocked by the audit harness.

How to read the result:

| A (Tauri) | B (Chrome) | Meaning |
|---|---|---|
| slow | slow, about the same | **The code is the bottleneck.** A different shell will not help. |
| slow | clearly faster (more than 1.5× FPS) | The webview or its GPU settings are part of the problem. |
| fine | fine | The slowdown needs a bigger or different project. Tell me which one. |

## 1. Add a temporary FPS overlay (do not commit)

Paste this at the end of `src/main.tsx`:

```ts
// TEMPORARY FPS overlay for the local performance check. Do not commit.
{
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;padding:4px 8px;' +
    'font:12px monospace;background:#000c;color:#0f0;pointer-events:none';
  document.body.appendChild(box);
  let frames = 0, last = performance.now(), worst = 0, prev = last;
  const tick = (now: number) => {
    frames++;
    worst = Math.max(worst, now - prev);
    prev = now;
    if (now - last >= 1000) {
      box.textContent = `${Math.round(frames * 1000 / (now - last))} fps · worst frame ${worst.toFixed(0)} ms`;
      frames = 0; worst = 0; last = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
```

The canvas renders continuously (there is no `frameloop="demand"`), so this counter shows the real render rate even when you are not moving anything.

## 2. Run A: Tauri

```bash
npm run tauri:dev
```

Open the audit's large test project (100×80 holes, 99 parts, 360 wires). The app only opens `.eddy` files, so convert the fixture first (needs `python -m pip install msgpack`):

```bash
python scripts/convert-protobo.py audit/perf/fixtures/large-board.json audit/perf/fixtures/large-board.eddy
```

Then open `audit/perf/fixtures/large-board.eddy` in EddyCraft. Its KiCad path is fake, so **no 3D component models load** in Tauri; that is expected, and step 3 uses the matching `?nomodels` mode. Expect the open to take a long time: building the drilled board alone took 44 s of CPU in the audit (finding F-PERF-2).

Write down four numbers from the overlay:

1. Idle, nothing touched, for 10 s
2. While orbiting with the middle mouse button for 10 s
3. While moving the mouse across the board in **Wiring** mode (W) for 10 s
4. How many seconds the project takes to open (from clicking Open until the board is drawn)

## 3. Run B: plain Chrome with the same frontend

```bash
npx vite --config audit/perf/vite.harness.config.mjs
```

Open `http://127.0.0.1:1431/?nomodels` in Chrome or Edge (`?nomodels` matches the Tauri run, where the fixture has no 3D models). Then open the browser console (F12) and type:

```js
__audit.open('large')
```

That loads the same 100×80 project through the app's real open path, with Tauri mocked. Measure the same four numbers.

Optional: `__audit.renderer()` prints draw calls and triangles per frame, and `__audit.scene()` prints object counts, so you can check both shells see the same scene.

## 4. Optional: check the GPU that the webview uses

In Chrome, open `chrome://gpu` and check "WebGL: Hardware accelerated". In the Tauri window, open DevTools (only in a dev build) and run:

```js
const gl = document.createElement('canvas').getContext('webgl2');
const ext = gl.getExtension('WEBGL_debug_renderer_info');
gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
```

If Tauri reports "Microsoft Basic Render Driver" or "SwiftShader", WebView2 is running without the GPU, and that alone explains a large gap.

## 5. Send back

A small table with the four numbers for A and B, the GPU string from step 4, and your CPU/GPU model. Then remove the overlay from `src/main.tsx`.
