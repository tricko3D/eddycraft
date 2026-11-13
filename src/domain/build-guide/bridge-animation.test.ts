import {describe, expect, it} from 'vitest';
import {assemblyBoards, isProjectDocument} from '../document';
import target from './fixtures/target-wire-excerpt.json';
import {bridgeDemoFrame, bridgePadCenters} from './bridge-animation';

describe('Build Guide bridge playback', () => {
  it('uses the saved pad centers on a flat underside plane', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid bridge fixture');
    const wire = project.wires[0];
    if (!wire.solderBridgeStart || wire.end.kind !== 'connected') throw new Error('Missing bridge anchors');
    const board = assemblyBoards(project)[0];
    const [a,b] = bridgePadCenters(board,[wire.solderBridgeStart.hole,wire.end.anchor.hole]);
    expect(a[1]).toBe(b[1]);
    expect(a[1]).toBeCloseTo(-board.definition.thicknessMm-0.06);
    expect(Math.hypot(b[0]-a[0],b[2]-a[2])).toBeCloseTo(board.definition.pitchMm);
  });

  it.each(['thin-wire','solder-only'] as const)('tins the two pads in order for %s', method => {
    expect(bridgeDemoFrame(0,method)).toMatchObject({firstPad:0,secondPad:0,wire:0,join:0});
    expect(bridgeDemoFrame(0.38,method)).toMatchObject({firstPad:1,secondPad:0,wire:0,join:0});
    expect(bridgeDemoFrame(0.60,method)).toMatchObject({firstPad:1,secondPad:1,wire:0,join:0});
    expect(bridgeDemoFrame(1,method)).toMatchObject({firstPad:1,secondPad:1,wire:method==='thin-wire'?1:0,join:1});
  });

  it('seats the thin wire before soldering its ends', () => {
    const placing = bridgeDemoFrame(0.7,'thin-wire');
    expect(placing.wire).toBeGreaterThan(0);
    expect(placing.wire).toBeLessThan(1);
    expect(placing.join).toBe(0);
    expect(bridgeDemoFrame(0.85,'thin-wire').wire).toBe(1);
    expect(bridgeDemoFrame(0.85,'thin-wire').join).toBeGreaterThan(0);
  });
});
