import {describe, expect, it} from 'vitest';
import {isProjectDocument, type PhysicalFootprint} from '../document';
import type {PhysicalWire} from '../../wiring/model/wire';
import target from './fixtures/target-wire-excerpt.json';
import fullTarget from './fixtures/target-assembly.json';
import {planBuild} from './planner';
import {sharedBuildJoints} from './shared-joints';
import {projectBuild} from './projection';
import {completeBuildOperation, type BuildSession, nextReadyTaskSolder} from './session';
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
    const plan = planBuild(project);
    expect(plan.blocked).toEqual([]);
    expect(planBuild(project).operations).toEqual(plan.operations);
    expect(plan.tasks.filter(task => task.kind === 'wire')).toHaveLength(3);
    const twist = plan.operations.find(step => step.kind === 'twist')!;
    const install = plan.operations.find(step => step.kind === 'install-wires' && step.wireIds?.includes(first.id))!;
    const solder = plan.operations.find(step => step.kind === 'solder' && step.jointKey === jointKey)!;
    const guideJoint=sharedBuildJoints(plan).find(joint=>joint.key===jointKey);
    expect(guideJoint?.requirements.map(item=>item.operationId)).toEqual([install.id,install.id,twist.id]);
    expect(guideJoint?.finish).toMatchObject({id:solder.id,taskId:solder.taskId,index:plan.operations.indexOf(solder)});
    expect(guideJoint?.sourceKeys).toEqual(new Set([JSON.stringify(['wire',first.id]),JSON.stringify(['wire',second.id])]));
    expect(twist.wireIds).toEqual([first.id, second.id]);
    expect(twist.prerequisites).toHaveLength(2);
    expect(install.prerequisites).toContain(twist.id);
    expect(solder.prerequisites).toContain(install.id);
    expect(plan.operations.some(step=>step.kind==='flip-to-solder' && step.taskId===install.taskId)).toBe(false);
    expect(plan.operations.filter(step => step.kind === 'solder' && step.jointKey === jointKey)).toHaveLength(1);

    let session: BuildSession = {completedOperationIds: []};
    expect(completeBuildOperation(plan, session, solder.id).completedOperationIds).toEqual([solder.id]);
    expect(completeBuildOperation(plan, session, twist.id).completedOperationIds).toEqual([twist.id]);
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

  it('installs only the confirmed early wire before its obstructing component', () => {
    const {project, first, unrelated, jointKey} = fixture();
    project.wires = [first, unrelated];
    const footprint: PhysicalFootprint = {
      id: 'Test:Pin', anchorPad: '1', boundsMm: [-0.5, -0.5, 0.5, 0.5],
      graphics: [], models: [], pads: [{number: '1', kind: 'thru_hole',
        shape: 'circle', atMm: [0, 0], rotationDeg: 0, sizeMm: [1, 1],
        drillMm: [0.8, 0.8], layers: ['*.Cu']}],
    };
    const componentId = 'obstruction';
    project.kicad = {sourcePath: 'fixture.kicad_pro', schematicPath: 'fixture.kicad_sch',
      cliVersion: '10', netCount: 0, sheets: [], footprints: {[footprint.id]: footprint},
      components: [{id: componentId, reference: 'U1', value: 'Test part',
        footprint: footprint.id, libraryId: footprint.id, sheetPath: '/', pins: {}}]};
    project.placements = [{componentId, anchorHole: first.start.hole,
      rotationQuarterTurns: 0, side: 'top'}];
    const baseline = planBuild(project);
    const plan = planBuild(project, {earlyWires: [{wireId: first.id, componentId}]});
    expect(plan.blocked).toEqual([]);
    const installs = (steps: typeof plan.operations) => steps.flatMap(step =>
      step.kind === 'install-component' && step.componentId ? [step.componentId] :
        step.kind === 'install-wires' ? step.wireIds ?? [] : []);
    expect(installs(baseline.operations)).toEqual([componentId, first.id, unrelated.id]);
    expect(installs(plan.operations)).toEqual([first.id, componentId, unrelated.id]);
    const solder = plan.operations.find(step => step.kind === 'solder' && step.jointKey === jointKey)!;
    expect(solder.prerequisites).toContain(plan.operations.find(step => step.kind === 'install-component')!.id);
    let session: BuildSession = {completedOperationIds: []};
    for (const step of plan.operations) {
      session = completeBuildOperation(plan, session, step.id);
      const scene = projectBuild(plan, session);
      if (step.kind === 'install-wires' && step.wireIds?.includes(first.id)) {
        expect(scene.installedComponentIds.size).toBe(0);
        expect(scene.installedWireIds).toEqual(new Set([first.id]));
        expect(scene.completedSolderJointIds.has(jointKey)).toBe(false);
      }
    }
    expect(projectBuild(plan, session).installedComponentIds).toEqual(new Set([componentId]));
    expect(projectBuild(plan, session).completedSolderJointIds.has(jointKey)).toBe(true);
  });

  it('reaches a component solder pad from the routed target without completing unrelated parts', () => {
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid routed target fixture');
    const plan = planBuild(project, {bridgeMethods: new Map(project.wires.filter(wire=>wire.solderBridgeStart)
      .map(wire=>[wire.id,'solder-only'] as const))});
    const task = plan.tasks.find(item=>item.kind==='component' && plan.operations.some(step=>
      step.taskId===item.id && step.kind==='solder'))!;
    expect(task).toBeDefined();
    let session = {completedOperationIds: [] as readonly string[]};
    expect(nextReadyTaskSolder(plan,session,task.id)).toBe(-1);
    for (const step of plan.operations.filter(step=>step.taskId===task.id &&
      (step.kind==='align'||step.kind==='install-component'))) {
      session=completeBuildOperation(plan,session,step.id);
    }
    const flip=plan.operations[nextReadyTaskSolder(plan,session,task.id)];
    expect(flip?.kind).toBe('flip-to-solder');
    session=completeBuildOperation(plan,session,flip.id);
    expect(plan.operations[nextReadyTaskSolder(plan,session,task.id)]?.kind).toBe('solder');
  });

  it('keeps the reported J3 pin 3 route distinct from its solder bridge', () => {
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid routed target assembly fixture');
    const bridgeMethods = new Map(project.wires.filter(wire => wire.solderBridgeStart)
      .map(wire => [wire.id, 'solder-only'] as const));
    const plan = planBuild(project, {bridgeMethods});
    const task = plan.tasks.find(task => task.label === 'J3 pin 3 to Board 1, hole 27, 33 (ENC_L_SDA)');
    const route = plan.source.wires.find(part => part.key === task?.id);
    expect(route?.wire.construction).toBe('insulated');
    expect(plan.operations.find(operation => operation.taskId === task?.id)?.kind).toBe('cut');
    const adjacent = plan.source.wires.find(part => part.bridgeStart && part.end?.faceKey === route?.end?.faceKey);
    expect(adjacent).toBeDefined();
    const make = plan.operations.find(operation => operation.taskId === adjacent?.key && operation.kind === 'make-bridge');
    expect(make).toMatchObject({bridgeMethod: 'solder-only'});
    const padSteps = plan.operations.filter(operation => make?.prerequisites.includes(operation.id));
    expect(padSteps.some(operation => operation.kind === 'install-wires')).toBe(true);
    expect(padSteps.some(operation => operation.kind === 'solder')).toBe(false);
    expect(plan.operations.some(step=>step.kind==='flip-to-solder' && step.taskId===make?.taskId)).toBe(false);
  });

  it('puts the J3 route visibly before its bridge and never renders future checked work', () => {
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid routed target fixture');
    const bridgeMethods = new Map(project.wires.filter(wire => wire.solderBridgeStart)
      .map(wire => [wire.id, 'solder-only'] as const));
    const plan = planBuild(project, {bridgeMethods});
    expect(plan.blocked).toEqual([]);
    const bridge = plan.tasks.find(task => task.label === 'J3 pin 4 to J3 pin 3 (ENC_L_SDA)')!;
    const route = plan.tasks.find(task => task.label === 'J3 pin 3 to Board 1, hole 27, 33 (ENC_L_SDA)')!;
    expect(bridge).toBeDefined();
    expect(route).toBeDefined();
    expect(plan.tasks.indexOf(route)).toBeLessThan(plan.tasks.indexOf(bridge));
    // The actual sidebar traversal must equal the complete execution timeline.
    expect(plan.tasks.flatMap(task => task.operationIds)).toEqual(plan.operations.map(step => step.id));
    const positions = new Map(plan.operations.map((step, index) => [step.id, index]));
    const expectedWires = new Set<string>();
    const expectedComponents = new Set<string>();
    const expectedBridges = new Set<string>();
    const expectedJoints = new Set<string>();
    const expectedTwists = new Set<string>();
    const confirmed = {completedOperationIds: plan.operations.map(step => step.id)};
    for (const [index, step] of plan.operations.entries()) {
      for (const dependency of step.prerequisites) expect(positions.get(dependency)).toBeLessThan(index);
      for (const session of [{completedOperationIds: []}, confirmed]) {
        const preview = projectBuild(plan, session, step.id, true);
        expect(preview.installedWireIds).toEqual(expectedWires);
        expect(preview.installedComponentIds).toEqual(expectedComponents);
        expect(new Set(preview.completedBridges.keys())).toEqual(expectedBridges);
        expect(preview.completedSolderJointIds).toEqual(expectedJoints);
        expect(preview.completedTwistJointIds).toEqual(expectedTwists);
        expect(preview.preview).toBe(step);
      }
      if (step.kind === 'install-component') expectedComponents.add(step.componentId!);
      if (step.kind === 'install-wires') step.wireIds!.forEach(id => expectedWires.add(id));
      if (step.kind === 'solder') expectedJoints.add(step.jointKey!);
      if (step.kind === 'twist') expectedTwists.add(step.jointKey!);
      if (step.kind === 'make-bridge') {
        expectedBridges.add(step.wireIds![0]);
        const part = plan.source.wires.find(part => part.wire.id === step.wireIds![0])!;
        expectedJoints.add(part.bridgeStart!.faceKey);
        expectedJoints.add(part.end!.faceKey);
      }
    }
    // Returning to the beginning must hide even explicitly completed later objects.
    const beginning = projectBuild(plan, confirmed, plan.operations[0].id, true);
    expect(beginning.installedWireIds.size + beginning.installedComponentIds.size).toBe(0);
    expect(confirmed.completedOperationIds).toHaveLength(plan.operations.length);
  });

  it('completes the full routed target using the thin-wire bridge option', () => {
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid routed target assembly fixture');
    const bridgeMethods = new Map(project.wires.filter(wire => wire.solderBridgeStart)
      .map(wire => [wire.id, 'thin-wire'] as const));
    const plan = planBuild(project, {bridgeMethods});
    expect(plan.blocked).toEqual([]);
    let session: BuildSession = {completedOperationIds: []};
    for (const step of plan.operations) session = completeBuildOperation(plan, session, step.id);
    expect(session.completedOperationIds).toHaveLength(plan.operations.length);
    const scene = projectBuild(plan, session);
    expect(scene.installedWireIds).toEqual(new Set(project.wires.map(wire => wire.id)));
    expect(scene.installedComponentIds).toEqual(new Set(project.placements!.map(part => part.componentId)));
    expect(scene.completedBridges.size).toBe(bridgeMethods.size);
    expect(scene.completedSolderJointIds.size).toBe(plan.source.contactsByHole.size);
  });

  it.each(['thin-wire', 'solder-only'] as const)(
    'places shared contacts before a %s bridge and lets its animation solder the pads', method => {
      const {project, bridge, first, jointKey} = fixture();
      project.wires = [bridge, first];
      expect(planBuild(project).blocked).toHaveLength(1);
      const plan = planBuild(project, {bridgeMethods: new Map([[bridge.id, method]])});
      expect(plan.blocked).toEqual([]);
      expect(plan.operations.some(step => step.kind === 'twist')).toBe(false);
      const make = plan.operations.find(step => step.kind === 'make-bridge')!;
      const solders = plan.operations.filter(step => step.kind === 'solder' && make.prerequisites.includes(step.id));
      expect(solders).toHaveLength(0);
      const routed = plan.operations.find(step => step.kind === 'install-wires' && step.wireIds?.includes(first.id))!;
      expect(make.prerequisites).toContain(routed.id);
      expect(plan.operations.filter(step => step.kind === 'cut' && step.wireIds?.includes(bridge.id)))
        .toHaveLength(method === 'thin-wire' ? 1 : 0);

      let session: BuildSession = {completedOperationIds: []};
      for (const step of plan.operations) {
        if (step === make) {
          const scene = projectBuild(plan, session, make.id);
          expect(scene.completedSolderJointIds.has(jointKey)).toBe(false);
          expect(scene.completedBridges.has(bridge.id)).toBe(false);
          expect(scene.installedWireIds.has(bridge.id)).toBe(false);
        }
        session = completeBuildOperation(plan, session, step.id);
      }
      const scene = projectBuild(plan, session);
      expect(scene.completedBridges.get(bridge.id)).toBe(method);
      expect(scene.installedWireIds.has(bridge.id)).toBe(method === 'thin-wire');
    },
  );
});

