import {describe, expect, it} from 'vitest';
import {moveBuildGuideSubstep, nextBuildGuideStage} from './navigation';

describe('Build Guide navigation', () => {
  it('keeps terms locked until accepted and visits review before assembly', () => {
    expect(nextBuildGuideStage('terms', false)).toBe('terms');
    expect(nextBuildGuideStage('terms', true)).toBe('reference');
    expect(nextBuildGuideStage('reference', true)).toBe('access');
    expect(nextBuildGuideStage('access', true)).toBe('assembly');
    expect(nextBuildGuideStage('assembly', true)).toBe('assembly');
  });

  it('moves both ways and stops at the first and last substep', () => {
    expect(moveBuildGuideSubstep(0, -1, 3)).toBe(0);
    expect(moveBuildGuideSubstep(0, 1, 3)).toBe(1);
    expect(moveBuildGuideSubstep(1, -1, 3)).toBe(0);
    expect(moveBuildGuideSubstep(2, 1, 3)).toBe(2);
    expect(moveBuildGuideSubstep(0, 1, 0)).toBe(0);
  });
});
