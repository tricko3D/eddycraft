import type {Vec3} from '../geometry';
import type {deriveBuildSource} from './source';

type WireSource = ReturnType<typeof deriveBuildSource>['wires'][number];

export const WIRE_INSERTION_MS = 2600;

export function wireInsertionOffset(time: number): Vec3 {
  // Pause over the aligned holes before lowering the leads into the board.
  const ease = (value: number) => {
    const t = Math.max(0,Math.min(1,value));
    return t*t*(3-2*t);
  };
  const clearance=(1-ease((time-0.12)/0.37))*7+(1-ease((time-0.60)/0.36))*2;
  return [0,0-clearance,0];
}

export function wireInsertionParts(wires: readonly WireSource[], wireIds: readonly string[],
  installedWireIds: ReadonlySet<string>) {
  return wires.filter(part=>wireIds.includes(part.wire.id) && !installedWireIds.has(part.wire.id));
}
