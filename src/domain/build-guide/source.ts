import {componentLeadAttachments} from '../component-leads';
import {assemblyBoards, type BoardHole, type BoardInstance, type ProjectDocument} from '../document';
import {electricalForProject, projectNetColor, validElectricalJunction} from '../electrical';
import {footprintOf, throughHolePads} from '../geometry/pad-contacts';
import {displayKiCadNetName, isRoutableKiCadNet} from '../kicad-nets';
import {boardHoleWorld} from '../geometry/board-frames';
import {onSegment} from '../../wiring/engine/geometry';
import type {Vec3} from '../geometry';
import type {WireAnchor} from '../../wiring/model/wire';
import {deriveWirePreparation} from './wire-preparation';

type HoleAddress = Pick<BoardHole, 'column' | 'row'>;
function padPoint(board: BoardInstance, hole: HoleAddress, face: WireAnchor['face']): Vec3 {
  const [x, , z] = boardHoleWorld(board, hole);
  return [x, face === 'top' ? 0.06 : -board.definition.thicknessMm - 0.06, z];
}

export function buildHoleKey(boardId: string, hole: HoleAddress): string {
  return JSON.stringify(['hole', boardId, hole.column, hole.row]);
}

export function buildJointKey(boardId: string, hole: HoleAddress, face: WireAnchor['face']): string {
  return JSON.stringify(['joint', boardId, hole.column, hole.row, face]);
}

