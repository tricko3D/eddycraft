import {add, scaled, subtract, dot, type Vec3} from '../geometry';
import type {deriveBuildSource} from './source';

export interface BuildAccessFinding {
  id: string;
  wireIds: readonly string[];
  focus: Vec3;
  message: string;
}

/** Look for a routed wire in the straight insertion path of another wire's
 * underside terminal. Ignore finished-design overlaps and shared contacts:
 * those are handled by CAD and the joint planner respectively. */
export function findBuildAccess(source: ReturnType<typeof deriveBuildSource>): BuildAccessFinding[] {
  const findings: BuildAccessFinding[] = [];
  const routes = source.wires.filter(item => item.supportsBottomWiring && !item.wire.solderBridgeStart);
  for (const target of routes) {
    for (const [end, terminal] of [['start', target.start], ['end', target.end]] as const) {
      if (!terminal?.located) continue;
      const tip = end === 'start' ? target.wire.points[0] : target.wire.points.at(-1)!;
      const elbow = end === 'start' ? target.wire.points[1] : target.wire.points.at(-2)!;
      if (Math.hypot(tip[0] - elbow[0], tip[2] - elbow[2]) > 1e-5 || tip[1] <= elbow[1]) continue;
      for (const obstacle of routes) {
        if (target === obstacle || obstacle.start.holeKey === terminal.holeKey ||
            obstacle.end?.holeKey === terminal.holeKey) continue;
        const radius = (target.wire.diameterMm + obstacle.wire.diameterMm) / 2;
        for (let i = 1; i < obstacle.wire.points.length; i++) {
          const from = obstacle.wire.points[i - 1], to = obstacle.wire.points[i];
          if (Math.abs(from[1] - to[1]) > 1e-5 || from[1] >= elbow[1] - radius) continue;
          const segment = subtract(to, from);
          const lengthSquared = dot(segment, segment);
          if (!lengthSquared) continue;
          const offset = dot(subtract(elbow, from), segment) / lengthSquared;
          if (offset <= 0 || offset >= 1) continue;
          const focus = add(from, scaled(segment, offset));
          if (Math.hypot(focus[0] - tip[0], focus[2] - tip[2]) >= radius) continue;
          findings.push({
            id: JSON.stringify(['insertion-path', target.wire.id, end, obstacle.wire.id]),
            wireIds: [target.wire.id, obstacle.wire.id],
            focus,
            message: `Install ${target.label} before ${obstacle.label} if inserting straight into ${terminal.label}. The second wire crosses beneath that terminal’s approach.`,
          });
          break;
        }
      }
    }
  }
  return findings;
}
