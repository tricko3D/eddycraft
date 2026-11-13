import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../document';
import target from './fixtures/target-wire-excerpt.json';
import {deriveBuildSource} from './source';
import {findBuildAccess} from './access';

describe('Build Guide access findings', () => {
  it('focuses an interior crossing between wire paths', () => {
    const project: unknown = structuredClone(target);
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const [, a, b] = project.wires;
    project.wires = [
      {...a, points: [[-2,-2,0],[2,-2,0]]},
      {...b, points: [[0,-2.6,-2],[0,-2.6,2]]},
    ];
    const finding = findBuildAccess(deriveBuildSource(project), []).find(item => item.kind === 'wire-crossing');
    expect(finding?.wireIds).toEqual([a.id,b.id]);
    expect(finding?.focus).toEqual([0,-2.3,0]);
  });

  it('names the saved bridge and routed wire at their exact shared hole', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const source = deriveBuildSource(project);
    const [bridge, wire] = source.wires;
    const finding = findBuildAccess(source, []).find(item => item.kind === 'shared-hole');
    expect(finding?.wireIds).toEqual([bridge.wire.id, wire.wire.id]);
    expect(finding?.message).toContain(wire.label);
    expect(finding?.focus).toEqual([wire.start.pointMm![0], -project.board.thicknessMm, wire.start.pointMm![2]]);
  });
});
