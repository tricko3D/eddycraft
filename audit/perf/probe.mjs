// Quick probe: load the large board and report how fast frames render under
// software WebGL, so scenario sizes can be chosen sensibly.
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const proc = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--config', 'audit/perf/vite.harness.config.mjs'], {cwd: root, stdio: ['ignore', 'pipe', 'inherit']});
await new Promise(r => proc.stdout.on('data', d => String(d).includes('Local') && r()));
const b = await chromium.launch();
const p = await b.newPage({viewport: {width: 1600, height: 1000}});
await p.goto('http://127.0.0.1:1431/');
await p.waitForFunction(() => window.__audit);
await new Promise(r => setTimeout(r, 1500));
const t0 = Date.now();
await p.evaluate(() => window.__audit.open('large'));
await p.waitForFunction(() => { const s = window.__audit.state(); return s.docId === 'audit-large-0001' && s.loadingTasks === 0 && s.models.length && s.models.every(m => m === 'ready'); }, null, {timeout: 300000, polling: 200});
console.log('load ms', Date.now() - t0);
for (let i = 0; i < 3; i++) {
  const f0 = await p.evaluate(() => window.__audit.renderer().framesRendered); const a = Date.now();
  await new Promise(r => setTimeout(r, 5000));
  const f1 = await p.evaluate(() => window.__audit.renderer().framesRendered);
  console.log('frames in', Date.now() - a, 'ms:', f1 - f0, JSON.stringify(await p.evaluate(() => window.__audit.renderer())));
}
console.log(JSON.stringify(await p.evaluate(() => window.__audit.scene())));
await b.close(); proc.kill();
