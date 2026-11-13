import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../domain/document';
import {planBuild} from '../domain/build-guide/planner';
import {projectBuild} from '../domain/build-guide/projection';
import target from '../domain/build-guide/fixtures/target-wire-excerpt.json';
import {buildGuideSolderSites} from './build-guide-scene';

describe('read-only build viewport solder sites', () => {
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
