import { describe, expect, it } from 'vitest';
import {
  axisFor, extendPoint, nextHeading, projectRayToAxis, samePoint,
} from './geometry';
import { DEFAULT_BOARD, holePosition, isProjectDocument } from './document';

describe('directional wire extrusion', () => {
  it('uses the current wire heading, independent of camera', () => {
    expect(axisFor('forward', [1, 0])).toEqual([1, 0, 0]);
    expect(axisFor('left', [1, 0])).toEqual([0, 0, 1]);
    expect(axisFor('right', [1, 0])).toEqual([0, 0, -1]);
    expect(axisFor('up', [1, 0])).toEqual([0, 1, 0]);
    expect(axisFor('down', [1, 0])).toEqual([0, -1, 0]);
    expect(nextHeading('left', [1, 0])).toEqual([0, 1]);
    expect(nextHeading('up', [0, 1])).toEqual([0, 1]);
  });

  it('extends by exact physical increments', () => {
    expect(extendPoint([0, 1.3, 0], [1, 0], 'forward', 3, 2.54))
      .toEqual([7.62, 1.3, 0]);
    expect(extendPoint([0, 1.3, 0], [1, 0], 'up', 2))
      .toEqual([0, 2.3, 0]);
  });

  it('prevents arbitrary passage through board substrate', () => {
    expect(extendPoint([0, 0.8, 0], [1, 0], 'down', 2)).toBeNull();
    expect(extendPoint([0, 0.8, 0], [1, 0], 'down', 1))
      .toEqual([0, 0.30000000000000004, 0]);
  });

  it('finds axis extrusion distance from pointer ray', () => {
    const amount = projectRayToAxis([4, 8, 0], [0, -1, 0], [0, 0, 0], [1, 0, 0]);
    expect(amount).toBeCloseTo(4);
  });

  it('rejects invalid step counts and handles duplicate points', () => {
    expect(extendPoint([0, 1, 0], [1, 0], 'left', 0)).toBeNull();
    expect(samePoint([1, 2, 3], [1, 2, 3])).toBe(true);
  });
});

describe('board document', () => {
  it('maps holes to millimetre locations', () => {
    expect(holePosition(DEFAULT_BOARD, { column: 11, row: 7 })).toEqual([0, 0, 0]);
    expect(() => holePosition(DEFAULT_BOARD, { column: -1, row: 0 })).toThrow();
  });

  it('rejects unsupported/invalid project data', () => {
    expect(isProjectDocument({ schemaVersion: 99 })).toBe(false);
    expect(isProjectDocument({ schemaVersion: 1, id: 'x', name: 'bad', board: DEFAULT_BOARD, wires: [] })).toBe(true);
  });
});
