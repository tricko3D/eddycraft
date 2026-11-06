import { describe, expect, it } from 'vitest';
import { splitWireNearHandle } from './wire-render';

describe('local wire visibility near CAD handles', () => {
  it('softens only the end portion within the handle radius', () => {
    const pieces = splitWireNearHandle([0, 0, 0], [10, 0, 0], [10, 0, 0], 2);
    expect(pieces).toHaveLength(2);
    expect(pieces[0].nearHandle).toBe(false);
    expect(pieces[0].to[0]).toBeCloseTo(8);
    expect(pieces[1].nearHandle).toBe(true);
    expect(pieces[1].from[0]).toBeCloseTo(8);
    expect(pieces[1].to).toEqual([10, 0, 0]);
  });

  it('keeps both external ends visible when a handle overlaps the middle', () => {
    const pieces = splitWireNearHandle([0, 0, 0], [10, 0, 0], [5, 0, 0], 2);
    expect(pieces).toHaveLength(3);
    expect(pieces.map(part => part.nearHandle)).toEqual([false, true, false]);
    expect(pieces[1].from[0]).toBeCloseTo(3);
    expect(pieces[1].to[0]).toBeCloseTo(7);
  });

  it('leaves other wires fully opaque and does not mutate source points', () => {
    const a = [1, 0, 0] as const;
    const b = [2, 0, 0] as const;
    const parts = splitWireNearHandle(a, b, [100, 0, 0], 2);
    expect(parts).toEqual([{ from: a, to: b, nearHandle: false }]);
    expect(a).toEqual([1, 0, 0]);
  });
});
