import {boardHoleWorld} from '../geometry/board-frames';
import {type ComponentObstacle, segmentEnvelopeRange} from '../../wiring/engine/collisions';
import {add, scaled, subtract, dot, type Vec3} from '../geometry';
import type {deriveBuildSource} from './source';

export interface BuildAccessFinding {
  id: string;
  wireIds: readonly string[];
  componentBounds?: readonly ComponentObstacle[];
  side?: 'component' | 'solder';
  focus: Vec3;
  message: string;
}

/** Look for a routed wire in the straight insertion path of another wire's
 * underside terminal. Ignore finished-design overlaps and shared contacts:
 * those are handled by CAD and the joint planner respectively. */
export function findBuildAccess(source: ReturnType<typeof deriveBuildSource>,
  geometry: {
    bodies?: readonly ComponentObstacle[];
    intersectingPairs?: readonly (readonly [string, string])[];
  } = {},
): BuildAccessFinding[] {
  const findings: BuildAccessFinding[] = [];
  const routes = source.wires.filter(item => item.supportsBottomWiring && !item.wire.solderBridgeStart);
  for (const target of routes) {
    for (const [end, terminal] of [['start', target.start], ['end', target.end]] as const) {
      if (!terminal?.located) continue;
      const tip = end === 'start' ? target.wire.points[0] : target.wire.points.at(-1)!;
      const elbow = end === 'start' ? target.wire.points[1] : target.wire.points.at(-2)!;
      if (Math.hypot(tip[0] - elbow[0], tip[2] - elbow[2]) > 1e-5 || tip[1] <= elbow[1]) continue;
      for (const obstacle of routes) {
        if (target === obstacle || obstacle.start.holeKey === terminal.holeKey ||
            obstacle.end?.holeKey === terminal.holeKey) continue;
        const radius = (target.wire.diameterMm + obstacle.wire.diameterMm) / 2;
        for (let i = 1; i < obstacle.wire.points.length; i++) {
          const from = obstacle.wire.points[i - 1], to = obstacle.wire.points[i];
          if (Math.abs(from[1] - to[1]) > 1e-5 || from[1] >= elbow[1] - radius) continue;
          const segment = subtract(to, from);
          const lengthSquared = dot(segment, segment);
          if (!lengthSquared) continue;
          const offset = dot(subtract(elbow, from), segment) / lengthSquared;
          if (offset <= 0 || offset >= 1) continue;
          const focus = add(from, scaled(segment, offset));
          if (Math.hypot(focus[0] - tip[0], focus[2] - tip[2]) >= radius) continue;
          findings.push({
            id: JSON.stringify(['insertion-path', target.wire.id, end, obstacle.wire.id]),
            wireIds: [target.wire.id, obstacle.wire.id],
            focus,
            message: `Install ${target.label} before ${obstacle.label} if inserting straight into ${terminal.label}. The second wire crosses beneath that terminal’s approach.`,
          });
          break;
        }
      }
    }
  }
  const bridgesAt = new Map<string, typeof source.wires>();
  for (const bridge of source.wires) {
    if (!bridge.bridgeStart?.located || !bridge.end?.located) continue;
    for (const site of [bridge.bridgeStart, bridge.end]) {
      const entries = bridgesAt.get(site.faceKey) ?? [];
      entries.push(bridge);
      bridgesAt.set(site.faceKey, entries);
    }
  }
  for (const route of routes) {
    if (!route.start.located || !route.end?.located) continue;
    const startBridges = bridgesAt.get(route.start.faceKey) ?? [];
    const endBridges = bridgesAt.get(route.end.faceKey) ?? [];
    if (!startBridges.length || !endBridges.length) continue;
    const wireIds = new Set([route.wire.id]);
    for (const bridge of [...startBridges, ...endBridges]) wireIds.add(bridge.wire.id);
    if (wireIds.size < 3) continue;
    findings.push({id: JSON.stringify(['bridge-chain', route.wire.id]), wireIds: [...wireIds],
      focus: route.start.pointMm!,
      message: `${route.label} uses a solder bridge at both ends. Check whether the wire can land directly on either pad to simplify assembly.`});
  }

  const components = new Map(source.components.map(item => [item.placement.componentId, item]));
  const name = (id: string) => components.get(id)?.component?.reference ?? id;
  const bodyById = new Map(geometry.bodies?.map(body => [body.componentId, body]));
  for (const {placement, board, leads} of source.components) {
    if (!board) continue;
    const id = placement.componentId;
    const bent = leads.filter(lead => lead.attachment.bent);
    if (!bent.length) continue;
    findings.push({id: JSON.stringify(['bent-pins', id]), wireIds: [], componentBounds: bodyById.has(id) ? [bodyById.get(id)!] : [],
      side: placement.side === 'top' ? 'component' : 'solder',
      focus: boardHoleWorld(board, bent[0].attachment.hole),
      message: `${name(id)} needs bent pins at ${bent.map(lead => lead.padNumber).join(', ')}. Check that the real leads can bend enough to seat the part.`});
  }

  for (const [a, b] of geometry.intersectingPairs ?? []) {
    const bodyA = bodyById.get(a), bodyB = bodyById.get(b);
    if (!bodyA || !bodyB) continue;
    const low: Vec3 = [Math.max(bodyA.min[0],bodyB.min[0]),Math.max(bodyA.min[1],bodyB.min[1]),Math.max(bodyA.min[2],bodyB.min[2])];
    const high: Vec3 = [Math.min(bodyA.max[0],bodyB.max[0]),Math.min(bodyA.max[1],bodyB.max[1]),Math.min(bodyA.max[2],bodyB.max[2])];
    findings.push({id: JSON.stringify(['body-intersection', a, b]), wireIds: [], componentBounds: [bodyA,bodyB],
      side: components.get(a)?.placement.side === 'bottom' ? 'solder' : 'component',
      focus: scaled(add(low, high), 0.5),
      message: `The 3D bodies of ${name(a)} and ${name(b)} intersect. Check the physical parts or change their placement before assembly.`});
  }

  for (const {wire, label} of source.wires) {
    const side = wire.start.face;
    const overhead = (geometry.bodies ?? []).filter(body =>
      components.get(body.componentId)?.placement.side === side);
    for (const body of overhead) {
      const {componentId, min, max} = body;
      const spaceBelow: ComponentObstacle = {
        componentId,
        min: [min[0], side === 'top' ? 0 : max[1], min[2]],
        max: [max[0], side === 'top' ? min[1] : Infinity, max[2]],
      };
      if (side === 'top' && spaceBelow.max[1] <= spaceBelow.min[1]) continue;
      for (let i = 1; i < wire.points.length; i++) {
        const from = wire.points[i-1], to = wire.points[i];
        if (Math.abs(from[1]-to[1]) > 1e-5) continue;
        // The centreline must pass under the projected body. Leave nearby
        // wires and actual body contact to the normal CAD checks.
        const radius = wire.diameterMm / 2;
        if (side === 'top' ? from[1] + radius >= min[1] : from[1] - radius <= max[1]) continue;
        const span = segmentEnvelopeRange(from, to, spaceBelow, 0);
        if (!span || span[1] - span[0] <= 1e-5) continue;
        const focus = add(from, scaled(subtract(to,from), (span[0]+span[1])/2));
        findings.push({id: JSON.stringify(['under-body', wire.id, componentId]),
          wireIds: [wire.id], componentBounds: [body], side: side === 'top' ? 'component' : 'solder', focus,
          message: `${label} runs beneath ${name(componentId)} on the same board face. Check whether the wire must go in before the component.`});
        break;
      }
    }
  }
  return findings;
}
