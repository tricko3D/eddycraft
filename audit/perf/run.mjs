/**
 * Audit perf runner. Starts the harness Vite server, drives the real app in
 * headless Chromium (software WebGL) and records COUNTS, not FPS:
 *   renderer.info (draw calls, triangles, geometries, textures, programs),
 *   scene object counts, React commits and per-component renders,
 *   zustand store updates, JS heap, and main-thread script/task time (CDP).
 * Usage (repo root):  node audit/perf/run.mjs   -> audit/perf/results/*.json
 * Pass A runs without the React hook (clean CPU numbers); pass B installs a
 * DevTools-style commit hook to count renders per component.
 */
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(here, 'results');
fs.mkdirSync(out, {recursive: true});
const URL = 'http://127.0.0.1:1431/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// DevTools-style commit hook: counts function/memo/forwardRef/class components
// whose render function actually ran in each commit (PerformedWork flag),
// skipping subtrees whose child pointer was reused (bailed out).
const reactHook = () => {
  const counts = {}; const commits = {}; let enabled = false; let rid = 0;
  const nameOf = f => { const t = f.type; if (!t) return null;
    return t.displayName || t.name || (t.type && (t.type.displayName || t.type.name)) || (t.render && (t.render.displayName || t.render.name)) || 'Anonymous'; };
  const isComp = tag => tag === 0 || tag === 1 || tag === 11 || tag === 14 || tag === 15;
  function walk(next, prev) {
    if (isComp(next.tag) && (prev === null || (next.flags & 1) === 1)) {
      const n = nameOf(next); if (n) counts[n] = (counts[n] || 0) + 1;
    }
    if (prev !== null && next.child === prev.child) return; // bailed-out subtree
    let c = next.child;
    while (c) { walk(c, c.alternate); c = c.sibling; }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), isDisabled: false,
    inject() { return ++rid; }, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
    onCommitFiberRoot(id, root) {
      if (!enabled) return;
      commits[id] = (commits[id] || 0) + 1;
      const cur = root.current; walk(cur, cur.alternate);
    },
  };
  window.__reactAudit = {
    start() { for (const k in counts) delete counts[k]; for (const k in commits) delete commits[k]; enabled = true; },
    stop() { enabled = false; return {commits: {...commits}, renders: {...counts}}; },
  };
};

async function startServer() {
  const proc = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--config', 'audit/perf/vite.harness.config.mjs'], {cwd: root, stdio: ['ignore', 'pipe', 'pipe']});
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('vite did not start')), 60000);
    proc.stdout.on('data', d => { if (String(d).includes('Local')) { clearTimeout(t); resolve(); } });
    proc.stderr.on('data', d => process.stderr.write(d));
  });
  return proc;
}

async function metrics(cdp) {
  const {metrics} = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
  return {script: m.ScriptDuration, task: m.TaskDuration, layout: m.LayoutDuration, recalc: m.RecalcStyleDuration, heap: m.JSHeapUsedSize, nodes: m.Nodes, listeners: m.JSEventListeners};
}
async function gcHeap(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  await sleep(200);
  await cdp.send('HeapProfiler.collectGarbage');
  return (await cdp.send('Runtime.getHeapUsage')).usedSize;
}
const audit = (page, expr) => page.evaluate(expr);

async function waitLoaded(page, docId, timeout = 400000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await page.evaluate(() => window.__audit.state());
    if (s.docId === docId && s.loadingTasks === 0 && s.models.length > 0 && s.models.every(x => x === 'ready')) return {...s, ms: Date.now() - t0};
    await sleep(100);
  }
  throw new Error('timeout loading ' + docId + ' ' + JSON.stringify(await page.evaluate(() => window.__audit.state())));
}

