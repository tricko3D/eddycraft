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

export function nextReadyTaskSolder(plan: BuildPlan, session: BuildSession, taskId: string) {
  const completed = new Set(session.completedOperationIds);
  const ready = (step: BuildPlan['operations'][number]) =>
    step.taskId === taskId && !completed.has(step.id) && step.prerequisites.every(id=>completed.has(id));
  return plan.operations.findIndex(step => (step.kind === 'flip-to-solder' || step.kind === 'solder') && ready(step));
}

/** Return the first missing prerequisite in dependency order, including across tasks. */
export function nextIncompletePrerequisite(plan: BuildPlan, session: BuildSession,
  operation: BuildPlan['operations'][number]) {
  const completed = new Set(session.completedOperationIds);
  const byId = new Map(plan.operations.map(step=>[step.id,step]));
  const pending = [...operation.prerequisites];
  const missing = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (completed.has(id) || missing.has(id)) continue;
    missing.add(id);
    pending.push(...(byId.get(id)?.prerequisites ?? []));
  }
  return plan.operations.find(step=>missing.has(step.id));
}
