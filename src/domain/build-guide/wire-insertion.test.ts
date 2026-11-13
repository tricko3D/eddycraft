import {describe,expect,it} from 'vitest';
import {isProjectDocument} from '../document';
import target from './fixtures/target-assembly.json';
import {planBuild} from './planner';
import {projectBuild} from './projection';
import {completeBuildOperation,completeBuildTask,nextIncompletePrerequisite,type BuildSession} from './session';
import {wireInsertionOffset,wireInsertionParts} from './wire-insertion';

describe('Build Guide wire insertion',()=>{
  it('approaches the underside, pauses over the holes and seats at the CAD position',()=>{
    expect(wireInsertionOffset(0)).toEqual([0,-9,0]);
    expect(wireInsertionOffset(0.5)).toEqual([0,-2,0]);
    expect(wireInsertionOffset(0.6)).toEqual([0,-2,0]);
    expect(wireInsertionOffset(0.8)[1]).toBeGreaterThan(-2);
    expect(wireInsertionOffset(1)).toEqual([0,0,0]);
  });

  it('previews only the current saved route and installs it once on completion',()=>{
    const project:unknown=target;
    if (!isProjectDocument(project)) throw new Error('Invalid routed fixture');
    const bridgeMethods=new Map(project.wires.filter(wire=>wire.solderBridgeStart)
      .map(wire=>[wire.id,'solder-only'] as const));
    const plan=planBuild(project,{bridgeMethods});
    const stepIndex=plan.operations.findIndex(step=>step.kind==='install-wires');
    const step=plan.operations[stepIndex];
    let session:BuildSession={completedOperationIds:[]};
    const outOfOrder=completeBuildOperation(plan,session,step.id);
    expect(projectBuild(plan,outOfOrder).installedWireIds).toEqual(new Set(step.wireIds));
    for (const earlier of plan.operations.slice(0,stepIndex)) {
      session=completeBuildOperation(plan,session,earlier.id);
    }
    const before=projectBuild(plan,session,step.id);
    expect(before.installedWireIds.size).toBe(0);
    const preview=wireInsertionParts(plan.source.wires,step.wireIds!,before.installedWireIds);
    expect(preview.map(part=>part.wire.id).sort()).toEqual([...step.wireIds!].sort());
    for (const part of preview) {
      expect(part.wire).toBe(project.wires.find(wire=>wire.id===part.wire.id));
      expect(part.start.located).toBe(true);
      expect(part.end?.located).toBe(true);
    }
    const finished=completeBuildOperation(plan,session,step.id);
    const after=projectBuild(plan,finished,step.id);
    expect(after.installedWireIds).toEqual(new Set(step.wireIds));
    expect(wireInsertionParts(plan.source.wires,step.wireIds!,after.installedWireIds)).toEqual([]);
    expect(completeBuildOperation(plan,finished,step.id)).toBe(finished);
  });
  it('keeps completed components, wires and bridges while navigating to a later bridge',()=>{
    const project:unknown=target;
    if (!isProjectDocument(project)) throw new Error('Invalid routed fixture');
    const bridgeMethods=new Map(project.wires.filter(wire=>wire.solderBridgeStart)
      .map(wire=>[wire.id,'solder-only'] as const));
    const plan=planBuild(project,{bridgeMethods});
    const bridges=plan.operations.filter(step=>step.kind==='make-bridge');
    const [first,second]=bridges;
    let session:BuildSession={completedOperationIds:[]};
    const outOfOrder=completeBuildTask(plan,session,first.taskId);
    const projected=projectBuild(plan,outOfOrder,second.id);
    expect(projected.completedBridges.get(first.wireIds![0])).toBe('solder-only');
    expect(projected.completedBridges.has(second.wireIds![0])).toBe(false);
    const bridge=plan.source.wires.find(part=>part.wire.id===first.wireIds![0])!;
    expect(projected.completedSolderJointIds.has(bridge.bridgeStart!.faceKey)).toBe(true);
    expect(projected.completedSolderJointIds.has(bridge.end!.faceKey)).toBe(true);
    expect(projected.installedWireIds.size).toBe(0);
    expect(projected.installedComponentIds.size).toBe(0);
    expect(completeBuildTask(plan,outOfOrder,first.taskId)).toBe(outOfOrder);
    let prerequisite=nextIncompletePrerequisite(plan,session,first);
    while (prerequisite) {
      const updated=completeBuildOperation(plan,session,prerequisite.id);
      expect(updated).not.toBe(session);
      session=updated;
      prerequisite=nextIncompletePrerequisite(plan,session,first);
    }
    const firstIndex=plan.operations.indexOf(first);
    for (const step of plan.operations.slice(0,firstIndex+1)) {
      session=completeBuildOperation(plan,session,step.id);
    }
    const previous=projectBuild(plan,session,first.id);
    const later=projectBuild(plan,session,second.id);
    expect(previous.installedComponentIds.size).toBeGreaterThan(0);
    expect(previous.installedWireIds.size).toBeGreaterThan(0);
    expect(later.installedComponentIds).toEqual(previous.installedComponentIds);
    expect(later.installedWireIds).toEqual(previous.installedWireIds);
    expect(later.completedBridges.get(first.wireIds![0])).toBe('solder-only');
    expect(later.completedBridges.has(second.wireIds![0])).toBe(false);
  });
  it('shows earlier planned assembly in yellow without recording completion',()=>{
    const project:unknown=target;
    if (!isProjectDocument(project)) throw new Error('Invalid routed fixture');
    const bridgeMethods=new Map(project.wires.filter(wire=>wire.solderBridgeStart)
      .map(wire=>[wire.id,'solder-only'] as const));
    const plan=planBuild(project,{bridgeMethods});
    const placements=plan.operations.filter(step=>step.kind==='install-component');
    const [first,second,third,fourth,fifth,sixth]=placements;
    const empty:BuildSession={completedOperationIds:[]};
    const session=completeBuildOperation(plan,empty,first.id);
    const atFifth=projectBuild(plan,session,fifth.id,true);
    expect(atFifth.installedComponentIds).toEqual(new Set([first,second,third,fourth].map(step=>step.componentId)));
    expect(atFifth.unconfirmed.componentIds).toEqual(new Set([second,third,fourth].map(step=>step.componentId)));
    expect(atFifth.installedComponentIds.has(sixth.componentId!)).toBe(false);
    expect(session.completedOperationIds).toEqual([first.id]);

    const bridges=plan.operations.filter(step=>step.kind==='make-bridge');
    const later=projectBuild(plan,session,bridges[1].id,true);
    expect(later.unconfirmed.bridgeIds.has(bridges[0].wireIds![0])).toBe(true);
    expect(later.completedBridges.has(bridges[1].wireIds![0])).toBe(false);
    expect(later.unconfirmed.wireIds.size).toBeGreaterThan(0);
    expect(projectBuild(plan,session,first.id,true).unconfirmed.componentIds.size).toBe(0);
  });
});
