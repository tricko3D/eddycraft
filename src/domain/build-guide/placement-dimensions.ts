import {holePosition, type BoardHole, type BoardInstance} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import type {Vec3} from '../geometry';
import {boardReferenceMark} from './reference-mark';

export function placementDimensions(board: BoardInstance, hole: BoardHole, bottom = false) {
  const def = board.definition;
  const [width, depth] = boardPhysicalSize(def);
  const {position: [markX, , markZ]} = boardReferenceMark(board);
  const sx = Math.sign(markX), sz = Math.sign(markZ);
  const datum = {column: sx < 0 ? 0 : def.columns - 1, row: sz < 0 ? 0 : def.rows - 1};
  const [x0, , z0] = holePosition(def, datum);
  const [x, , z] = holePosition(def, hole);
  const y = bottom ? -def.thicknessMm - 0.08 : 0.08;
  const xRail = sx * (width / 2 + 3), zRail = sz * (depth / 2 + 3);
  const target: Vec3 = [x, y, z];
  const axes = [
    {axis:'x', from: [x0,y,zRail], to: [x,y,zRail], witnesses: [[x0,y,z0],[x,y,z]],
      pitches: Math.abs(hole.column - datum.column)},
    {axis:'z', from: [xRail,y,z0], to: [xRail,y,z], witnesses: [[x0,y,z0],[x,y,z]],
      pitches: Math.abs(hole.row - datum.row)},
  ] satisfies {axis:'x'|'z'; from:Vec3; to:Vec3; witnesses:[Vec3,Vec3]; pitches:number}[];
  return {
    datum: [x0,y,z0] as Vec3,
    target,
    axes: axes.filter(axis => axis.pitches > 0).map(axis => ({...axis, mm: axis.pitches * def.pitchMm})),
  };
}
