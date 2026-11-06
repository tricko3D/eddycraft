import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD, type PhysicalFootprint, type ComponentPlacement } from './document';
import { componentFrame, padWorldPosition } from './physical-placement';

const footprint: PhysicalFootprint = {
  id: 'Socket:DIP8', anchorPad: '1', graphics: [], models: [],
  boundsMm: [-5,-5,5,5],
  pads: [
    { number:'1', kind:'thru_hole', shape:'circle', atMm:[-3.81,-3.81],
      rotationDeg:0, sizeMm:[1.6,1.6], drillMm:[0.8,0.8], layers:['*.Cu'] },
    { number:'2', kind:'thru_hole', shape:'circle', atMm:[-3.81,-1.27],
      rotationDeg:0, sizeMm:[1.6,1.6], drillMm:[0.8,0.8], layers:['*.Cu'] },
  ],
};
const placement: ComponentPlacement = {
  componentId:'U1', anchorHole:{ column:3, row:4 }, rotationQuarterTurns:0, side:'top',
};

describe('physical footprint transforms', () => {
  it('always aligns pad 1 to the selected board hole', () => {
    const a = padWorldPosition(DEFAULT_BOARD, placement, footprint, '1')!;
    expect(a).toEqual(componentFrame(DEFAULT_BOARD, placement, footprint).position);
    const b = padWorldPosition(DEFAULT_BOARD, placement, footprint, '2')!;
    expect(b[2] - a[2]).toBeCloseTo(2.54);
    expect(b[0]).toBeCloseTo(a[0]);
  });
  it('rotates only about the board normal', () => {
    const turned = { ...placement, rotationQuarterTurns:1 as const };
    const a = padWorldPosition(DEFAULT_BOARD, turned, footprint, '1')!;
    const b = padWorldPosition(DEFAULT_BOARD, turned, footprint, '2')!;
    expect(b[0] - a[0]).toBeCloseTo(2.54);
    expect(b[2]).toBeCloseTo(a[2]);
    expect(a[1]).toBe(0);
  });
  it('mounts on the underside without shifting the anchor hole', () => {
    const inverted = { ...placement, side:'bottom' as const };
    const top = padWorldPosition(DEFAULT_BOARD, placement, footprint, '1')!;
    const bottom = padWorldPosition(DEFAULT_BOARD, inverted, footprint, '1')!;
    expect(bottom[0]).toBe(top[0]);
    expect(bottom[2]).toBe(top[2]);
    expect(bottom[1]).toBe(-DEFAULT_BOARD.thicknessMm);
    expect(componentFrame(DEFAULT_BOARD, inverted, footprint).normal).toBe(-1);
  });
});
