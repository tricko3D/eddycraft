import {describe, expect, it} from 'vitest';
import {assemblyBoards, createDocument} from '../document';
import {rotateBoardVector} from '../board-assembly';
import {boardReferenceMark, referenceMarkFrame, REFERENCE_MARK_DURATION} from './reference-mark';

describe('board reference mark', () => {
  it('selects the far corner on the component surface for each board rotation', () => {
    const board = assemblyBoards(createDocument())[0];
    for (const rotationQuarterTurns of [0, 1, 2, 3] as const) {
      const {position: [x, y, z], radius} = boardReferenceMark({...board, rotationQuarterTurns});
      const [worldX, worldZ] = rotateBoardVector(x, z, rotationQuarterTurns);
      expect(worldX).toBeLessThan(0);
      expect(worldZ).toBeLessThan(0);
      expect(y).toBeGreaterThan(0);
      expect(radius).toBeGreaterThan(0);
    }
  });

  it('leaves a full flat mark after the marker lifts away', () => {
    expect(referenceMarkFrame(0).dotScale).toBeCloseTo(0);
    expect(referenceMarkFrame(0.675).dotScale).toBeCloseTo(0.5);
    const end = referenceMarkFrame(REFERENCE_MARK_DURATION);
    expect(end.dotScale).toBe(1);
    expect(end.markerVisible).toBe(false);
    expect(end.markerPosition[1]).toBeGreaterThan(0);
  });
});