export function deriveBuildSource(project: ProjectDocument) {
  const boards = assemblyBoards(project);
  const boardsById = new Map(boards.map(board => [board.id, board]));
  const graph = electricalForProject(project);
  const componentsById = new Map((project.kicad?.components ?? []).map(source => [source.id, source]));
  const leadsByHole = new Map<string, Array<{
    componentId: string;
    reference: string;
    padIndex: number;
    padNumber: string;
    netId: string | null;
  }>>();

  const components = (project.placements ?? []).map(placement => {
    const component = componentsById.get(placement.componentId);
    const footprint = footprintOf(project, placement.componentId);
    const board = boardsById.get(placement.boardId ?? boards[0].id);
    const leads = board && footprint ? componentLeadAttachments(board.definition, placement, footprint)
      .map(attachment => {
        const {padIndex, padNumber, hole} = attachment;
        const pinNet = component?.pins[padNumber] ?? '';
        const lead = {
          componentId: placement.componentId, reference: component?.reference ?? placement.componentId,
          padIndex, padNumber, netId: isRoutableKiCadNet(pinNet) ? pinNet : null,
        };
        const holeKey = buildHoleKey(board.id, hole);
        const contacts = leadsByHole.get(holeKey) ?? [];
        contacts.push(lead);
        leadsByHole.set(holeKey, contacts);
        return {...lead, attachment, holeKey, key: JSON.stringify(['lead', placement.componentId, padIndex])};
      }) : [];
    const attachedPadIndices = new Set(leads.map(lead => lead.padIndex));
    return {
      key: JSON.stringify(['component', placement.componentId]),
      component, footprint, placement, board, leads,
      unattachedPadIndices: throughHolePads(footprint)
        .filter(({padIndex}) => !attachedPadIndices.has(padIndex))
        .map(({padIndex}) => padIndex),
    };
  });

  const describeAnchor = (anchor: WireAnchor, point: Vec3 | undefined) => {
    const board = boardsById.get(anchor.boardId);
    const holeKey = buildHoleKey(anchor.boardId, anchor.hole);
    const pointMm = board ? padPoint(board, anchor.hole, anchor.face) : null;
    // Match the editor's contact tolerance for anchored terminal points.
    const located = !!point && !!pointMm && Math.hypot(
      point[0] - pointMm[0], point[1] - pointMm[1], point[2] - pointMm[2],
    ) < 0.04;
    const pins = located ? leadsByHole.get(holeKey) ?? [] : [];
    const label = pins.length === 1
      ? `${pins[0].reference} pin ${pins[0].padNumber}`
      : `${board?.name ?? anchor.boardId}, hole ${anchor.hole.column + 1}, ${anchor.hole.row + 1}`;
    let displayLabel = label;
    if (pins.length === 1) {
      const {componentId, reference, padNumber} = pins[0];
      const labels = componentsById.get(componentId)?.pinLabels;
      const pinLabel = labels?.[padNumber]?.trim();
      const repeated = pinLabel && Object.entries(labels ?? {}).some(([number, name]) =>
        number !== padNumber && name.trim().toLowerCase() === pinLabel.toLowerCase());
      displayLabel = pinLabel && pinLabel !== '~'
        ? `${reference} ${pinLabel}${repeated ? ` (Pin ${padNumber})` : ''}`
        : `${reference} Pin ${padNumber}`;
    }
    return {anchor, holeKey, faceKey: buildJointKey(anchor.boardId, anchor.hole, anchor.face),
      pins, label, displayLabel, pointMm, located};
  };

  const wires = project.wires.map(wire => {
    const start = describeAnchor(wire.start, wire.points[0]);
    const end = wire.end.kind === 'connected' ? describeAnchor(wire.end.anchor, wire.points.at(-1)) : null;
    const bridgeStart = wire.solderBridgeStart ? describeAnchor(wire.solderBridgeStart, wire.points.at(-2)) : null;
    const netId = graph.wireNets[wire.id] ?? null;
    const netName = netId ? displayKiCadNetName(netId) : null;
    return {
      key: JSON.stringify(['wire', wire.id]),
      wire, start, end, netId, netName, color: projectNetColor(project, netId),
      label: `${start.label} to ${end?.label ?? 'open end'}${netName ? ` (${netName})` : ''}`,
      bridgeStart,
      supportsBottomWiring: start.anchor.face === 'bottom' &&
        (!end || end.anchor.face === 'bottom') && (!bridgeStart || bridgeStart.anchor.face === 'bottom'),
      preparation: deriveWirePreparation(wire, boardsById),
    };
  });

  const wiresById = new Map(project.wires.map(wire => [wire.id, wire]));
  const junctions = (project.junctions ?? []).map(junction => {
    const valid = validElectricalJunction(project, junction);
    const faces: Array<WireAnchor['face']> = [];
    if (valid && junction.kind === 'solderedHole') {
      const board = boardsById.get(junction.boardId)!;
      const wire = wiresById.get(junction.wireIds[0])!;
      for (const face of ['top', 'bottom'] as const) {
        const point = padPoint(board, junction.hole, face);
        if (wire.points.some((end, index) => index > 0 &&
          onSegment(point, wire.points[index - 1], end, 0.36))) faces.push(face);
      }
    }
    return {key: JSON.stringify(['junction', junction.id]), junction, valid, faces};
  });

  type HoleContact = {boardId: string; hole: HoleAddress} & (
    | {kind: 'pin'; componentId: string; padIndex: number}
    | {kind: 'wire'; wireId: string; contact: 'start' | 'end' | 'bridge'; face: WireAnchor['face']}
    | {kind: 'junction'; junctionId: string; wireId: string; faces: readonly WireAnchor['face'][]}
  );
  const contactsByHole = new Map<string, HoleContact[]>();
  const recordContact = (contact: HoleContact) => {
    const key = buildHoleKey(contact.boardId, contact.hole);
    const contacts = contactsByHole.get(key) ?? [];
    contacts.push(contact);
    contactsByHole.set(key, contacts);
  };
  for (const {placement, board, leads} of components) {
    if (!board) continue;
    for (const {attachment, padIndex} of leads) {
      recordContact({kind: 'pin', boardId: board.id, hole: attachment.hole,
        componentId: placement.componentId, padIndex});
    }
  }
  for (const {wire, start, end, bridgeStart} of wires) {
    const contacts = [['start', start], ['end', end], ['bridge', bridgeStart]] as const;
    for (const [contact, location] of contacts) {
      if (!location?.located) continue;
      const {boardId, hole, face} = location.anchor;
      if (contact === 'bridge' && (
        (start.located && start.faceKey === location.faceKey) ||
        (end?.located && end.faceKey === location.faceKey)
      )) continue;
      recordContact({kind: 'wire', boardId, hole, face, wireId: wire.id, contact});
    }
  }
  for (const {junction, valid, faces} of junctions) {
    if (valid && junction.kind === 'solderedHole') {
      recordContact({kind: 'junction', boardId: junction.boardId, hole: junction.hole,
        junctionId: junction.id, wireId: junction.wireIds[0], faces});
    }
  }

  return {boards, components, wires, junctions, contactsByHole};
}
