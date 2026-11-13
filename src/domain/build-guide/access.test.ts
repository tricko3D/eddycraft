import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../document';
import fullTarget from './fixtures/target-assembly.json';
import target from './fixtures/target-wire-excerpt.json';
import {deriveBuildSource} from './source';
import {findBuildAccess} from './access';

describe('Build Guide access findings', () => {
  it('skips a routine shared pad between the saved bridge and wire', () => {
    const project: unknown = structuredClone(target);
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    project.wires = project.wires.slice(0, 2);
    expect(findBuildAccess(deriveBuildSource(project))).toEqual([]);
  });

  it('reports saved routes with a bridge at each end in the full target', () => {
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const findings = findBuildAccess(deriveBuildSource(project));
    const bridgeChains = findings.filter(finding => finding.id.includes('bridge-chain'));
    expect(bridgeChains.length).toBeGreaterThan(0);
    expect(bridgeChains.every(finding => finding.wireIds.length >= 3)).toBe(true);
  });

  it('reports a route crossing underneath a real underside terminal', () => {
    const project: unknown = structuredClone(target);
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const [, wire, obstacle] = project.wires;
    const [x, y, z] = wire.points[1];
    project.wires = [wire, {...obstacle, points: [[x-2,y-1,z],[x+2,y-1,z]]}];
    const findings = findBuildAccess(deriveBuildSource(project));
    expect(findings).toHaveLength(1);
    expect(findings[0].wireIds).toEqual([wire.id, obstacle.id]);
    expect(findings[0].focus).toEqual([x,y-1,z]);
    project.wires = [wire, {...obstacle, points: [[x-2,y-1,z+2],[x+2,y-1,z+2]]}];
    expect(findBuildAccess(deriveBuildSource(project))).toEqual([]);
  });
});
