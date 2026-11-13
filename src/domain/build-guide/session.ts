import type {BuildPlan} from './planner';

export interface BuildSession {
  readonly completedOperationIds: readonly string[];
}

export function completeBuildOperation(plan: BuildPlan, session: BuildSession, operationId: string): BuildSession {
  const operation = plan.operations.find(step => step.id === operationId);
  const completed = new Set(session.completedOperationIds);
  if (!operation || completed.has(operationId) ||
      operation.prerequisites.some(id => !completed.has(id))) return session;
  return {completedOperationIds: [...session.completedOperationIds, operationId]};
}
