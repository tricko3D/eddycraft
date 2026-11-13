import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../document';
import target from './fixtures/target-wire-excerpt.json';
import {deriveBuildSource} from './source';
import {finishedWireDimensions, reconstructWirePoints, wirePreparationFocus, wirePreparationFrame} from './wire-preparation';

describe('saved target.protobo wire geometry', () => {
  it('reads the source project schema and reconstructs the real routes', () => {
    // Untouched saved wire records 0, 1, and 51 from the owner-provided
    // target.protobo. The excerpt keeps the original board frame.
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target project excerpt');
    const snapshot = structuredClone(project);
    const source = deriveBuildSource(project);
    expect(source.wires).toHaveLength(3);
    expect(source.wires.every(wire => wire.supportsBottomWiring)).toBe(true);
    const [bridge, routed, shortRoute] = source.wires;
    expect(bridge.bridgeStart?.holeKey).toBe(bridge.start.holeKey);
    expect(source.contactsByHole.get(bridge.start.holeKey)).toMatchObject([
      {kind: 'wire', wireId: bridge.wire.id, contact: 'start'},
    ]);
    expect(source.contactsByHole.get(bridge.end!.holeKey)).toMatchObject([
      {kind: 'wire', wireId: bridge.wire.id, contact: 'end'},
      {kind: 'wire', wireId: routed.wire.id, contact: 'start'},
    ]);
    expect(bridge.preparation.lengthMm).toBeCloseTo(2.54, 8);
    expect(bridge.preparation.referenceSleeve).toBeNull();
    expect(bridge.preparation.stripSpans).toEqual([]);
    expect(routed.preparation.lengthMm).toBeCloseTo(132.01333333333332, 8);
    expect(routed.preparation.bends.filter(bend => bend.terminal).map(bend => bend.vertexIndex))
      .toEqual([1, 7]);
    expect(routed.preparation.bends.filter(bend => !bend.terminal)).toHaveLength(5);
    expect(shortRoute.preparation.lengthMm).toBeCloseTo(15.173333333333328, 8);
    for (const {wire, start, end, preparation} of source.wires) {
      expect(start.located).toBe(true);
      expect(end?.located).toBe(true);
      const points = reconstructWirePoints(preparation);
      expect(points).toHaveLength(wire.points.length);
      points.forEach((point, index) => point.forEach((value, axis) =>
        expect(value).toBeCloseTo(wire.points[index][axis], 8)));
    }
    for (const {preparation} of [routed, shortRoute]) {
      expect(preparation.exposureSource).toBe('cadCopper');
      expect(preparation.stripSpans[0].startMm).toBe(0);
      expect(preparation.stripSpans.at(-1)?.endMm).toBe(preparation.lengthMm);
      expect(preparation.missingStartExposure).toBe(false);
      expect(preparation.missingEndExposure).toBe(false);
    }
    expect(routed.preparation.referenceSleeve?.startMm).toBeCloseTo(0.7, 8);
    expect(routed.preparation.referenceSleeve?.endMm).toBeCloseTo(routed.preparation.lengthMm - 0.7, 8);
    expect(project).toEqual(snapshot);
  });

  it('previews the real cut, strip, mark and ordered bends without changing arc lengths', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target project excerpt');
    const {wire,preparation} = deriveBuildSource(project).wires[1];
    const cut=wirePreparationFrame(preparation,'cut',1);
    expect(cut.points.at(-1)![0]-cut.points[0][0]).toBeCloseTo(preparation.lengthMm,8);
    expect(cut.insulation).toEqual([{start:0,end:preparation.lengthMm}]);
    const strip=wirePreparationFrame(preparation,'strip',1);
    expect(strip.insulation[0].start).toBeCloseTo(preparation.referenceSleeve!.startMm,8);
    const mark=wirePreparationFrame(preparation,'mark',1);
    expect(mark.markMm).toBeGreaterThan(preparation.referenceSleeve!.startMm);
    expect(mark.markMm).toBeLessThan(preparation.referenceSleeve!.endMm);
    const bends=preparation.bends.filter(bend=>!bend.terminal);
    for (const bend of bends) {
      const before=wirePreparationFrame(preparation,'bend',0,bend.vertexIndex).points;
      const after=wirePreparationFrame(preparation,'bend',1,bend.vertexIndex).points;
      expect(after.slice(0,bend.vertexIndex+1)).toEqual(before.slice(0,bend.vertexIndex+1));
      expect(after[bend.vertexIndex+1]).not.toEqual(before[bend.vertexIndex+1]);
    }
    const final=wirePreparationFrame(preparation,'bend',1,bends.at(-1)!.vertexIndex);
    final.points.forEach((point,index)=>point.forEach((value,axis)=>
      expect(value).toBeCloseTo(wire.points[index][axis]-wire.points[0][axis],8)));
  });
  it('frames the local wire action and looks into the first bend plane', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target project excerpt');
    const {preparation} = deriveBuildSource(project).wires[1];
    const cut = wirePreparationFocus(preparation,'cut');
    cut.detail.at(-1)!.forEach((value,index)=>expect(value).toBeCloseTo(cut.overview.at(-1)![index],8));
    expect(cut.detail.at(-1)![0]-cut.detail[0][0]).toBeCloseTo(5);
    const firstStrip = wirePreparationFocus(preparation,'strip',undefined,0);
    const secondStrip = wirePreparationFocus(preparation,'strip',undefined,1);
    expect(firstStrip.detail[1][0]).toBeLessThan(0);
    expect(secondStrip.detail[1][0]).toBeGreaterThan(0);
    const bend = preparation.bends.find(turn=>!turn.terminal)!;
    const focus = wirePreparationFocus(preparation,'bend',bend.vertexIndex);
    expect(focus.detail).toContainEqual(wirePreparationFrame(preparation,'bend',0,bend.vertexIndex).points[0]);
    const normalAlignment = focus.direction.reduce((sum,value,index)=>sum+value*bend.axis![index],0);
    expect(Math.abs(normalAlignment)).toBeCloseTo(1);
  });
  it('measures the first bend from the tip and later bends from the preceding instructed bend', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target project excerpt');
    const {preparation} = deriveBuildSource(project).wires[1];
    const [first,second,third]=preparation.bends.filter(bend=>!bend.terminal);
    for (const [previous,bend] of [[undefined,first],[first,second],[second,third]] as const) {
      const frame=wirePreparationFrame(preparation,'bend',0,bend.vertexIndex);
      const measurement=frame.bendMeasurement!;
      expect(measurement.reference).toBe(previous ? 'previous bend' : 'wire tip');
      expect(measurement.lengthMm).toBeCloseTo(bend.distanceMm-(previous?.distanceMm ?? 0),8);
      expect(measurement.path[0]).toBe(frame.points[previous?.vertexIndex ?? 0]);
      expect(measurement.path.at(-1)).toBe(frame.points[bend.vertexIndex]);
    }
  });
  it('shows the complete saved route and accounts for the full cut length', () => {
    const project: unknown = target;
    if (!isProjectDocument(project)) throw new Error('Invalid target project excerpt');
    const {wire,preparation}=deriveBuildSource(project).wires[1];
    const frame=wirePreparationFrame(preparation,'finished',1);
    const dimensions=finishedWireDimensions(preparation);
    expect(dimensions.filter(dimension=>dimension.angleDeg!==null)).toHaveLength(
      preparation.bends.filter(bend=>!bend.terminal).length);
    expect(dimensions.reduce((sum,dimension)=>sum+dimension.lengthMm,0)).toBeCloseTo(preparation.lengthMm,8);
    expect(dimensions.at(-1)?.angleDeg).toBeNull();
    expect(dimensions.at(-1)?.path.at(-1)).toEqual(frame.points.at(-1));
    frame.points.forEach((point,index)=>point.forEach((value,axis)=>
      expect(value).toBeCloseTo(wire.points[index][axis]-wire.points[0][axis],8)));
  });
});
