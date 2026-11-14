import {describe, expect, it} from 'vitest';
import type {BuildOperation, BuildPlan, BuildTask} from './planner';
import {groupScheduledTasks, nextBuildTaskIndex, scheduleBuildOperations} from './sequence';

const op = (id: string, taskId: string, prerequisites: string[] = []): BuildOperation =>
  ({id, taskId, prerequisites, kind: 'solder'});
const tasks = new Map(['a', 'b', 'c'].map(id => [id,
  {id, kind: 'wire', label: id, operationIds: []} as BuildTask]));

describe('one assembly sequence', () => {
  it('schedules dependencies first, keeps eligible task work together, and exposes continuations', () => {
    const source = [op('a1', 'a'), op('a2', 'a', ['b1']), op('b1', 'b'),
      op('b2', 'b', ['b1']), op('c1', 'c')];
    const result = scheduleBuildOperations(source, [...tasks.keys()]);
    expect(result.unresolved).toEqual([]);
    expect(result.ordered.map(step => step.id)).toEqual(['a1', 'b1', 'b2', 'a2', 'c1']);
    const sequence = groupScheduledTasks(result.ordered, tasks);
    expect(sequence.tasks.map(task => task.label)).toEqual(['a', 'b', 'Continue · a', 'c']);
    expect(sequence.tasks.flatMap(task => task.operationIds)).toEqual(result.ordered.map(step => step.id));
    expect(sequence.operations[3].taskId).toBe(sequence.tasks[2].id);
    expect(sequence.operations[3].prerequisites).toEqual(['b1']);
    expect(sequence.tasks[2].sourceTaskId).toBe('a');
    expect(scheduleBuildOperations(source, [...tasks.keys()])).toEqual(result);
    expect(source[3].taskId).toBe('b');
  });

  it('reports cycle members, missing dependencies, and blocked descendants without inventing an order', () => {
    const source = [op('a1', 'a', ['b1']), op('b1', 'b', ['a1']),
      op('a2', 'a', ['a1']), op('b2', 'b', ['missing']), op('c1', 'c')];
    const result = scheduleBuildOperations(source, [...tasks.keys()]);
    expect(result.ordered.map(step => step.id)).toEqual(['c1']);
    expect(result.unresolved.map(step => step.id)).toEqual(['a1', 'b1', 'a2', 'b2']);
  });

  it('advances to the next visible unfinished task before returning to skipped earlier work', () => {
    const sequence = groupScheduledTasks([op('a1', 'a'), op('b1', 'b'), op('c1', 'c')], tasks);
    const plan = sequence as BuildPlan;
    expect(nextBuildTaskIndex(plan, {completedOperationIds: []}, 'b')).toBe(2);
    expect(nextBuildTaskIndex(plan, {completedOperationIds: ['b1', 'c1']}, 'c')).toBe(0);
    expect(nextBuildTaskIndex(plan, {completedOperationIds: ['a1', 'b1', 'c1']}, 'c')).toBe(-1);
  });
});
