import {describe, expect, it} from 'vitest';
import {assemblyDemoBoardAngle, componentDemoFrame} from './component-animation';

describe('component assembly playback', () => {
  it('joins alignment to insertion and seats the original pose at the end', () => {
    expect(componentDemoFrame('align', 1).offsetMm).toBe(componentDemoFrame('install-component', 0).offsetMm);
    expect(componentDemoFrame('install-component', 0.5).offsetMm).toBe(2.5);
    expect(componentDemoFrame('install-component', 1).offsetMm).toBe(0);
  });

  it('flips the assembly before solder and exposes only the selected preview amount', () => {
    expect(componentDemoFrame('flip-to-solder', 0.5).boardAngle).toBe(Math.PI / 2);
    expect(componentDemoFrame('flip-to-solder', 1).boardAngle).toBe(componentDemoFrame('solder', 0).boardAngle);
    expect(componentDemoFrame('solder', 0).solderAmount).toBe(0);
    expect(componentDemoFrame('solder', 1).solderAmount).toBe(1);
  });
  it('keeps the board pose from underside placement to wire soldering and bridging', () => {
    for (const kind of ['twist','install-wires','solder','make-bridge'] as const) {
      expect(assemblyDemoBoardAngle(kind,0,false)).toBe(0);
      expect(assemblyDemoBoardAngle(kind,1,false)).toBe(0);
    }
    expect(assemblyDemoBoardAngle('solder',0,true)).toBe(Math.PI);
  });
});
