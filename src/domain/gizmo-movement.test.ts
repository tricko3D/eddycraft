import { describe, expect, it } from 'vitest';
import { normalizedQuarterTurn, projectedAxisSteps } from './gizmo-movement';

describe('3D component gizmo movement', () => {
  it('snaps both signed axis directions to whole board pitches', () => {
    expect(projectedAxisSteps([23, 0], [12, 0])).toBe(2);
    expect(projectedAxisSteps([-13, 0], [12, 0])).toBe(-1);
    expect(projectedAxisSteps([0, 26], [0, 10])).toBe(3);
    expect(projectedAxisSteps([0, -26], [0, 10])).toBe(-3);
  });
  it('ignores perpendicular motion on a single axis', () => {
    expect(projectedAxisSteps([0, 120], [12, 0])).toBe(0);
    expect(projectedAxisSteps([70, 0], [0, 12])).toBe(0);
  });
  it('handles angled camera projections without shifting the other axis', () => {
    expect(projectedAxisSteps([8, 8], [8, 8])).toBe(1);
    expect(projectedAxisSteps([-16, -16], [8, 8])).toBe(-2);
    expect(projectedAxisSteps([8, -8], [8, 8])).toBe(0);
  });
  it('rejects degenerate edge-on or invalid camera projections', () => {
    expect(projectedAxisSteps([10, 10], [0, 0])).toBeNull();
    expect(projectedAxisSteps([10, 10], [1, 1])).toBeNull();
    expect(projectedAxisSteps([10, 10], [Number.NaN, 8])).toBeNull();
  });
  it('wraps positive and negative Y rotations into quarter turns', () => {
    expect(normalizedQuarterTurn(0)).toBe(0);
    expect(normalizedQuarterTurn(5)).toBe(1);
    expect(normalizedQuarterTurn(-1)).toBe(3);
    expect(normalizedQuarterTurn(-6)).toBe(2);
  });
});
