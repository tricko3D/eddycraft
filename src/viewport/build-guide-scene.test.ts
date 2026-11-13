import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../domain/document';
import {planBuild} from '../domain/build-guide/planner';
import {projectBuild} from '../domain/build-guide/projection';
import target from '../domain/build-guide/fixtures/target-wire-excerpt.json';
import {buildGuidePreview, buildGuideWireLayers, buildGuideSolderSites} from './build-guide-scene';

describe('read-only build viewport', () => {
  it('keeps future routes and bridges out of a partial preview', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const snapshot = structuredClone(project);
    expect(buildGuideWireLayers(project, buildGuidePreview(project, 'empty')))
      .toEqual({installed: [], solderBridges: []});
    const partial = buildGuidePreview(project, 'partial');
    const layers = buildGuideWireLayers(project, partial);
    expect(layers.installed).toEqual([project.wires[1]]);
    expect(layers.installed[0]).toBe(project.wires[1]);
    expect(layers.solderBridges).toEqual([]);
    expect(partial.completedTwistJointIds.size).toBe(0);
    // The free pad of the first bridge can be tinned before the first route
    // goes in. Its shared pad and the bridge itself must still wait.
    const freePad = project.wires[0].solderBridgeStart!;
    expect(buildGuideSolderSites(project,partial,{components:true,wires:true})
      .map(({hole})=>hole)).toEqual([freePad.hole]);
    expect(buildGuideWireLayers(project, buildGuidePreview(project, 'complete')))
      .toEqual({installed: project.wires.slice(1), solderBridges: [project.wires[0]]});
    expect(project).toEqual(snapshot);
  });

  it('renders completed pads once even when they share a bridge and wire', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const plan = planBuild(project, {bridgeMethods: new Map([[project.wires[0].id, 'solder-only']])});
    expect(plan.blocked).toEqual([]);
    const layers = {components: true, wires: true};
    const empty = projectBuild(plan, {completedOperationIds: []});
    expect(buildGuideSolderSites(project, empty, layers)).toEqual([]);
    const finished = projectBuild(plan, {completedOperationIds: plan.operations.map(step => step.id)});
    expect(buildGuideSolderSites(project, finished, layers)).toHaveLength(plan.source.contactsByHole.size);
    expect(buildGuideSolderSites(project, finished, {...layers, wires: false})).toEqual([]);
    expect(finished.installedWireIds.has(project.wires[0].id)).toBe(false);
    expect(finished.completedBridges.get(project.wires[0].id)).toBe('solder-only');
  });
});
