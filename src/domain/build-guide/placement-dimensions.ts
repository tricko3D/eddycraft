import {holePosition, type BoardHole, type BoardInstance} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import type {Vec3} from '../geometry';
import {boardReferenceMark} from './reference-mark';

export interface PlacementOutline {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function placementDimensions(board: BoardInstance, targetGeometry: BoardHole | PlacementOutline, bottom = false) {
  const def = board.definition;
  const [width, depth] = boardPhysicalSize(def);
  const {position: [markX, , markZ]} = boardReferenceMark(board);
  const dotX = markX < 0 ? -1 : 1;
  const dotZ = markZ < 0 ? -1 : 1;
  const hole = 'column' in targetGeometry ? targetGeometry : undefined;
  const outline = 'left' in targetGeometry ? targetGeometry : undefined;
  const [x, , z] = hole ? holePosition(def,hole) :
    [(outline!.left+outline!.right)/2,0,(outline!.top+outline!.bottom)/2];
  const y = bottom ? -def.thicknessMm - 0.08 : 0.08;
  const target: Vec3 = [x,y,z];
  const axes = (['x','z'] as const).flatMap(axis => {
    const isX = axis === 'x';
    const dotSide = isX ? dotX : dotZ;
    const halfSize = (isX ? width : depth) / 2;
    const gridIndex = hole && (isX ? hole.column : hole.row);
    const lastIndex = (isX ? def.columns : def.rows) - 1;
    return [dotSide, -dotSide].map(side => {
      const edge = side * halfSize;
      const from: Vec3 = isX ? [edge,y,z] : [x,y,edge];
      const face = outline ? (isX ? (side < 0 ? outline.left : outline.right)
        : (side < 0 ? outline.top : outline.bottom)) : (isX ? x : z);
      const to: Vec3 = isX ? [face,y,z] : [x,y,face];
      const gap = (edge-face)*side;
      return {axis, side, from, to, dotSide: side === dotSide,
        mm: Math.abs(gap), gap,
        pitches: gridIndex===undefined ? undefined : side < 0 ? gridIndex : lastIndex - gridIndex};
    });
  });
  const nearest = [...axes].sort((a,b) => Math.max(0,a.gap) - Math.max(0,b.gap) || Number(b.dotSide) - Number(a.dotSide))[0];
  // A perpendicular dot-side measurement fixes the other coordinate and
  // keeps the marked corner relevant even when the nearest edge is opposite it.
  const reference = axes.find(axis => axis.axis !== nearest.axis && axis.dotSide)!;
  return {target:hole ? target : undefined, axes: [nearest, reference].filter(axis => axis.mm > 1e-6)};
}
