/**
 * Audit-only harness entry. Injected into index.html by vite.harness.config.mjs
 * BEFORE src/main.tsx. It (1) mocks every Tauri command the app calls, with
 * realistic data, (2) instruments three.js rendering and the zustand store,
 * and (3) exposes window.__audit for the Playwright runner.
 * Nothing in src/ is modified; modules are imported by the same URLs the app
 * uses, so the instances are shared with the running app.
 */
import {mockIPC, mockWindows} from '@tauri-apps/api/mocks';
import {emit} from '@tauri-apps/api/event';
import * as THREE from 'three';
import {_roots} from '@react-three/fiber';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import largeSource from './fixtures/large-board.json?raw';
import smallSource from './fixtures/small-board.json?raw';
import {useEditor} from '../../src/app/store';
import {useLoadingTasks} from '../../src/app/loading-tasks';
import {useModelAssets} from '../../src/viewport/model-assets';

declare global { interface Window { __audit: unknown; isTauri?: boolean } }

const docs: Record<string, string> = {large: largeSource, small: smallSource};
const footprints: Record<string, {pads: {atMm: [number, number]}[]; boundsMm: number[]}> = {
  ...JSON.parse(largeSource).kicad.footprints,
};

// ---- Synthetic KiCad-like GLB per footprint (metres, like KiCad exports) ----
// One body + one mesh per pin, ~1-3k triangles per part: a conservative
// stand-in for tessellated STEP models (real ones are often far heavier).
const glbCache = new Map<string, Promise<ArrayBuffer>>();
function makeGlb(footprintId: string): Promise<ArrayBuffer> {
  let p = glbCache.get(footprintId);
  if (p) return p;
  p = new Promise<ArrayBuffer>((resolve, reject) => {
    const fp = footprints[footprintId];
    const group = new THREE.Group();
    const [x0, y0, x1, y1] = fp?.boundsMm ?? [-2, -2, 2, 2];
    const w = Math.max(1, x1 - x0) / 1000, d = Math.max(1, y1 - y0) / 1000;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, 0.004, d, 8, 4, 8),
      new THREE.MeshStandardMaterial({color: 0x333344}));
    body.position.set((x0 + x1) / 2000, 0.003, (y0 + y1) / 2000);
    group.add(body);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, d) / 3, 24, 12),
      new THREE.MeshStandardMaterial({color: 0x886644}));
    cap.position.set((x0 + x1) / 2000, 0.006, (y0 + y1) / 2000);
    group.add(cap);
    for (const pad of fp?.pads ?? []) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0003, 0.0003, 0.006, 12),
        new THREE.MeshStandardMaterial({color: 0xcccccc, metalness: 0.8}));
      pin.position.set(pad.atMm[0] / 1000, 0, pad.atMm[1] / 1000);
      group.add(pin);
    }
    new GLTFExporter().parse(group, out => resolve(out as ArrayBuffer), reject, {binary: true});
  });
  glbCache.set(footprintId, p);
  return p;
}

// ---- IPC mocks ----
const ipcCounts: Record<string, number> = {};
let watchLease = 0;
mockWindows('main');
window.isTauri = true;
mockIPC(async (cmd, args) => {
  ipcCounts[cmd] = (ipcCounts[cmd] ?? 0) + 1;
  const a = (args ?? {}) as Record<string, unknown>;
  switch (cmd) {
    case 'load_project': {
      const path = String(a.path);
      return docs[path.includes('small') ? 'small' : 'large'];
    }
    case 'take_pending_project_open': return null;
    case 'list_recovery_snapshots': return [];
    case 'write_recovery_snapshot': case 'discard_recovery_snapshot': return null;
    case 'show_main_window': case 'set_macos_recent_menu': case 'log_client_event': return null;
    case 'detect_pointing_devices': return {hasMouse: true, hasTrackpad: false, available: true};
    case 'start_kicad_watch': return ++watchLease;
    case 'stop_kicad_watch': return null;
    case 'prepare_component_model': {
      await new Promise(r => setTimeout(r, 5));
      // ?nomodels mimics opening the fixture in real Tauri, where its fake
      // KiCad path means no 3D models can be prepared.
      if (location.search.includes('nomodels')) return {status: 'missing', models: [], errors: [], footprint: footprints[String(a.footprint)] ?? null};
      return {status: 'ready', models: [{modelIndex: 0, cacheKey: 'glb:' + String(a.footprint)}], errors: [],
        footprint: footprints[String(a.footprint)] ?? null};
    }
    case 'read_cached_model': return makeGlb(String(a.cacheKey).slice(4));
    case 'routing_cache_load': return null;
    case 'routing_cache_save': case 'routing_cache_clear': case 'cancel_autorouter': return null;
    case 'inspect_kicad_assets': case 'inspect_kicad_project_assets': return null;
    case 'read_application_log': return '';
    default: return null;
  }
}, {shouldMockEvents: true});

