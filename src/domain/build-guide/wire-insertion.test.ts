import {describe,expect,it} from 'vitest';
import {isProjectDocument} from '../document';
import target from './fixtures/target-assembly.json';
import {planBuild} from './planner';
import {projectBuild} from './projection';
import {completeBuildOperation,type BuildSession} from './session';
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
    expect(completeBuildOperation(plan,session,step.id)).toBe(session);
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
});