async function scenario(page, cdp, name, fn, withReact) {
  await sleep(300);
  const c0 = await audit(page, () => window.__audit.counters());
  const m0 = await metrics(cdp);
  const f0 = await audit(page, () => window.__audit.renderer().framesRendered);
  if (withReact) await page.evaluate(() => window.__reactAudit.start());
  const t0 = Date.now();
  const extra = await fn();
  const wall = Date.now() - t0;
  const react = withReact ? await page.evaluate(() => window.__reactAudit.stop()) : null;
  const m1 = await metrics(cdp);
  const c1 = await audit(page, () => window.__audit.counters());
  const r = await audit(page, () => window.__audit.renderer());
  const scene = await audit(page, () => window.__audit.scene());
  const res = {name, wallMs: wall, frames: r.framesRendered - f0,
    scriptMs: +((m1.script - m0.script) * 1000).toFixed(1), taskMs: +((m1.task - m0.task) * 1000).toFixed(1),
    layoutMs: +((m1.layout - m0.layout) * 1000).toFixed(1),
    storeUpdates: c1.storeUpdates - c0.storeUpdates, modelStoreUpdates: c1.modelUpdates - c0.modelUpdates,
    renderer: r, scene, extra};
  if (react) {
    res.reactCommits = react.commits;
    res.topRenders = Object.entries(react.renders).sort((a, b) => b[1] - a[1]).slice(0, 25);
    res.totalComponentRenders = Object.values(react.renders).reduce((a, b) => a + b, 0);
  }
  fs.appendFileSync(path.join(out, 'progress.log'), `[${withReact ? 'B' : 'A'}] ${name} ${wall}ms\n`);
  console.log(`[${withReact ? 'B' : 'A'}] ${name}: wall ${wall}ms script ${res.scriptMs}ms task ${res.taskMs}ms store ${res.storeUpdates} calls ${r.lastFrame.calls}` + (react ? ` renders ${res.totalComponentRenders}` : ''));
  return res;
}

