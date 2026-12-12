/**
 * Generates a large, realistic EddyCraft project for the perf harness.
 * Run with:  npx vite-node audit/perf/generate-project.ts
 *
 * Base: benchmarks/botty-fisher/compact-unrouted.protobo (real KiCad import,
 * 11 parts, 7 footprints, 31x26-hole layout). It is tiled 3x3 onto a
 * 100x80-hole board (99 placed components). Every net inside each tile is
 * then wired pin-to-pin with L-shaped insulated wires on the solder side,
 * using the app's own electrical graph to find the real pin holes.
 * Uses only the app's domain modules; nothing in src/ is modified.
 */
import fs from 'node:fs';
import path from 'node:path';
import {analyzeElectrical} from '../../src/domain/electrical';
import {isProjectDocument, type ProjectDocument} from '../../src/domain/document';
import {anchorPoint} from '../../src/wiring/engine/connections';
import type {PhysicalWire, WireAnchor} from '../../src/wiring/model/wire';

const root = path.resolve(__dirname, '../..');
const base = JSON.parse(fs.readFileSync(path.join(root, 'benchmarks/botty-fisher/compact-unrouted.protobo'), 'utf8')) as ProjectDocument;
const TILE_X = 3, TILE_Z = 3, STEP_C = 33, STEP_R = 26;
const board = {...base.board, id: 'perfboard-large', label: 'Audit large board', columns: 100, rows: 80,
  outlineWidthMm: 100 * 2.54 + 4, outlineDepthMm: 80 * 2.54 + 4};
delete (board as {edgeTabs?: boolean}).edgeTabs;

const kicad = structuredClone(base.kicad!);
kicad.sourcePath = '/audit/large/large.kicad_pro';
const components = [];
const placements = [];
for (let tx = 0; tx < TILE_X; tx++) for (let tz = 0; tz < TILE_Z; tz++) {
  const t = `t${tx}${tz}`;
  for (const c of base.kicad!.components) {
    const pins = Object.fromEntries(Object.entries(c.pins).map(([k, v]) => [k, v ? `${t}/${v}` : v]));
    components.push({...c, id: `${c.id}#${t}`, reference: `${c.reference}_${t}`, pins});
  }
  for (const p of base.placements!) {
    placements.push({...p, componentId: `${p.componentId}#${t}`, boardId: 'board-primary',
      anchorHole: {column: p.anchorHole.column + 2 + tx * STEP_C, row: p.anchorHole.row + 1 + tz * STEP_R}});
  }
}
kicad.components = components;
kicad.netCount = base.kicad!.netCount * TILE_X * TILE_Z;

const doc: ProjectDocument = {
  ...base, id: 'audit-large-0001', name: 'Audit large board',
  board, boardInstances: [{id: 'board-primary', name: 'Board 1', definition: board, positionMm: [0, 0], rotationQuarterTurns: 0}],
  componentBoardAssignments: {}, wires: [], junctions: [], placements, kicad,
};

// Real pin holes from the app's electrical graph.
const graph = analyzeElectrical(doc);
const byNet = new Map<string, {column: number; row: number}[]>();
for (const pin of graph.pins) if (pin.hole && pin.netId) {
  const list = byNet.get(pin.netId) ?? [];
  if (!list.some(h => h.column === pin.hole!.column && h.row === pin.hole!.row)) list.push({column: pin.hole.column, row: pin.hole.row});
  byNet.set(pin.netId, list);
}
let n = 0;
const wires: PhysicalWire[] = [];
for (const [, holes] of byNet) {
  holes.sort((a, b) => a.column - b.column || a.row - b.row);
  for (let i = 1; i < holes.length; i++) {
    const a = holes[i - 1], b = holes[i];
    const start: WireAnchor = {boardId: 'board-primary', hole: a, face: 'bottom'};
    const end: WireAnchor = {boardId: 'board-primary', hole: b, face: 'bottom'};
    const p0 = anchorPoint(doc, start)!, p2 = anchorPoint(doc, end)!;
    const points = (a.column === b.column || a.row === b.row) ? [p0, p2] : [p0, [p2[0], p0[1], p0[2]] as [number, number, number], p2];
    wires.push({id: `audit-wire-${++n}`, diameterMm: 0.54, points, start, end: {kind: 'connected', anchor: end}, construction: 'insulated'});
  }
}
doc.wires = wires;
if (!isProjectDocument(doc)) throw new Error('Generated document fails isProjectDocument');
const out = path.join(root, 'audit/perf/fixtures/large-board.json');
fs.writeFileSync(out, JSON.stringify(doc));
const small: ProjectDocument = {...base, id: 'audit-small-0001', name: 'Audit small board', kicad: {...base.kicad!, sourcePath: '/audit/small/small.kicad_pro'}};
fs.writeFileSync(path.join(root, 'audit/perf/fixtures/small-board.json'), JSON.stringify(small));
const segs = wires.reduce((s, w) => s + w.points.length - 1, 0);
console.log(JSON.stringify({holes: board.columns * board.rows, components: components.length, placements: placements.length,
  footprints: Object.keys(kicad.footprints ?? {}).length, wires: wires.length, wireSegments: segs, bytes: fs.statSync(out).size}));
