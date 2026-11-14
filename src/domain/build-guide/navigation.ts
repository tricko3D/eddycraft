import type {BuildOperation} from './planner';
import {isWirePreparationKind} from './wire-preparation';

export type BuildGuideStage = 'terms' | 'reference' | 'access' | 'assembly' | 'placement-pdf';

export function nextBuildGuideStage(stage: BuildGuideStage, termsAccepted: boolean): BuildGuideStage {
  switch (stage) {
    case 'terms': return termsAccepted ? 'access' : stage;
    case 'reference': return 'assembly';
    case 'access': return 'reference';
    case 'placement-pdf':
    case 'assembly': return stage;
  }
}

export function moveBuildGuideSubstep(index: number, direction: -1 | 1, count: number): number {
  return Math.max(0, Math.min(count - 1, index + direction));
}

export function lastWirePreparationStep(operations: readonly BuildOperation[], taskId: string): number {
  return operations.reduce((index, operation, candidate)=>
    operation.taskId===taskId && isWirePreparationKind(operation.kind) ? candidate : index,-1);
}
