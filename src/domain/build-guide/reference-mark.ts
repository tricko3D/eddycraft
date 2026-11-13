import {boardPhysicalSize, rotateBoardVector} from '../board-assembly';
import type {BoardInstance} from '../document';
import type {Vec3} from '../geometry';

/** Match the initial isometric view used by the CAD viewport. */
export const INITIAL_CAD_CAMERA = [62, 75, 74] as const;

export function boardReferenceMark(board: BoardInstance): {position: Vec3; radius: number} {
  const [width, depth] = boardPhysicalSize(board.definition);
  const [cameraX, cameraZ] = rotateBoardVector(
    INITIAL_CAD_CAMERA[0], INITIAL_CAD_CAMERA[2], -board.rotationQuarterTurns,
  );
  const inset = Math.min(2, width / 4, depth / 4);
  return {
    position: [Math.sign(-cameraX) * (width / 2 - inset), 0.025,
      Math.sign(-cameraZ) * (depth / 2 - inset)],
    radius: Math.min(0.8, inset * 0.55),
  };
}

export const REFERENCE_MARK_DURATION = 1.65;

export function referenceMarkFrame(time: number) {
  const press = Math.max(0, Math.min(1, (time - 0.45) / 0.45));
  const lift = Math.max(0, Math.min(1, (time - 0.9) / 0.55));
  return {
    markerVisible: time < REFERENCE_MARK_DURATION,
    markerPosition: [0.65 * press, 9 * (1 - Math.max(0, Math.min(1, time / 0.45))) + 11 * lift, 0] as Vec3,
    dotScale: Math.max(0.001, press),
  };
}
