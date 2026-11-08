import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD, type WirePath } from './document';
import { dragWireRoute, routeThroughHoles } from './route-drag';

// Route geometry is independent from the user's default starter board dimensions.
const WIRE_TEST_BOARD={...DEFAULT_BOARD,id:'wire-test-grid',columns:23,rows:15};
function starter(): WirePath {
  return {
    id: 'wire-1', netId: null, diameterMm: 0.54,
    start: { kind: 'boardHole', hole: { column: 11, row: 7 } },
    end: { kind: 'open' }, heading: [1, 0],
    points: [[0, 0.06, 0], [0, 1.08, 0]],
  };
}
function edit(wire: WirePath, axis: readonly [number, number, number], steps: number) {
  const next = dragWireRoute(wire, axis, steps, WIRE_TEST_BOARD);
  expect(next).not.toBeNull();
  return next!;
}

describe('continuous wire dragging', () => {
  it('extends straight and de-extrudes backward without creating a reverse leg', () => {
    const route = edit(starter(), [1, 0, 0], 4);
    expect(route.points[2]).toEqual([10.16, 1.08, 0]);
    expect(edit(route, [1, 0, 0], -2).points[2]).toEqual([5.08, 1.08, 0]);
    // Grabbing a right-pointing handle and dragging left is also valid.
    expect(edit(starter(), [1, 0, 0], -1).points.at(-1)).toEqual([-2.54, 1.08, 0]);
  });

  it('lets either lateral or vertical arrow work in both directions', () => {
    const source = starter();
    // The right-arrow may go left. The left-arrow may go right.
    expect(edit(source, [0, 0, 1], -2).points.at(-1)).toEqual([0, 1.08, -5.08]);
    expect(edit(source, [0, 0, -1], -2).points.at(-1)).toEqual([0, 1.08, 5.08]);
    // The up-arrow may retract down, the down-arrow may extend up.
    expect(edit(source, [0, 1, 0], -1).points.at(-1)).toEqual([0, 0.54, 0]);
    expect(edit(source, [0, -1, 0], -1).points.at(-1)).toEqual([0, 1.62, 0]);
  });

  it('recomputes from the same drag snapshot when the mouse changes its mind', () => {
    const source = starter();
    const towardRight = edit(source, [0, 0, 1], 3);
    const towardLeft = edit(source, [0, 0, 1], -2);
    const backRight = edit(source, [0, 0, 1], 1);
    expect(towardRight.points.at(-1)).toEqual([0, 1.08, 7.62]);
    expect(towardLeft.points.at(-1)).toEqual([0, 1.08, -5.08]);
    expect(backRight.points.at(-1)).toEqual([0, 1.08, 2.54]);
    expect(source.points).toEqual([[0, 0.06, 0], [0, 1.08, 0]]);
  });

  it('reverses a downward bend into an upward segment in one drag', () => {
    const forward = edit(starter(), [1, 0, 0], 4);
    const bent = edit(forward, [0, -1, 0], 2);
    expect(bent.points[3]).toEqual([10.16, 0, 0]);
    const newRoute = edit(bent, [0, 1, 0], 5);
    expect(newRoute.points[3]).toEqual([10.16, 2.7, 0]);
    expect(newRoute.points).toHaveLength(4);
    expect(bent.points[3]).toEqual([10.16, 0, 0]);
  });

  it('pulling the DOWN handle upward continues past the previous bend without releasing', () => {
    const forward = edit(starter(), [1, 0, 0], 4);
    const bent = edit(forward, [0, -1, 0], 2);
    // Negative direction on the DOWN gizmo means mouse motion upward.
    const reversed = edit(bent, [0, -1, 0], -5);
    expect(reversed.points.at(-1)).toEqual([10.16, 2.7, 0]);
    expect(reversed.points).toHaveLength(4);
  });

  it('crosses the drilled hole in the SAME down drag, soldering at the bottom', () => {
    const atPad = edit(starter(), [0, -1, 0], 2);
    expect(atPad.throughHoles).toEqual([]);
    const insideHole = edit(starter(), [0, -1, 0], 4);
    expect(insideHole.throughHoles).toEqual([]);
    const through = edit(starter(), [0, -1, 0], 6);
    expect(through.points).toEqual([[0, 0.06, 0], [0, -2.16, 0]]);
    expect(through.throughHoles).toEqual([{
      id: 'wire-1:through:11:7:bottom', kind: 'solderedThroughHole',
      hole: { column: 11, row: 7 }, side: 'bottom',
    }]);
    expect(routeThroughHoles(through, DEFAULT_BOARD)).toHaveLength(1);
  });

  it('permits a different aligned hole after a horizontal bend', () => {
    const forward = edit(starter(), [1, 0, 0], 2);
    const through = edit(forward, [0, -1, 0], 6);
    expect(through.points.at(-1)).toEqual([5.08, -2.16, 0]);
    expect(through.throughHoles?.[0].hole).toEqual({ column: 13, row: 7 });
  });

  it('removes solder when pulling the wire back out of the hole', () => {
    const through = edit(starter(), [0, -1, 0], 7);
    expect(through.throughHoles).toHaveLength(1);
    const pulledBack = edit(through, [0, 1, 0], 6);
    expect(pulledBack.points.at(-1)?.[1]).toBeCloseTo(0.54);
    expect(pulledBack.throughHoles).toEqual([]);
  });

  it('rejects solid substrate penetrations away from holes and horizontal routing inside the board', () => {
    const invalid = { ...starter(), points: [[0, 0.06, 0], [1.27, 1.08, 0]] as [number,number,number][] };
    expect(dragWireRoute(invalid, [0, -1, 0], 3, DEFAULT_BOARD)).toBeNull();
    const inside = edit(starter(), [0, -1, 0], 4);
    expect(dragWireRoute(inside, [1, 0, 0], 1, DEFAULT_BOARD)).toBeNull();
  });
});
