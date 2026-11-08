import { describe, expect, it } from 'vitest';
import {
  axisFor, DEFAULT_WIRE_DIAMETER_MM, extendPoint,
  minimumWireCenterHeight, nextHeading, projectRayToAxis, samePoint, stepSize,
} from './geometry';
import { DEFAULT_BOARD, holePosition, isProjectDocument } from './document';

describe('directional wire extrusion', () => {
  it('uses endpoint-local axes regardless of camera orientation', () => {
    expect(axisFor('forward', [1, 0])).toEqual([1, 0, 0]);
    expect(axisFor('backward', [1, 0])).toEqual([-1, 0, 0]);
    expect(axisFor('left', [1, 0])).toEqual([0, 0, 1]);
    expect(axisFor('right', [1, 0])).toEqual([0, 0, -1]);
    expect(axisFor('up', [1, 0])).toEqual([0, 1, 0]);
    expect(axisFor('down', [1, 0])).toEqual([0, -1, 0]);
    expect(nextHeading('left', [1, 0])).toEqual([0, 1]);
    expect(nextHeading('up', [0, 1])).toEqual([0, 1]);
  });

  it('uses hole pitch horizontally and insulated gauge diameter vertically', () => {
    expect(stepSize('forward', 2.54, 0.8)).toBe(2.54);
    expect(stepSize('down', 2.54, 0.8)).toBe(0.8);
    expect(stepSize('up', 2.54)).toBe(DEFAULT_WIRE_DIAMETER_MM);
    expect(extendPoint([0, 1.08, 0], [1, 0], 'forward', 3, 2.54))
      .toEqual([7.62, 1.08, 0]);
    expect(extendPoint([0, 1.08, 0], [1, 0], 'up', 2, 2.54))
      .toEqual([0, 2.16, 0]);
  });

  it('keeps insulation above board without silently routing through holes', () => {
    expect(minimumWireCenterHeight(0.54)).toBeCloseTo(0.3);
    expect(extendPoint([0, 1.08, 0], [1, 0], 'down', 1))
      .toEqual([0, 0.54, 0]);
    expect(extendPoint([0, 1.08, 0], [1, 0], 'down', 2)).toBeNull();
  });

  it('converts ray drag into a distance along the selected axis', () => {
    const amount = projectRayToAxis([4, 8, 0], [0, -1, 0], [0, 0, 0], [1, 0, 0]);
    expect(amount).toBeCloseTo(4);
  });

  it('rejects invalid steps and compares positions robustly', () => {
    expect(extendPoint([0, 1, 0], [1, 0], 'left', 0)).toBeNull();
    expect(samePoint([1, 2, 3], [1, 2, 3])).toBe(true);
  });
});

describe('board document', () => {
  it('maps board holes into millimetres', () => {
    expect(holePosition(DEFAULT_BOARD, { column: (DEFAULT_BOARD.columns-1)/2, row: (DEFAULT_BOARD.rows-1)/2 })).toEqual([0, 0, 0]);
    expect(() => holePosition(DEFAULT_BOARD, { column: -1, row: 0 })).toThrow();
  });

  it('validates new diameters but loads older projects without a diameter', () => {
    const original = { schemaVersion: 1, id: 'x', name: 'old', board: DEFAULT_BOARD, wires: [] };
    expect(isProjectDocument(original)).toBe(true);
    expect(isProjectDocument({ schemaVersion: 99 })).toBe(false);

    const sample = {
      id: 'wire', netId: null, start: { kind: 'boardHole', hole: { column: 0, row: 0 } },
      end: { kind: 'open' }, heading: [1, 0],
      points: [[0, 0.06, 0], [0, 1.08, 0]],
    };
    expect(isProjectDocument({ ...original, wires: [sample] })).toBe(true);
    expect(isProjectDocument({ ...original, wires: [{ ...sample, diameterMm: 0.54 }] })).toBe(true);
    expect(isProjectDocument({ ...original, wires: [{ ...sample, diameterMm: -1 }] })).toBe(false);
  });
});
