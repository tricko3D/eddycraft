import {displayKiCadNetName} from '../kicad-nets';
import {boardHoleWorld} from '../geometry/board-frames';
import {type ComponentObstacle, segmentEnvelopeRange} from '../../wiring/engine/collisions';
import {add, scaled, subtract, type Vec3} from '../geometry';
import type {deriveBuildSource} from './source';

export interface BuildAccessFinding {
  id: string;
  wireIds: readonly string[];
  componentBounds?: readonly ComponentObstacle[];
  side?: 'component' | 'solder';
  focus: Vec3;
  title: string;
  message: string;
  earlyWire?: {wireId: string; componentId: string};
}

export function findBuildAccess(source: ReturnType<typeof deriveBuildSource>,
  geometry: {
    bodies?: readonly ComponentObstacle[];
    intersectingPairs?: readonly (readonly [string, string])[];
  } = {},
): BuildAccessFinding[] {
  const findings: BuildAccessFinding[] = [];
  const routes = source.wires.filter(item => item.supportsBottomWiring && !item.wire.solderBridgeStart);
  const bridgesAt = new Map<string, typeof source.wires>();
  for (const bridge of source.wires) {
    if (!bridge.bridgeStart?.located || !bridge.end?.located) continue;
    for (const site of [bridge.bridgeStart, bridge.end]) {
      const entries = bridgesAt.get(site.faceKey) ?? [];
      entries.push(bridge);
      bridgesAt.set(site.faceKey, entries);
    }
  }

  const schematicComponents = new Map(source.components.map(item => [item.placement.componentId, item.component]));
  type BridgeSite = NonNullable<(typeof source.wires)[number]['bridgeStart']>;
  const describePins = (site: BridgeSite) => site.pins.map(pin => {
    const schematicNet = schematicComponents.get(pin.componentId)?.pins[pin.padNumber];
    const detail = /^unconnected-\(/i.test(schematicNet ?? '') ? ' (unused in the schematic)' :
      pin.netId ? ` (${displayKiCadNetName(pin.netId)})` : '';
    return `${pin.reference} pin ${pin.padNumber}${detail}`;
  });

  for (const route of routes) {
    if (!route.start.located || !route.end?.located) continue;
    const startBridges = bridgesAt.get(route.start.faceKey) ?? [];
    const endBridges = bridgesAt.get(route.end.faceKey) ?? [];
    if (!startBridges.length || !endBridges.length) continue;
    const bridges = [...new Set([...startBridges, ...endBridges])];
    if (bridges.length < 2) continue;
    const pinBridges = bridges.flatMap(bridge => {
      const first = bridge.bridgeStart!, second = bridge.end!;
      if (!first.pins.length || !second.pins.length) return [];
      return [{first, second,
        message: `A solder bridge ties ${describePins(first).join(' and ')} to ${describePins(second).join(' and ')}.`}];
    });
    const focusBridge = pinBridges[0];
    findings.push({
      id: JSON.stringify(['bridge-chain', route.wire.id]),
      wireIds: [route.wire.id, ...bridges.map(bridge => bridge.wire.id)],
      focus: focusBridge ? scaled(add(focusBridge.first.pointMm!, focusBridge.second.pointMm!), 0.5)
        : route.start.pointMm!,
      title: `${route.netName ?? "Wire"}: Bridges at both ends`,
      message: [
        `${route.label} uses solder bridges at both ends.`,
        ...pinBridges.map(bridge => bridge.message),
        focusBridge ? 'Check that the pins are meant to be connected before building.'
          : 'Check whether the wire can land directly on either pad to simplify assembly.',
      ].join(' '),
    });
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
      title: `${name(id)}: Bent pins`,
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
      title: `${name(a)} and ${name(b)}: Parts overlap`,
      message: `The 3D bodies of ${name(a)} and ${name(b)} intersect. Check the physical parts or change their placement before assembly.`});
  }

  for (const {wire, label, netName, supportsBottomWiring} of source.wires) {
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
          earlyWire: supportsBottomWiring && !wire.solderBridgeStart && wire.end.kind==='connected'
            ? {wireId:wire.id, componentId} : undefined,
          wireIds: [wire.id], componentBounds: [body], side: side === 'top' ? 'component' : 'solder', focus,
          title: `${netName ?? 'Wire'} under ${name(componentId)}`,
          message: `${label} runs beneath ${name(componentId)} on the same board face. Check whether the wire must go in before the component.`});
        break;
      }
    }
  }
  return findings;
}
