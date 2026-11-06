import { describe, expect, it } from 'vitest';
import type { WirePath } from './document';
import { solderedHoleSites } from './solder';

const wire: WirePath = {
  id: 'wireA', netId: null, diameterMm: 0.54,
  start: { kind: 'boardHole', hole: { column: 3, row: 5 } },
  end: { kind: 'open' },
  heading: [1, 0],
  points: [[0, 0.06, 0], [0, 1.08, 0]],
};
describe('physical soldered hole sites', () => {
  it('solders the starting board hole on both visible faces even with no later through route', () => {
    expect(solderedHoleSites(wire)).toEqual([{ column: 3, row: 5 }]);
  });
  it('deduplicates a starting hole that is also a later through-hole junction', () => {
    const withJoints: WirePath = {
      ...wire,
      throughHoles: [
        { id: 'a', kind: 'solderedThroughHole', hole: { column: 3, row: 5 }, side: 'bottom' },
        { id: 'b', kind: 'solderedThroughHole', hole: { column: 8, row: 6 }, side: 'bottom' },
      ],
    };
    expect(solderedHoleSites(withJoints)).toEqual([
      { column: 3, row: 5 },
      { column: 8, row: 6 },
    ]);
  });
});