async function runPass(browser, withReact) {
  const page = await browser.newPage({viewport: {width: 1600, height: 1000}, deviceScaleFactor: 1});
  const logs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => logs.push('pageerror: ' + String(e).slice(0, 300)));
  if (withReact) await page.addInitScript(reactHook);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(URL);
  await page.waitForFunction(() => window.__audit && document.querySelector('#root')?.children.length > 0, null, {timeout: 60000});
  await sleep(1500);
  const baseHeap = await gcHeap(cdp);
  const results = {pass: withReact ? 'B-react-profile' : 'A-clean', scenarios: [], logs};

  // Initial load of the large board.
  results.scenarios.push(await scenario(page, cdp, 'load-large', async () => {
    await page.evaluate(() => window.__audit.open('large'));
    return await waitLoaded(page, 'audit-large-0001');
  }, withReact));
  await sleep(2500);
  results.afterLoad = {renderer: await audit(page, () => window.__audit.renderer()), scene: await audit(page, () => window.__audit.scene()),
    heapAfterGc: await gcHeap(cdp), baseHeap, stringify: await audit(page, () => window.__audit.stringifyCost())};
  await page.screenshot({path: path.join(out, `loaded-${withReact ? 'B' : 'A'}.png`)});

  const rect = await audit(page, () => window.__audit.canvasRect());
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;

  results.scenarios.push(await scenario(page, cdp, 'idle-3s', async () => { await sleep(3000); }, withReact));

  results.scenarios.push(await scenario(page, cdp, 'orbit-middle-drag', async () => {
    await page.mouse.move(cx, cy);
    await page.mouse.down({button: 'middle'});
    for (let i = 0; i < 24; i++) { await page.mouse.move(cx + Math.sin(i / 4) * 260, cy + Math.cos(i / 6) * 120); await sleep(16); }
    await page.mouse.up({button: 'middle'});
    return {moves: 24};
  }, withReact));

  results.scenarios.push(await scenario(page, cdp, 'pointer-sweep-select-tool', async () => {
    let moves = 0;
    for (let row = 0; row < 2; row++) for (let i = 0; i <= 30; i++) {
      await page.mouse.move(rect.x + rect.width * (0.2 + 0.6 * i / 30), rect.y + rect.height * (0.4 + row * 0.15));
      moves++; await sleep(16);
    }
    return {moves};
  }, withReact));

  // Wiring tool: hole hover halos and wire hit meshes are most active here.
  await page.keyboard.press('w');
  await sleep(500);
  results.scenarios.push(await scenario(page, cdp, 'pointer-sweep-wire-tool', async () => {
    let moves = 0;
    for (let row = 0; row < 2; row++) for (let i = 0; i <= 30; i++) {
      await page.mouse.move(rect.x + rect.width * (0.2 + 0.6 * i / 30), rect.y + rect.height * (0.4 + row * 0.15));
      moves++; await sleep(16);
    }
    return {moves, tool: (await audit(page, () => window.__audit.state())).tool};
  }, withReact));
  await page.keyboard.press('Escape');
  await sleep(500);

  results.scenarios.push(await scenario(page, cdp, 'toggle-underside-x4', async () => {
    let clicks = 0;
    for (let i = 0; i < 4; i++) {
      const b = page.locator('button[aria-label="View solder side"], button[aria-label="View component side"]').first();
      if (await b.count()) { await b.click(); clicks++; }
      await sleep(400);
    }
    return {clicks};
  }, withReact));

  results.scenarios.push(await scenario(page, cdp, 'build-guide-step-x6', async () => {
    const open = page.getByRole('button', {name: 'Build Guide'}).first();
    let opened = false;
    if (await open.count()) { await open.click(); opened = true; }
    await sleep(1500);
    const steps = [];
    for (let i = 0; i < 4; i++) {
      for (const label of ['Mark the board', 'Start assembly']) {
        const b = page.locator(`button[aria-label="${label}"]:not([disabled])`).first();
        if (await b.count()) { await b.click(); steps.push(label); await sleep(800); }
      }
    }
    let substeps = 0;
    for (let i = 0; i < 6; i++) {
      const b = page.locator('button[aria-label="Next substep"]:not([disabled])').first();
      if (!(await b.count())) break;
      await b.click(); substeps++; await sleep(600);
    }
    await page.screenshot({path: path.join(out, `guide-${withReact ? 'B' : 'A'}.png`)});
    const back = page.getByRole('tab', {name: /3D Assembly/i}).first();
    return {opened, steps, substeps};
  }, withReact));

  // Return to assembly tab for the reload loop.
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role=tab],button')].filter(b => /3D Assembly/i.test(b.textContent || ''));
    tabs[0]?.click();
  });
  await sleep(1000);

  const heapSeries = [];
  const memSeries = [];
  const LOOPS = withReact ? 2 : 10;
  results.scenarios.push(await scenario(page, cdp, `load-unload-x${LOOPS}`, async () => {
    for (let i = 0; i < LOOPS; i++) {
      await page.evaluate(() => window.__audit.open('small'));
      await waitLoaded(page, 'audit-small-0001');
      await sleep(400);
      await page.evaluate(() => window.__audit.open('large'));
      await waitLoaded(page, 'audit-large-0001');
      await sleep(600);
      fs.appendFileSync(path.join(out, 'progress.log'), `loop ${i}\n`);
      if (!withReact) {
        heapSeries.push(await gcHeap(cdp));
        memSeries.push((await audit(page, () => window.__audit.renderer())).memory);
      }
    }
    return {heapSeries, memSeries};
  }, withReact));
  results.final = {renderer: await audit(page, () => window.__audit.renderer()), scene: await audit(page, () => window.__audit.scene()), heapAfterGc: await gcHeap(cdp)};
  await page.close();
  return results;
}

const server = await startServer();
let browser;
try {
  browser = await chromium.launch({args: ['--enable-precise-memory-info', '--js-flags=--expose-gc', '--ignore-gpu-blocklist']});
  const only = process.argv[2];
  if (only !== 'B') fs.writeFileSync(path.join(out, 'pass-A.json'), JSON.stringify(await runPass(browser, false), null, 1));
  if (only !== 'A') fs.writeFileSync(path.join(out, 'pass-B.json'), JSON.stringify(await runPass(browser, true), null, 1));
} finally {
  await browser?.close();
  server.kill();
}
