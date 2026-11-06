import type { BoardHole, WirePath } from './document';

/**
 * Holes physically occupied by solder.
 * The wire's starting terminal always has solder on both faces, and explicit
 * pass-through holes add further sites. Repeated references are deduplicated.
 *
 * A solder site is physical construction data for rendering only. It does not
 * imply connectivity between independent electrical nets.
 */
export function solderedHoleSites(wire: WirePath): BoardHole[] {
  const sites = new Map<string, BoardHole>();
  for (const hole of [wire.start.hole, ...(wire.throughHoles ?? []).map(joint => joint.hole)]) {
    sites.set(`${hole.column}:${hole.row}`, hole);
  }
  return [...sites.values()];
}
