import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../document';
import type {PhysicalWire} from '../../wiring/model/wire';
import target from './fixtures/target-wire-excerpt.json';
import {planBuild} from './planner';
import {projectBuild} from './projection';
import {completeBuildOperation, type BuildSession} from './session';
import {buildJointKey} from './source';

function fixture() {
  const project: unknown = structuredClone(target);
  if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
  const [bridge, first, unrelated] = project.wires;
  const [x, y, z] = first.points[0];
  const second: PhysicalWire = {...first, id: 'shared-end',
    points: [[x, y, z], [x, y - 0.6, z], [x - 2.54, y - 0.6, z], [x - 2.54, y, z]],
    end: {kind: 'connected', anchor: {...first.start,
      hole: {...first.start.hole, column: first.start.hole.column - 1}}}};
  project.wires = [first, second, unrelated];
  return {project, bridge, first, second, unrelated,
    jointKey: buildJointKey(first.start.boardId, first.start.hole, 'bottom')};
}

describe('build plan and physical completion', () => {
  it('twists after each member is prepared, installs the bundle, then solders', () => {
    const {project, first, second, unrelated, jointKey} = fixture();
    const choices = {twistJointKeys: [jointKey]};
    const plan = planBuild(project, choices);
    expect(plan.blocked).toEqual([]);
    expect(planBuild(project, choices).operations).toEqual(plan.operations);
    expect(plan.tasks.filter(task => task.kind === 'wire')).toHaveLength(3);
    const twist = plan.operations.find(step => step.kind === 'twist')!;
    const install = plan.operations.find(step => step.kind === 'install-wires' && step.wireIds?.includes(first.id))!;
    const solder = plan.operations.find(step => step.kind === 'solder' && step.jointKey === jointKey)!;
    expect(twist.wireIds).toEqual([first.id, second.id]);
    expect(twist.prerequisites).toHaveLength(2);
    expect(install.prerequisites).toContain(twist.id);
    expect(solder.prerequisites).toContain(install.id);
    expect(plan.operations.filter(step => step.kind === 'solder' && step.jointKey === jointKey)).toHaveLength(1);

    let session: BuildSession = {completedOperationIds: []};
    expect(completeBuildOperation(plan, session, solder.id)).toBe(session);
    expect(completeBuildOperation(plan, session, twist.id)).toBe(session);
    expect(projectBuild(plan, session, install.id).installedWireIds.size).toBe(0);
    expect(projectBuild(plan, session, install.id).preview).toBe(install);

    for (const step of plan.operations) {
      session = completeBuildOperation(plan, session, step.id);
      const projection = projectBuild(plan, session, plan.operations[0].id);
      if (step === twist) {
        expect(projection.completedTwistJointIds.has(jointKey)).toBe(true);
        expect(projection.installedWireIds.size).toBe(0);
        expect(projection.completedSolderJointIds.has(jointKey)).toBe(false);
      }
      if (step === install) {
        expect(projection.installedWireIds).toEqual(new Set([first.id, second.id]));
        expect(projection.completedSolderJointIds.has(jointKey)).toBe(false);
      }
    }
    expect(session.completedOperationIds).toHaveLength(plan.operations.length);
    expect(projectBuild(plan, session).installedWireIds).toEqual(new Set([first.id, second.id, unrelated.id]));
    expect(projectBuild(plan, session).completedSolderJointIds.has(jointKey)).toBe(true);
    expect(completeBuildOperation(plan, session, solder.id)).toBe(session);
  });

  it('defers solder at both pads until the selected thin bridge is installed', () => {
    const {project, bridge, first, jointKey} = fixture();
    project.wires = [bridge, first];
    const pending = planBuild(project, {twistJointKeys: []});
    expect(pending.blocked).toHaveLength(1);
    expect(pending.operations.some(step => step.kind === 'solder' && step.jointKey === jointKey)).toBe(false);
    const plan = planBuild(project, {twistJointKeys: [], bridgeMethods: new Map([[bridge.id, 'thin-wire']])});
    expect(plan.blocked).toEqual([]);
    const solder = plan.operations.find(step => step.kind === 'solder' && step.jointKey === jointKey)!;
    const installs = plan.operations.filter(step => step.kind === 'install-wires');
    for (const install of installs) expect(solder.prerequisites).toContain(install.id);
  });
});
