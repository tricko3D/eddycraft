import {add, scaled, subtract, dot, type Vec3} from '../geometry';
import {boardHoleWorld} from '../geometry/board-frames';
import {validateComponentGeometry, type ComponentObstacle} from '../../wiring/engine/collisions';
import type {deriveBuildSource} from './source';

export interface BuildAccessFinding {
  id: string;
  kind: 'component-clearance' | 'shared-hole' | 'wire-crossing';
  wireIds: readonly string[];
  componentIds: readonly string[];
  focus: Vec3;
  message: string;
}

export function findBuildAccess(source: ReturnType<typeof deriveBuildSource>,
  obstacles: readonly ComponentObstacle[],
): BuildAccessFinding[] {
  const findings: BuildAccessFinding[] = [];
  const seen = new Set<string>();
  const componentLabels = new Map(source.components.map(({placement, component}) =>
    [placement.componentId, component?.reference ?? placement.componentId]));
  const wireLabels = new Map(source.wires.map(({wire, label}) => [wire.id, label]));
  for (const {wire, label} of source.wires) {
    for (const {componentId, index} of validateComponentGeometry(wire, obstacles)) {
      if (!componentId) continue;
      const id = JSON.stringify(['component-clearance', wire.id, componentId]);
      if (seen.has(id)) continue;
      seen.add(id);
      findings.push({id, kind: 'component-clearance', wireIds: [wire.id], componentIds: [componentId],
        focus: scaled(add(wire.points[index], wire.points[index + 1]), 0.5),
        message: `${label} passes close to ${componentLabels.get(componentId) ?? componentId}. Check insertion clearance before committing to the build order.`});
    }
  }

  const boards = new Map(source.boards.map(board => [board.id, board]));
  for (const [id, contacts] of source.contactsByHole) {
    const wireIds = [...new Set(contacts.flatMap(contact => contact.kind === 'pin' ? [] : [contact.wireId]))];
    const componentIds = [...new Set(contacts.flatMap(contact => contact.kind === 'pin' ? [contact.componentId] : []))];
    if (wireIds.length === 0 || wireIds.length + componentIds.length < 2) continue;
    const {boardId, hole} = contacts[0];
    const board = boards.get(boardId);
    if (!board) continue;
    const [x, , z] = boardHoleWorld(board, hole);
    const names = [...wireIds.map(wire => wireLabels.get(wire)), ...componentIds.map(id => componentLabels.get(id))];
    findings.push({id, kind: 'shared-hole', wireIds, componentIds,
      focus: [x, -board.definition.thicknessMm, z],
      message: `${names.join(', ')} share hole ${hole.column + 1}, ${hole.row + 1} on ${board.name}. Check that the contacts fit and can be soldered together.`});
  }
  const routed = source.wires.filter(item => !item.wire.solderBridgeStart);
  for (let i = 0; i < routed.length; i++) for (let n = i + 1; n < routed.length; n++) {
    const first = routed[i], second = routed[n];
    const {wire: a} = first, {wire: b} = second;
    let bestDistance = (a.diameterMm + b.diameterMm) / 2 + 0.08;
    let focus: Vec3 | undefined;
    // Interior crossings only. Shared endpoints have their own review.
    for (let j = 1; j < a.points.length; j++) for (let k = 1; k < b.points.length; k++) {
      const from = a.points[j - 1], other = b.points[k - 1];
      const u = subtract(a.points[j], from), v = subtract(b.points[k], other);
      const uu = dot(u, u), vv = dot(v, v), uv = dot(u, v);
      const determinant = uu * vv - uv * uv;
      if (determinant <= 1e-10) continue;
      const separation = subtract(from, other);
      const du = dot(u, separation), dv = dot(v, separation);
      const t = (uv * dv - vv * du) / determinant;
      const q = (uu * dv - uv * du) / determinant;
      if (t <= 1e-5 || t >= 1 - 1e-5 || q <= 1e-5 || q >= 1 - 1e-5) continue;
      const pa = add(from, scaled(u, t)), pb = add(other, scaled(v, q));
      const distance = Math.hypot(...subtract(pa, pb));
      if (distance >= bestDistance) continue;
      bestDistance = distance;
      focus = scaled(add(pa, pb), 0.5);
    }
    if (focus) findings.push({id: JSON.stringify(['wire-crossing', a.id, b.id]), kind: 'wire-crossing',
      wireIds: [a.id, b.id], componentIds: [], focus,
      message: `${first.label} crosses close to ${second.label}. Can both wires be inserted without disturbing the other route?`});
  }
  return findings;
}