// ---- three.js instrumentation ----
type FrameStats = {calls: number; triangles: number; points: number; lines: number; renders: number; renderJsMs: number};
let frame: FrameStats = {calls: 0, triangles: 0, points: 0, lines: 0, renders: 0, renderJsMs: 0};
let lastFrame: FrameStats = frame;
let renderer: THREE.WebGLRenderer | null = null;
let mainScene: THREE.Scene | null = null;
let framesRendered = 0;
// Vite pre-bundles three separately for R3F, so patching the prototype from
// here can miss the app's instance. Patch the live renderer instance instead,
// found through R3F's exported root registry.
function hookRenderer() {
  for (const [, root] of _roots as Map<unknown, {store: {getState(): {gl: THREE.WebGLRenderer; scene: THREE.Scene}}}>) {
    const st = root.store.getState();
    const gl = st.gl as THREE.WebGLRenderer & {__auditHooked?: boolean};
    mainScene = st.scene;
    if (gl.__auditHooked) { renderer = gl; continue; }
    gl.__auditHooked = true;
    renderer = gl;
    const orig = gl.render.bind(gl);
    gl.render = (scene, camera) => {
      const t0 = performance.now();
      orig(scene, camera);
      frame.renderJsMs += performance.now() - t0;
      const r = gl.info.render;
      frame.calls += r.calls; frame.triangles += r.triangles; frame.points += r.points; frame.lines += r.lines; frame.renders++;
    };
  }
}
(function tick() {
  hookRenderer();
  if (frame.renders) { lastFrame = frame; framesRendered++; }
  frame = {calls: 0, triangles: 0, points: 0, lines: 0, renders: 0, renderJsMs: 0};
  requestAnimationFrame(tick);
})();

function sceneCounts() {
  const s = mainScene;
  if (!s) return null;
  let objects = 0, meshes = 0, instanced = 0, instances = 0, lines = 0, groups = 0, visibleMeshes = 0, invisibleHitMeshes = 0, raycastable = 0;
  const geos = new Set<string>(), mats = new Set<string>();
  const byType: Record<string, {meshes: number; triangles: number; hidden: number}> = {};
  s.traverse(o => {
    objects++;
    if ((o as THREE.InstancedMesh).isInstancedMesh) { instanced++; instances += (o as THREE.InstancedMesh).count; }
    if ((o as THREE.Mesh).isMesh) {
      meshes++;
      const m = o as THREE.Mesh;
      geos.add(m.geometry.uuid);
      (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => mats.add(x.uuid));
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (o.visible) visibleMeshes++;
      if (mat && mat.transparent && mat.opacity <= 0.001) invisibleHitMeshes++;
      // A mesh is raycast unless its raycast was replaced with a no-op.
      if (m.raycast === THREE.Mesh.prototype.raycast || m.raycast === THREE.InstancedMesh.prototype.raycast) raycastable++;
    }
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh; const g = m.geometry;
      const tris = (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
      const n = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
      const key = (g.type || 'BufferGeometry') + ((o as THREE.InstancedMesh).isInstancedMesh ? ' (instanced)' : '');
      const b = byType[key] ??= {meshes: 0, triangles: 0, hidden: 0};
      b.meshes++; b.triangles += Math.round(tris * n);
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && mat.transparent && mat.opacity <= 0.001) b.hidden++;
    }
    if ((o as THREE.LineSegments).isLine) lines++;
    if ((o as THREE.Group).isGroup) groups++;
  });
  return {objects, meshes, visibleMeshes, instancedMeshes: instanced, instances, lineObjects: lines, groups,
    invisibleHitMeshes, raycastableMeshes: raycastable, uniqueGeometries: geos.size, uniqueMaterials: mats.size, byType};
}

// ---- store instrumentation ----
let storeUpdates = 0;
useEditor.subscribe(() => { storeUpdates++; });
let modelUpdates = 0;
useModelAssets.subscribe(() => { modelUpdates++; });

function stringifyCost() {
  const doc = useEditor.getState().document;
  const t0 = performance.now();
  let len = 0;
  for (let i = 0; i < 20; i++) len = JSON.stringify(doc).length;
  return {bytes: len, msPerStringify: (performance.now() - t0) / 20};
}

let openCounter = 0;
window.__audit = {
  open: async (name: 'large' | 'small') => {
    await emit('eddycraft:open-project', `/audit/${name}-${++openCounter}.eddy`);
  },
  state: () => {
    const s = useEditor.getState();
    const models = useModelAssets.getState().records;
    const tasks = Object.values(useLoadingTasks.getState().tasks ?? {});
    return {docId: s.document.id, wires: s.document.wires.length, placements: s.document.placements?.length ?? 0,
      tool: s.tool, loadingTasks: tasks.length,
      models: Object.values(models).map(m => m.status)};
  },
  renderer: () => ({
    lastFrame,
    memory: renderer ? {...renderer.info.memory} : null,
    programs: renderer ? (renderer.info.programs?.length ?? null) : null,
    framesRendered,
  }),
  scene: sceneCounts,
  counters: () => ({storeUpdates, modelUpdates, ipc: {...ipcCounts}}),
  stringifyCost,
  r3fState: () => { const first = [..._roots.values()][0] as {store: {getState(): unknown}} | undefined; return first?.store.getState(); },
  editorStore: () => useEditor,
  setTool: (tool: string) => {
    const s = useEditor.getState() as unknown as Record<string, (...x: unknown[]) => unknown>;
    if (tool === 'wire' && typeof s.setTool === 'function') s.setTool('wire');
  },
  canvasRect: () => {
    const c = document.querySelector('canvas');
    const r = c?.getBoundingClientRect();
    return r ? {x: r.x, y: r.y, width: r.width, height: r.height} : null;
  },
};
