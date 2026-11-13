import {holePosition, type BoardHole, type BoardInstance} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import type {Vec3} from '../geometry';
import {boardReferenceMark} from './reference-mark';

export function placementDimensions(board: BoardInstance, hole: BoardHole, bottom = false) {
  const def = board.definition;
  const [width, depth] = boardPhysicalSize(def);
  const {position: [markX, , markZ]} = boardReferenceMark(board);
  const dotX = markX < 0 ? -1 : 1;
  const dotZ = markZ < 0 ? -1 : 1;
  const [x, , z] = holePosition(def, hole);
  const y = bottom ? -def.thicknessMm - 0.08 : 0.08;
  const target: Vec3 = [x,y,z];
  const axes = (['x','z'] as const).flatMap(axis => {
    const isX = axis === 'x';
    const dotSide = isX ? dotX : dotZ;
    const halfSize = (isX ? width : depth) / 2;
    const gridIndex = isX ? hole.column : hole.row;
    const lastIndex = (isX ? def.columns : def.rows) - 1;
    return [dotSide, -dotSide].map(side => {
      const edge = side * halfSize;
      const from: Vec3 = isX ? [edge,y,z] : [x,y,edge];
      return {axis, side, from, to: target, dotSide: side === dotSide,
        mm: Math.abs(edge - (isX ? x : z)),
        pitches: side < 0 ? gridIndex : lastIndex - gridIndex};
    });
  });
  const nearest = [...axes].sort((a,b) => a.mm - b.mm || Number(b.dotSide) - Number(a.dotSide))[0];
  // A perpendicular dot-side measurement fixes the other coordinate and
  // keeps the marked corner relevant even when the nearest edge is opposite it.
  const reference = axes.find(axis => axis.axis !== nearest.axis && axis.dotSide)!;
  return {target, axes: [nearest, reference].filter(axis => axis.mm > 1e-6)};
}
