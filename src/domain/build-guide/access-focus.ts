import type {Vec3} from '../geometry';
import {segmentEnvelopeRange,type ComponentObstacle} from '../../wiring/engine/collisions';

const clearance = 0.75;

export function findAccessCameraPosition(
  target: Vec3,
  side: 'component' | 'solder',
  obstacles: readonly ComponentObstacle[],
  targetBodies: ReadonlySet<string> = new Set(),
): Vec3 {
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
          // Lens clearance and visibility are different tests. Inflating an
          // entire sightline turns the air beside a pin into a solid wall.
          const lensInside = camera.every((value, axis) =>
            value >= body.min[axis]-clearance && value <= body.max[axis]+clearance);
          if (lensInside) return true;
          const hit = segmentEnvelopeRange(camera, target, body, 0);
          if (!hit) return false;
          // Findings can terminate on/in a pin or intersecting component.
          // Seeing that surface is valid; the camera must remain outside it.
          const targetInside = target.every((value, axis) =>
            value >= body.min[axis] && value <= body.max[axis]);
          const endpointContact = (1-hit[0])*distance <= clearance;
          return !(endpointContact || (targetBodies.has(body.componentId) && targetInside));
        });
        if (!blocked) return camera;
      }
    }
  }
  // A buried finding cannot have an empty sightline to its interior. Still
  // focus its visible exterior from outside the whole assembly, rather than
  // refusing navigation or parking the lens inside the obstructing part.
  const face = obstacles.reduce((height, body) => sign > 0
    ? Math.max(height, body.max[1]) : Math.min(height, body.min[1]), target[1]);
  return [target[0], face + sign * 36, target[2]];
}

