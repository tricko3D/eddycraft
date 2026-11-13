import type {BuildPlan} from './planner';

export interface BuildSession {
  readonly completedOperationIds: readonly string[];
}

export function completeBuildOperation(plan: BuildPlan, session: BuildSession, operationId: string): BuildSession {
  const operation = plan.operations.find(step => step.id === operationId);
  const completed = new Set(session.completedOperationIds);
  if (!operation || completed.has(operationId)) return session;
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

export function completeBuildTask(plan: BuildPlan, session: BuildSession, taskId: string): BuildSession {
  const task = plan.tasks.find(item=>item.id===taskId);
  if (!task) return session;
  const completed = new Set(session.completedOperationIds);
  const remaining = task.operationIds.filter(id=>!completed.has(id));
  return remaining.length ? {completedOperationIds:[...session.completedOperationIds,...remaining]} : session;
}

export function setBuildOperationsChecked(session: BuildSession, operationIds: readonly string[],
  checked: boolean): BuildSession {
  const completed = new Set(session.completedOperationIds);
  for (const id of operationIds) {
    if (checked) completed.add(id);
    else completed.delete(id);
  }
  if (completed.size===session.completedOperationIds.length) return session;
  return {completedOperationIds:[...completed]};
}
