import type {BuildOperation, BuildPlan, BuildTask} from './planner';
import type {BuildSession} from './session';

class MinHeap {
  private items: number[] = [];
  private readonly less: (a: number, b: number) => boolean;
  constructor(less: (a: number, b: number) => boolean) { this.less = less; }
  push(value: number) {
    const items = this.items;
    let index = items.length;
    items.push(value);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.less(value, items[parent])) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = value;
  }
  pop(): number | undefined {
    const items = this.items;
    if (!items.length) return undefined;
    const first = items[0];
    const last = items.pop()!;
    if (items.length) {
      let index = 0;
      while (index * 2 + 1 < items.length) {
        let child = index * 2 + 1;
        if (child + 1 < items.length && this.less(items[child + 1], items[child])) child++;
        if (!this.less(items[child], last)) break;
        items[index] = items[child];
        index = child;
      }
      items[index] = last;
    }
    return first;
  }
}

/** Stable Kahn scheduling. Task preference applies only to eligible operations.
 * Each ready node enters two heaps once; lazy deletion keeps O((V+E) log V).
 */
export function scheduleBuildOperations(operations: readonly BuildOperation[], taskIds: readonly string[]) {
  const byId = new Map(operations.map((step, index) => [step.id, index]));
  if (byId.size !== operations.length) throw new Error('Duplicate build operation identity');
  const rank = new Map(taskIds.map((id, index) => [id, index]));
  const less = (a: number, b: number) =>
    (rank.get(operations[a].taskId) ?? taskIds.length) -
      (rank.get(operations[b].taskId) ?? taskIds.length) < 0 ||
    rank.get(operations[a].taskId) === rank.get(operations[b].taskId) && a < b;
  const ready = new MinHeap(less);
  const byTask = new Map<string, MinHeap>();
  const emitted = new Set<number>();
  const outgoing = operations.map(() => [] as number[]);
  const indegree = operations.map(step => new Set(step.prerequisites).size);
  const enqueue = (index: number) => {
    ready.push(index);
    const taskId = operations[index].taskId;
    if (!byTask.has(taskId)) byTask.set(taskId, new MinHeap((a, b) => a < b));
    byTask.get(taskId)!.push(index);
  };
  operations.forEach((step, index) => {
    for (const id of new Set(step.prerequisites)) {
      const dependency = byId.get(id);
      // A missing prerequisite remains unresolved, never silently dropped.
      if (dependency !== undefined) outgoing[dependency].push(index);
    }
    if (!indegree[index]) enqueue(index);
  });
  const take = (heap?: MinHeap) => {
    let index = heap?.pop();
    while (index !== undefined && emitted.has(index)) index = heap?.pop();
    return index;
  };
  const ordered: BuildOperation[] = [];
  let currentTask: string | undefined;
  while (true) {
    const index = take(currentTask === undefined ? undefined : byTask.get(currentTask)) ?? take(ready);
    if (index === undefined) break;
    const step = operations[index];
    emitted.add(index);
    ordered.push(step);
    currentTask = step.taskId;
    for (const dependent of outgoing[index]) if (--indegree[dependent] === 0) enqueue(dependent);
  }
  return {ordered, unresolved: operations.filter((_, index) => !emitted.has(index))};
}

/** Presentation is derived from the timeline, never independently sorted.
 * A resumed task gets an explicit continuation with the same source identity.
 * Operation IDs and dependency IDs remain stable for the completion ledger.
 */
export function groupScheduledTasks(ordered: readonly BuildOperation[], originals: ReadonlyMap<string, BuildTask>) {
  const tasks: (BuildTask & {operationIds: string[]})[] = [];
  const operations: BuildOperation[] = [];
  const seen = new Set<string>();
  for (const step of ordered) {
    let task = tasks.at(-1);
    if (!task || task.sourceTaskId !== step.taskId) {
      const original = originals.get(step.taskId)!;
      const continuation = seen.has(step.taskId);
      task = {...original, sourceTaskId: step.taskId,
        id: continuation ? JSON.stringify([step.taskId, 'continue', step.id]) : step.taskId,
        label: continuation ? `Continue · ${original.label}` : original.label, operationIds: []};
      tasks.push(task);
      seen.add(step.taskId);
    }
    task.operationIds.push(step.id);
    operations.push({...step, taskId: task.id});
  }
  return {tasks, operations};
}

/** Continue forward first, then offer unfinished earlier work after the end. */
export function nextBuildTaskIndex(plan: Pick<BuildPlan, 'tasks' | 'operations'>, session: BuildSession, taskId: string) {
  const completed = new Set(session.completedOperationIds);
  const taskIndex = plan.tasks.findIndex(task => task.id === taskId);
  if (taskIndex < 0) return -1;
  const candidates = [...plan.tasks.slice(taskIndex + 1), ...plan.tasks.slice(0, taskIndex)];
  const next = candidates.find(task => task.operationIds.some(id => !completed.has(id)));
  return next ? plan.operations.findIndex(step => step.taskId === next.id) : -1;
}
