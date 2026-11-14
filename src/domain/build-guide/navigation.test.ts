import {describe, expect, it} from 'vitest';
import {lastWirePreparationStep, moveBuildGuideSubstep, nextBuildGuideStage} from './navigation';

describe('Build Guide navigation', () => {
  it('keeps terms locked until accepted and visits review before assembly', () => {
    expect(nextBuildGuideStage('terms', false)).toBe('terms');
    expect(nextBuildGuideStage('terms', true)).toBe('access');
    expect(nextBuildGuideStage('reference', true)).toBe('assembly');
    expect(nextBuildGuideStage('access', true)).toBe('reference');
    expect(nextBuildGuideStage('assembly', true)).toBe('assembly');
  });

  it('moves both ways and stops at the first and last substep', () => {
    expect(moveBuildGuideSubstep(0, -1, 3)).toBe(0);
    expect(moveBuildGuideSubstep(0, 1, 3)).toBe(1);
    expect(moveBuildGuideSubstep(1, -1, 3)).toBe(0);
    expect(moveBuildGuideSubstep(2, 1, 3)).toBe(2);
    expect(moveBuildGuideSubstep(0, 1, 0)).toBe(0);
  });
  it('finds the last preparation step even for wires that need no bending', () => {
    const operations=[
      {id:'cut-a',taskId:'a',kind:'cut',prerequisites:[]},
      {id:'bend-a',taskId:'a',kind:'bend',prerequisites:['cut-a']},
      {id:'cut-b',taskId:'b',kind:'cut',prerequisites:[]},
      {id:'install-a',taskId:'a',kind:'install-wires',prerequisites:['bend-a']},
    ] as const;
    expect(lastWirePreparationStep(operations,'a')).toBe(1);
    expect(lastWirePreparationStep(operations,'b')).toBe(2);
    expect(lastWirePreparationStep(operations,'missing')).toBe(-1);
  });
});
