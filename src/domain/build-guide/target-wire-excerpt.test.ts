import {describe, expect, it} from 'vitest';
import {isProjectDocument} from '../document';
import target from './fixtures/target-wire-excerpt.json';
import {deriveBuildSource} from './source';
import {reconstructWirePoints} from './wire-preparation';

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
});
