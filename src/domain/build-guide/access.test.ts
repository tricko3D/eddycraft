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
    const j3 = bridgeChains.find(finding => finding.message.includes('J3 pin 3 (unused in the schematic)'));
    expect(j3?.message).toContain('A solder bridge ties J3 pin 4 (ENC_L_SDA) to J3 pin 3 (unused in the schematic).');
  });

  it('offers an early-wire choice only for a same-face route beneath a component', () => {
    const project: unknown = structuredClone(fullTarget);
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const source = deriveBuildSource(project);
    const route = source.wires.find(item => item.supportsBottomWiring && !item.bridgeStart)!;
    const component = source.components[0];
    const componentId = component.placement.componentId;
    const segment = route.wire.points.slice(1).map((to,index)=>[route.wire.points[index],to] as const)
      .find(([from,to])=>from[1]===to[1] && Math.hypot(from[0]-to[0],from[2]-to[2])>1)!;
    const [[ax,y,az],[bx,,bz]] = segment;
    const x = (ax+bx)/2, z = (az+bz)/2;
    const bodies = [{componentId, min:[x-0.3,y-4,z-0.3] as const, max:[x+0.3,y-2,z+0.3] as const}];
    expect(findBuildAccess({...source,wires:[route]}, {bodies}).some(finding=>finding.earlyWire)).toBe(false);
    const underside = {...component, placement:{...component.placement,side:'bottom' as const}};
    const finding = findBuildAccess({...source,wires:[route],components:[underside]}, {bodies})
      .find(item=>item.earlyWire);
    expect(finding?.earlyWire).toEqual({wireId:route.wire.id,componentId});
  });

  it('skips an isolated wire crossing below a terminal', () => {
    const project: unknown = structuredClone(target);
    if (!isProjectDocument(project)) throw new Error('Invalid target fixture');
    const [, wire, obstacle] = project.wires;
    const [x, y, z] = wire.points[1];
    project.wires = [wire, {...obstacle, points: [[x-2,y-1,z],[x+2,y-1,z]]}];
    expect(findBuildAccess(deriveBuildSource(project))).toEqual([]);
  });
});
