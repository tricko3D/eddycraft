/**
 * GPU-independent micro-measurements on the loaded large board:
 *  1. R3F pointer raycast: the exact object list R3F raycasts on every
 *     pointermove (state.internal.interaction), timed over a grid of rays.
 *  2. One hover store update (setHoveredHole) - the synchronous zustand
 *     listener cost (all selectors, incl. isDocumentDirty), then the React
 *     commit it schedules.
 *  3. JSON.stringify(document) cost (what isDocumentDirty does per selector call).
 *  4. analyzeElectrical / buildBacksideFootprint-free domain hot spots are not
 *     included; see AUDIT.md.
 * Usage: node audit/perf/micro.mjs  -> audit/perf/results/micro.json
 * Run while no other harness is running (same port).
 */
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const proc = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--config', 'audit/perf/vite.harness.config.mjs'], {cwd: root, stdio: ['ignore', 'pipe', 'inherit']});
await new Promise(r => proc.stdout.on('data', d => String(d).includes('Local') && r()));
const b = await chromium.launch();
try {
  const p = await b.newPage({viewport: {width: 1600, height: 1000}});
  await p.goto('http://127.0.0.1:1431/');
  await p.waitForFunction(() => window.__audit);
  await new Promise(r => setTimeout(r, 1500));
  await p.evaluate(() => window.__audit.open('large'));
  await p.waitForFunction(() => { const s = window.__audit.state(); return s.docId === 'audit-large-0001' && s.loadingTasks === 0 && s.models.length && s.models.every(m => m === 'ready'); }, null, {timeout: 400000, polling: 500});
  await new Promise(r => setTimeout(r, 3000));
  const result = await p.evaluate(async () => {
    const st = window.__audit.r3fState();
    const out = {};
    if (st) {
      const objs = st.internal.interaction;
      out.interactiveObjects = objs.length;
      let instances = 0; for (const o of objs) if (o.isInstancedMesh) instances += o.count;
      out.interactiveInstances = instances;
      const rc = st.raycaster; const cam = st.camera; const v = {x: 0, y: 0};
      const N = 40; let hits = 0; const t0 = performance.now();
      for (let i = 0; i < N; i++) {
        v.x = -0.6 + 1.2 * (i % 8) / 7; v.y = -0.4 + 0.8 * Math.floor(i / 8) / 4;
        rc.setFromCamera(v, cam);
        hits += rc.intersectObjects(objs, true).length;
      }
      out.raycastMsPerPointerMove = +((performance.now() - t0) / N).toFixed(2);
      out.avgHitsPerRay = +(hits / N).toFixed(1);
    }
    const useEditor = window.__audit.editorStore();
    const doc = useEditor.getState().document;
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) JSON.stringify(doc);
    out.stringifyMs = +((performance.now() - t1) / 20).toFixed(2);
    out.docBytes = JSON.stringify(doc).length;
    // One hover update: synchronous listener time, then wait for React commit.
    const samples = [];
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      useEditor.getState().setHoveredHole({column: 10 + i, row: 10, side: 'top'});
      const sync = performance.now() - t;
      await new Promise(r => setTimeout(r, 0));
      samples.push({syncMs: sync, untilNextTaskMs: performance.now() - t});
      await new Promise(r => setTimeout(r, 300));
    }
    out.hoverUpdate = {
      syncMsMedian: +samples.map(s => s.syncMs).sort((a, b) => a - b)[5].toFixed(2),
      untilNextTaskMsMedian: +samples.map(s => s.untilNextTaskMs).sort((a, b) => a - b)[5].toFixed(2),
    };
    return out;
  });
  // Wiring-mode pointer sweep with real mouse events (tool set through the store).
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Performance.enable');
  const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await p.evaluate(() => window.__audit.editorStore().getState().setTool('wire'));
  await new Promise(r => setTimeout(r, 2000));
  const rect = await p.evaluate(() => window.__audit.canvasRect());
  const c0 = await p.evaluate(() => window.__audit.counters()); const m0 = await metric();
  let moves = 0;
  for (let i = 0; i <= 20; i++) { await p.mouse.move(rect.x + rect.width * (0.3 + 0.4 * i / 20), rect.y + rect.height * 0.55); moves++; }
  const m1 = await metric(); const c1 = await p.evaluate(() => window.__audit.counters());
  result.wireToolSweep = {tool: await p.evaluate(() => window.__audit.state().tool), moves, storeUpdates: c1.storeUpdates - c0.storeUpdates,
    scriptMs: +((m1.ScriptDuration - m0.ScriptDuration) * 1000).toFixed(1)};
  await p.evaluate(() => { const s = window.__audit.editorStore().getState(); if (s.editSession) s.acceptEditSession(); s.setTool('select'); });
  await p.keyboard.press('Escape');
  await new Promise(r => setTimeout(r, 1500));
  // Build guide: open the tab, step through review and substeps.
  const g0 = await metric();
  const tab = p.locator('button', {hasText: 'Build Guide'}).first();
  result.guide = {tabFound: await tab.count()};
  if (result.guide.tabFound) {
    await tab.click();
    await new Promise(r => setTimeout(r, 3000));
    const agree = p.getByText('I understand').first();
    if (await agree.count()) { await agree.click(); await p.getByRole('button', {name: 'Continue'}).first().click(); await new Promise(r => setTimeout(r, 3000)); }
    const skip = p.getByRole('button', {name: 'Skip tour'}).first();
    if (await skip.count()) { await skip.click(); await new Promise(r => setTimeout(r, 1500)); }
    const clicks = [];
    for (let i = 0; i < 8; i++) for (const label of ['Mark the board', 'Start assembly', 'Next substep']) {
      const b = p.locator(`button[aria-label="${label}"]:not([disabled])`).first();
      if (await b.count()) {
        const a0 = await metric();
        await b.click(); await new Promise(r => setTimeout(r, 2500));
        const a1 = await metric();
        const r = await p.evaluate(() => window.__audit.renderer().lastFrame);
        clicks.push({label, scriptMs: +((a1.ScriptDuration - a0.ScriptDuration) * 1000).toFixed(1), calls: r.calls, triangles: r.triangles});
      }
    }
    const g1 = await metric();
    result.guide.clicks = clicks;
    result.guide.scriptMs = +((g1.ScriptDuration - g0.ScriptDuration) * 1000).toFixed(1);
    result.guide.renderer = await p.evaluate(() => window.__audit.renderer());
    result.guide.scene = await p.evaluate(() => { const s = window.__audit.scene(); return s && {objects: s.objects, meshes: s.meshes, uniqueGeometries: s.uniqueGeometries}; });
    await p.screenshot({path: path.join(root, 'audit/perf/results/guide-micro.png')});
  }
  console.log(JSON.stringify(result, null, 1));
  fs.writeFileSync(path.join(root, 'audit/perf/results/micro.json'), JSON.stringify(result, null, 1));
} finally { await b.close(); proc.kill(); }
