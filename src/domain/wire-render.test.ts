import { describe, expect, it } from 'vitest';
import type { WirePath } from './document';
import { previewWirePieces } from './wire-render';

const committed: WirePath = {
  id: 'w1', netId: null, heading: [1, 0],
  start: { kind: 'boardHole', hole: { column: 11, row: 7 } },
  end: { kind: 'open' },
  points: [[0, 0.06, 0], [0, 1.08, 0], [5.08, 1.08, 0]],
};

describe('wire construction hatch assignment', () => {
  it('keeps the entire committed route opaque, hatching only appended extension', () => {
    const candidate: WirePath = { ...committed,
      points: [[0, 0.06, 0], [0, 1.08, 0], [7.62, 1.08, 0]] };
    const parts = previewWirePieces(committed, candidate);
    expect(parts.map(part => part.construction)).toEqual([false, false, true]);
    expect(parts[1].to[0]).toBeCloseTo(5.08, 6);
    expect(parts[2].from[0]).toBeCloseTo(5.08, 6);
    expect(parts[1].to[1]).toBeCloseTo(1.08, 6);
    expect(parts[2].from[1]).toBeCloseTo(1.08, 6);
    expect(parts[2].to).toEqual([7.62, 1.08, 0]);
  });

  it('hatches a newly bent segment without fading the earlier bend', () => {
    const candidate: WirePath = { ...committed, points: [
      ...committed.points, [5.08, 2.16, 0],
    ] };
    expect(previewWirePieces(committed, candidate).map(part => part.construction))
      .toEqual([false, false, true]);
  });

  it('does not hatch a shortened segment during de-extrusion', () => {
    const candidate: WirePath = { ...committed,
      points: [[0, 0.06, 0], [0, 1.08, 0], [2.54, 1.08, 0]] };
    const parts = previewWirePieces(committed, candidate);
    expect(parts.map(part => part.construction)).toEqual([false, false]);
    expect(parts[1].to).toEqual([2.54, 1.08, 0]);
  });

  it('hatches material that extends past a retracted bend in the opposite direction', () => {
    const candidate: WirePath = { ...committed, points: [
      [0, 0.06, 0], [0, 1.08, 0], [-2.54, 1.08, 0],
    ] };
    expect(previewWirePieces(committed, candidate).map(part => part.construction))
      .toEqual([false, true]);
  });

  it('does not mutate or prematurely commit a pointer-move preview', () => {
    const original = JSON.stringify(committed);
    const unchanged = previewWirePieces(committed, committed);
    expect(unchanged.every(part => !part.construction)).toBe(true);
    expect(JSON.stringify(committed)).toBe(original);
  });

  it('can divide overlapping collinear geometry regardless of traversal direction', () => {
    const backwards: WirePath = { ...committed, points: [
      [0, 0.06, 0], [0, 1.08, 0], [5.08, 1.08, 0], [-2.54, 1.08, 0],
    ] };
    const result = previewWirePieces(committed, backwards);
    expect(result.slice(-2).map(part => part.construction)).toEqual([false, true]);
  });
});
