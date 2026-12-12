// Turns results/pass-A.json and pass-B.json into markdown tables (results/summary.md).
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'results');
const read = f => fs.existsSync(path.join(dir, f)) ? JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) : null;
const A = read('pass-A.json'), B = read('pass-B.json');
const L = [];
const fmt = n => n == null ? '–' : typeof n === 'number' ? n.toLocaleString('en-US', {maximumFractionDigits: 1}) : String(n);
if (A) {
  const al = A.afterLoad;
  L.push('### Scene after loading the large board (pass A)\n');
  L.push('| Metric | Value |', '|---|---|');
  const f = al.renderer.lastFrame, m = al.renderer.memory, s = al.scene;
  for (const [k, v] of [['Draw calls per frame', f.calls], ['Triangles per frame', f.triangles], ['gl.render() calls per frame', f.renders],
    ['JS time inside gl.render per frame (ms, software GL)', f.renderJsMs], ['Geometries in GPU memory', m?.geometries], ['Textures', m?.textures], ['Shader programs', al.renderer.programs],
    ['Scene objects', s.objects], ['Meshes', s.meshes], ['InstancedMeshes (instances)', `${s.instancedMeshes} (${fmt(s.instances)})`], ['Groups', s.groups],
    ['Unique geometries', s.uniqueGeometries], ['Unique materials', s.uniqueMaterials], ['Invisible (opacity≈0) meshes still drawn', s.invisibleHitMeshes],
    ['Raycastable meshes', s.raycastableMeshes], ['Document JSON size (bytes)', al.stringify.bytes], ['JSON.stringify(document) ms', al.stringify.msPerStringify],
    ['JS heap after GC, before load (MB)', al.baseHeap / 1e6], ['JS heap after GC, after load (MB)', al.heapAfterGc / 1e6]]) L.push(`| ${k} | ${fmt(v)} |`);
  L.push('\n### Meshes and triangles by geometry type\n', '| Geometry type | Meshes | Triangles drawn | of which invisible |', '|---|---|---|---|');
  for (const [k, v] of Object.entries(s.byType).sort((a, b) => b[1].triangles - a[1].triangles)) L.push(`| ${k} | ${fmt(v.meshes)} | ${fmt(v.triangles)} | ${fmt(v.hidden)} |`);
  L.push('\n### Scenarios, pass A (no React hook)\n', '| Scenario | Wall ms | Frames | Main-thread script ms | Task ms | Store updates | Draw calls (last frame) |', '|---|---|---|---|---|---|---|');
  for (const x of A.scenarios) L.push(`| ${x.name} | ${fmt(x.wallMs)} | ${x.frames} | ${fmt(x.scriptMs)} | ${fmt(x.taskMs)} | ${x.storeUpdates} | ${fmt(x.renderer.lastFrame.calls)} |`);
  const loop = A.scenarios.find(x => x.name.startsWith('load-unload'));
  if (loop?.extra) {
    L.push('\n### Reload loop (large ↔ small), after each large load, pass A\n', '| Iteration | Heap after GC (MB) | GPU geometries | GPU textures |', '|---|---|---|---|');
    loop.extra.heapSeries.forEach((h, i) => L.push(`| ${i + 1} | ${fmt(h / 1e6)} | ${fmt(loop.extra.memSeries[i]?.geometries)} | ${fmt(loop.extra.memSeries[i]?.textures)} |`));
  }
}
if (B) {
  L.push('\n### React work per scenario, pass B (commit hook installed)\n', '| Scenario | Commits (by renderer id) | Component renders | Top components (renders) |', '|---|---|---|---|');
  for (const x of B.scenarios) L.push(`| ${x.name} | ${JSON.stringify(x.reactCommits)} | ${fmt(x.totalComponentRenders)} | ${(x.topRenders || []).slice(0, 8).map(([n, c]) => `${n} ${c}`).join(', ')} |`);
}
fs.writeFileSync(path.join(dir, 'summary.md'), L.join('\n') + '\n');
console.log(L.join('\n'));
