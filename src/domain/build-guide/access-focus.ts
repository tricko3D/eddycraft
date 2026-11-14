import type {Vec3} from '../geometry';
import {segmentEnvelopeRange,type ComponentObstacle} from '../../wiring/engine/collisions';

const clearance = 0.75;

export function findAccessCameraPosition(
  target: Vec3,
  side: 'component' | 'solder',
  obstacles: readonly ComponentObstacle[],
  targetBodies: ReadonlySet<string> = new Set(),
): Vec3 | undefined {
  const sign = side === 'component' ? 1 : -1;
  // Try the face normal first. Shallower angles can see beneath overhangs.
  for (const elevation of [90, 75, 60, 45, 30, 15, 6]) {
    const angle = elevation * Math.PI / 180;
    const around = elevation === 90 ? 1 : 24;
    for (let index = 0; index < around; index++) {
      const heading = index * 2 * Math.PI / around;
      for (const distance of [36, 24, 16, 9, 54, 80, 120, 180, 250]) {
        const camera: Vec3 = [
          target[0] + Math.cos(angle) * Math.cos(heading) * distance,
          target[1] + sign * Math.sin(angle) * distance,
          target[2] + Math.cos(angle) * Math.sin(heading) * distance,
        ];
        const blocked = obstacles.some(body => {
          const hit = segmentEnvelopeRange(camera, target, body, clearance);
          if (!hit) return false;
          // A collision finding may intentionally point inside the affected
          // body. Its surface can end the sightline, but cannot cover the lens.
          const targetInside = target.every((value, axis) => value >= body.min[axis] && value <= body.max[axis]);
          return !(targetBodies.has(body.componentId) && targetInside && hit[0] * distance > 3);
        });
        if (!blocked) return camera;
      }
    }
  }
  return undefined;
}
