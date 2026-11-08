import type {BoardDefinition} from '../domain/document';

/** Pick targets coincide with the two real copper pad faces, not the same
 * world Y with a camera-dependent priority. R3F can therefore use the
 * intersection's actual ray distance to select the physically nearer pad.
 */
export type PadFace='top'|'bottom';
const HIT_CENTER_OFFSET_MM=0.05;
const HALO_SURFACE_OFFSET_MM=0.17;

export function padPickY(board:Pick<BoardDefinition,'thicknessMm'>,
  face:PadFace):number {
  return face==='top'?HIT_CENTER_OFFSET_MM:
    -board.thicknessMm-HIT_CENTER_OFFSET_MM;
}
export function padHaloY(board:Pick<BoardDefinition,'thicknessMm'>,
  face:PadFace):number {
  return face==='top'?HALO_SURFACE_OFFSET_MM:
    -board.thicknessMm-HALO_SURFACE_OFFSET_MM;
}
