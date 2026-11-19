import type {BoardHole,BoardInstance} from '../document';
import type {Vec3} from '../geometry';
import {boardHoleWorld} from '../geometry/board-frames';

/** Physical underside solder pad in assembly coordinates. A component-solder
 * preview flips the complete board group about world X. */
export function solderGuideFocusPoint(
  board:BoardInstance,hole:BoardHole,boardFlipped:boolean,
):Vec3 {
  const [x,,z]=boardHoleWorld(board,hole);
  const y=-board.definition.thicknessMm-0.08;
  return boardFlipped?[x,-y,-z]:[x,y,z];
}

/** Focus close to the solder joint, not on distant dimension-line endpoints.
 * The existing Build Guide wide-to-close camera animation is left intact. */
export function solderGuideFocusBounds(
  board:BoardInstance,hole:BoardHole,boardFlipped:boolean,
):readonly [Vec3,Vec3] {
  const [x,y,z]=solderGuideFocusPoint(board,hole,boardFlipped);
  return [[x-3,y-0.8,z-3],[x+3,y+0.8,z+3]];
}
