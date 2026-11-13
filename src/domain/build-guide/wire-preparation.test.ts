import {describe, expect, it} from 'vitest';
import {assemblyBoards, createDocument} from '../document';
import {boardHoleWorld} from '../geometry/board-frames';
import type {Vec3} from '../geometry';
import type {PhysicalWire} from '../../wiring/model/wire';
import {deriveWirePreparation, reconstructWirePoints} from './wire-preparation';

function fixture() {
  const board = assemblyBoards(createDocument())[0];
  const start = {boardId: board.id, hole: {column: 3, row: 4}, face: 'top' as const};
  const end = {...start, hole: {column: 5, row: 7}};
  const [x, , z] = boardHoleWorld(board, start.hole);
  const [endX, , endZ] = boardHoleWorld(board, end.hole);
  const points: Vec3[] = [
    [x, 0.06, z], [x, 1.06, z], [endX, 1.06, z], [endX, 1.06, endZ], [endX, 0.06, endZ],
  ];
  const wire: PhysicalWire = {
    id: 'test-wire', diameterMm: 0.54, points, start, end: {kind: 'connected', anchor: end},
    exposedIntervals: [
      {segmentIndex: 0, startT: 0, endT: 0.25},
      {segmentIndex: 1, startT: 0.25, endT: 0.75},
      {segmentIndex: 3, startT: 0.5, endT: 1},
    ],
  };
  return {wire, boards: new Map([[board.id, board]])};
}

describe('saved wire preparation', () => {
  it('uses exact source arclength and preserves segment stripping coordinates', () => {
    const {wire, boards} = fixture();
    const snapshot = structuredClone(wire);
    const prep = deriveWirePreparation(wire, boards);
    expect(prep.exposureSource).toBe('saved');
    expect(prep.lengthMm).toBeCloseTo(14.7, 10);
    expect(prep.exposed.map(({segmentIndex, startT, endT}) => ({segmentIndex, startT, endT})))
      .toEqual(wire.exposedIntervals);
    expect(prep.stripSpans[0].endMm).toBeCloseTo(0.25);
    expect(prep.stripSpans[1].startMm).toBeCloseTo(2.27);
    expect(prep.stripSpans[1].endMm).toBeCloseTo(4.81);
    expect(prep.stripSpans[2].startMm).toBeCloseTo(14.2);
    expect(prep.referenceSleeve).toEqual({startMm: 0.25, endMm: prep.stripSpans[1].startMm});
    expect(prep.missingStartExposure).toBe(false);
    expect(prep.missingEndExposure).toBe(false);
    expect(wire).toEqual(snapshot);
  });

  it('keeps terminal turns in the reconstruction and out of the meaningful bend sequence', () => {
    const {wire, boards} = fixture();
    const prep = deriveWirePreparation(wire, boards);
    expect(prep.bends.map(bend => bend.terminal)).toEqual([true, false, true]);
    const middle = prep.bends[1];
    expect(middle.distanceMm).toBeCloseTo(6.08);
    expect(middle.angleRad).toBeCloseTo(Math.PI / 2);
    expect(middle.axis).toEqual([0, -1, 0]);
    const rebuilt = reconstructWirePoints(prep);
    expect(rebuilt).toHaveLength(wire.points.length);
    rebuilt.forEach((point, index) => point.forEach((value, axis) =>
      expect(value).toBeCloseTo(wire.points[index][axis], 8)));
  });

  it('keeps an open vertical tip as a bend and reports missing source data', () => {
    const {wire, boards} = fixture();
    const prep = deriveWirePreparation({...wire, end: {kind: 'open'}, exposedIntervals: undefined}, boards);
    expect(prep.bends.map(bend => bend.terminal)).toEqual([true, false, false]);
    expect(prep.missingEndAnchor).toBe(true);
    expect(prep.missingStartExposure).toBe(false);
    expect(prep.exposureSource).toBe('cadCopper');
    expect(prep.referenceSleeve?.startMm).toBeCloseTo(1.38);
    expect(prep.referenceSleeve?.endMm).toBeCloseTo(prep.lengthMm - 1.38);
  });

  it('reports bare conductor with no stripping action or sleeve', () => {
    const {wire, boards} = fixture();
    const prep = deriveWirePreparation({...wire, construction: 'bareWire'}, boards);
    expect(prep.exposureSource).toBe('bareWire');
    expect(prep.exposed).toHaveLength(4);
    expect(prep.exposed.every(span => span.startT === 0 && span.endT === 1)).toBe(true);
    expect(prep.stripSpans).toEqual([]);
    expect(prep.referenceSleeve).toBeNull();
  });

  it('retains duplicate vertices and flags a reversal with no unique bend plane', () => {
    const {wire, boards} = fixture();
    const points: Vec3[] = [[0, 0, 0], [2, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 2]];
    const prep = deriveWirePreparation({...wire, points}, boards);
    expect(prep.hasDegenerateSegments).toBe(true);
    expect(prep.hasUndefinedBendPlane).toBe(true);
    expect(reconstructWirePoints(prep)).toEqual(points);
  });
});
