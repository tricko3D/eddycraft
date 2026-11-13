import {boardHoleWorld} from '../geometry/board-frames';
import type {BoardHole, BoardInstance} from '../document';
import type {Vec3} from '../geometry';

export type BridgeMethod = 'solder-only' | 'thin-wire';
export const BRIDGE_DEMO_MS = 4200;

export function bridgePadCenters(board: BoardInstance, holes: readonly [BoardHole, BoardHole]): [Vec3, Vec3] {
  const pad = (hole: BoardHole): Vec3 => {
    const [x,,z] = boardHoleWorld(board,hole);
    return [x,-board.definition.thicknessMm-0.06,z];
  };
  return [pad(holes[0]),pad(holes[1])];
}

export function bridgeDemoFrame(time: number, method: BridgeMethod) {
  const phase = (start: number, end: number) => Math.max(0,Math.min(1,(time-start)/(end-start)));
  return {
    firstPad: phase(0.18,0.37),
    secondPad: phase(0.40,0.59),
    wire: method==='thin-wire' ? phase(0.61,0.80) : 0,
    join: phase(method==='thin-wire' ? 0.82 : 0.63,0.97),
    highlight: 0.45 + 0.55*(1-phase(0.18,0.64)),
  };
}
