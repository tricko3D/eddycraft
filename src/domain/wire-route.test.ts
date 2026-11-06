import { describe, expect, it } from 'vitest';
import type { WirePath } from './document';
import { adjustWireRoute, routeSegments, wireDiameter } from './wire-route';

function starter(diameterMm = 0.54): WirePath {
  return {
    id: 'wire-A', netId: null, diameterMm,
    points: [[0, 0.06, 0], [0, diameterMm * 2, 0]],
    heading: [1, 0], start: { kind: 'boardHole', hole: { column: 0, row: 0 } },
    end: { kind: 'open' },
  };
}
function edit(wire: WirePath, dir: 'forward' | 'left' | 'right' | 'up' | 'down', steps: number) {
  const next = adjustWireRoute(wire, dir, steps, 2.54);
  expect(next).not.toBeNull();
  return next!;
}

describe('polyline wire routing', () => {
  it('uses the physical wire gauge vertically while leaving horizontal pitch unchanged', () => {
    const wire = starter(0.8);
    expect(wireDiameter(wire)).toBe(0.8);
    const up = edit(wire, 'up', 2);
    expect(up.points).toEqual([[0, 0.06, 0], [0, 3.2, 0]]);
    expect(up.points).toHaveLength(2);
    const right = edit(up, 'forward', 3);
    expect(right.points[2]).toEqual([7.62, 3.2, 0]);
  });

  it('coalesces consecutive collinear extrusions and records true bends', () => {
    const original = starter();
    const forward = edit(original, 'forward', 4);
    expect(forward.points).toHaveLength(3);
    const further = edit(forward, 'forward', 2);
    expect(further.points).toHaveLength(3);
    expect(further.points[2]).toEqual([15.24, 1.08, 0]);
    const bend = edit(further, 'left', 2);
    expect(bend.points).toHaveLength(4);
    expect(bend.heading).toEqual([0, 1]);
    const segments = routeSegments(bend);
    expect(segments).toHaveLength(3);
    expect(segments[2].wireId).toBe('wire-A');
    expect(segments[2].index).toBe(2);
    expect(segments[2].from).toEqual(bend.points[2]);
    expect(segments[2].to).toEqual(bend.points[3]);
    // No mutation of the original / previous versions.
    expect(original.points).toHaveLength(2);
    expect(further.points).toHaveLength(3);
  });

  it('de-extrudes on a backward drag, then removes the bend when fully retracted', () => {
    const forward = edit(starter(), 'forward', 4);
    const bend = edit(forward, 'left', 2);
    const shorter = edit(bend, 'forward', -1);
    expect(shorter.points).toHaveLength(4);
    expect(shorter.points[3]).toEqual([10.16, 1.08, 2.54]);
    const backToBend = edit(shorter, 'forward', -1);
    expect(backToBend.points).toHaveLength(3);
    expect(backToBend.heading).toEqual([1, 0]);
    const backwardHorizontal = edit(backToBend, 'forward', -1);
    expect(backwardHorizontal.points[2]).toEqual([7.62, 1.08, 0]);
    // A backwards drag on a perpendicular handle never creates reverse geometry.
    expect(adjustWireRoute(bend, 'left', -1, 2.54)).toBeNull();
  });

  it('uses the down arrow to retract an upward lead rather than add overlapping material', () => {
    const first = starter();
    const lowered = edit(first, 'down', 1);
    expect(lowered.points).toEqual([[0, 0.06, 0], [0, 0.54, 0]]);
    expect(lowered.points).toHaveLength(2);
    expect(adjustWireRoute(lowered, 'down', 1, 2.54)).toBeNull();
    expect(adjustWireRoute(lowered, 'up', -1, 2.54)).toBeNull();
  });

  it('de-extrudes downward segments with reverse drag on down arrow', () => {
    const rising = edit(starter(), 'up', 4);
    const lower = edit(rising, 'down', 2);
    expect(lower.points).toHaveLength(2);
    expect(lower.points[1][1]).toBeCloseTo(2.16);
  });

  it('does not permit negative steps, zero steps or a wire that enters the board', () => {
    expect(adjustWireRoute(starter(), 'left', -2, 2.54)).toBeNull();
    expect(adjustWireRoute(starter(), 'down', 5, 2.54)).toBeNull();
    expect(adjustWireRoute(starter(), 'up', 0, 2.54)).toBeNull();
  });
});
