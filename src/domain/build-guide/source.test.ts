import {describe, expect, it} from 'vitest';
import {assemblyBoards, createDocument, type PhysicalFootprint} from '../document';
import {boardHoleWorld} from '../geometry/board-frames';
import type {Vec3} from '../geometry';
import type {PhysicalWire, WireAnchor} from '../../wiring/model/wire';
import {buildHoleKey, buildJointKey, deriveBuildSource} from './source';

function fixture() {
  const project = createDocument();
  const primary = assemblyBoards(project)[0];
  const secondary = {
    ...primary, id: 'secondary', name: 'Board 2',
    positionMm: [200, 10] as [number, number], rotationQuarterTurns: 1 as const,
  };
  project.boardInstances = [primary, secondary];
  const hole = {column: 3, row: 4};
  const otherHole = {column: 5, row: 4};
  const footprint: PhysicalFootprint = {
    id: 'Test:Pin', anchorPad: '1', boundsMm: [-0.5, -0.5, 0.5, 0.5],
    models: [], graphics: [],
    pads: [{number: '1', kind: 'thru_hole', shape: 'circle', atMm: [0, 0],
      rotationDeg: 0, sizeMm: [1.4, 1.4], drillMm: [0.8, 0.8], layers: ['*.Cu']}],
  };
  project.kicad = {
    sourcePath: 'fixture.kicad_pro', schematicPath: 'fixture.kicad_sch',
    cliVersion: '10', netCount: 1, sheets: [], footprints: {[footprint.id]: footprint},
    components: ['U1', 'U2'].map(reference => ({
      id: reference.toLowerCase(), reference, value: 'Test part',
      footprint: footprint.id, libraryId: footprint.id, sheetPath: '/', pins: {'1': '/SIGNAL'},
    })),
  };
  project.placements = [
    {componentId: 'u1', anchorHole: hole, rotationQuarterTurns: 0, side: 'top'},
    {componentId: 'u2', boardId: secondary.id, anchorHole: hole, rotationQuarterTurns: 0, side: 'bottom'},
  ];
  const start: WireAnchor = {boardId: primary.id, hole, face: 'bottom'};
  const end: WireAnchor = {boardId: primary.id, hole: otherHole, face: 'bottom'};
  const [x, , z] = boardHoleWorld(primary, hole);
  const [toX, , toZ] = boardHoleWorld(primary, otherHole);
  const surface = -primary.definition.thicknessMm - 0.06;
  const points: Vec3[] = [[x, surface, z], [x, surface - 0.54, z],
    [toX, surface - 0.54, toZ], [toX, surface, toZ]];
  const wire: PhysicalWire = {id: 'w1', diameterMm: 0.54, start, end: {kind: 'connected', anchor: end}, points};
  project.wires = [wire];
  project.netColors = {'/SIGNAL': '#112233'};
  return {project, primary, secondary, hole, wire};
}

describe('build source identities', () => {
  it('qualifies holes by board and pad-face keys by face', () => {
    const {project, primary, secondary, hole} = fixture();
    const source = deriveBuildSource(project);
    const [first, second] = source.components.map(component => component.leads[0]);
    expect(first.holeKey).toBe(buildHoleKey(primary.id, hole));
    expect(second.holeKey).toBe(buildHoleKey(secondary.id, hole));
    expect(first.holeKey).not.toBe(second.holeKey);
    expect(buildJointKey(primary.id, hole, 'top')).not.toBe(buildJointKey(primary.id, hole, 'bottom'));
    expect(source.wires[0].start.pins.map(pin => pin.componentId)).toEqual(['u1']);
    expect(source.components[0].placement).toBe(project.placements![0]);
  });

  it('describes a physical endpoint separately from the wider net', () => {
    const {project, wire} = fixture();
    const [result] = deriveBuildSource(project).wires;
    expect(result.wire).toBe(wire);
    expect(result.netId).toBe('/SIGNAL');
    expect(result.netName).toBe('SIGNAL');
    expect(result.color).toBe('#112233');
    expect(result.label).toBe('U1 pin 1 to Board 1, hole 6, 5 (SIGNAL)');
    expect(result.end?.pins).toEqual([]);
  });

  it('flags a stale anchor without claiming its pin as a direct contact', () => {
    const {project, wire} = fixture();
    project.wires = [{...wire, points: [[100, 100, 100], ...wire.points.slice(1)]}];
    const [result] = deriveBuildSource(project).wires;
    expect(result.start.located).toBe(false);
    expect(result.start.pins).toEqual([]);
    expect(result.start.label).toBe('Board 1, hole 4, 5');
  });

  it('groups all installed participants needed at a physical hole across both faces', () => {
    const {project, primary, secondary, hole, wire} = fixture();
    const [x, , z] = boardHoleWorld(primary, hole);
    const otherSide: PhysicalWire = {
      ...wire, id: 'top-wire', start: {...wire.start, face: 'top'},
      end: {kind: 'open'}, points: [[x, 0.06, z], [x, 0.7, z]],
    };
    project.wires = [...project.wires, otherSide];
    const source = deriveBuildSource(project);
    expect(source.contactsByHole.get(buildHoleKey(primary.id, hole))).toMatchObject([
      {kind: 'pin', componentId: 'u1', padIndex: 0},
      {kind: 'wire', wireId: wire.id, face: 'bottom', contact: 'start'},
      {kind: 'wire', wireId: otherSide.id, face: 'top', contact: 'start'},
    ]);
    expect(source.contactsByHole.get(buildHoleKey(secondary.id, hole))).toMatchObject([
      {kind: 'pin', componentId: 'u2', padIndex: 0},
    ]);
  });

  it('preserves both possible faces for an explicit through-hole contact without a saved face', () => {
    const {project, primary, wire} = fixture();
    const hole = {column: 8, row: 8};
    const [x, , z] = boardHoleWorld(primary, hole);
    project.wires = [{...wire, points: [[x, 0.06, z], [x, -primary.definition.thicknessMm - 0.06, z]]}];
    project.junctions = [{id: 'tap', kind: 'solderedHole', wireIds: [wire.id], boardId: primary.id, hole}];
    const [joint] = deriveBuildSource(project).junctions;
    expect(joint.valid).toBe(true);
    expect(joint.faces).toEqual(['top', 'bottom']);
  });
});
