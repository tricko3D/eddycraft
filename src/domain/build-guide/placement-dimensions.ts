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

export function placementDimensions(board: BoardInstance, targetGeometry: BoardHole | PlacementOutline, bottom = false,
  edgePins: readonly {hole: BoardHole; padNumber: string}[] = [],
  nearestEdges = false,
) {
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
  const byGap = [...axes].sort((a,b) =>
    Math.max(0,a.gap) - Math.max(0,b.gap) || Number(b.dotSide) - Number(a.dotSide));
  const nearest = byGap[0];
  const nearestPerpendicular = byGap.find(axis => axis.axis !== nearest.axis)!;
  // Placement uses the shortest gap on each axis. Solder retains its
  // dot-side reference for locating an individual joint.
  const reference = outline || nearestEdges ? nearestPerpendicular
    : axes.find(axis => axis.axis !== nearest.axis && axis.dotSide)!;
  const selectedEdges = [nearest, reference];
  const pinDistance = (pin: typeof edgePins[number], edge: typeof nearest) => {
    const [px,,pz] = holePosition(def,pin.hole);
    const along = edge.axis==='x' ? px : pz;
    const boundary = edge.axis==='x' ? edge.from[0] : edge.from[2];
    return Math.abs(boundary-along);
  };
  const edgePin = outline ? [...edgePins].sort((a,b) =>
    pinDistance(a,nearest)-pinDistance(b,nearest) ||
    pinDistance(a,nearestPerpendicular)-pinDistance(b,nearestPerpendicular) ||
    a.hole.column-b.hole.column || a.hole.row-b.hole.row)[0] : undefined;
  if (!edgePin) return {target:hole ? target : undefined, axes:selectedEdges.filter(edge=>edge.mm>1e-6)};

  const [px,,pz] = holePosition(def,edgePin.hole);
  const pinTarget: Vec3 = [px,y,pz];
  return {
    target: pinTarget,
    padNumber: edgePin.padNumber,
    axes: selectedEdges.map(edge => {
      const isX = edge.axis==='x';
      const from: Vec3 = isX ? [edge.from[0],y,pz] : [px,y,edge.from[2]];
      const gridIndex = isX ? edgePin.hole.column : edgePin.hole.row;
      const lastIndex = (isX ? def.columns : def.rows)-1;
      const mm = pinDistance(edgePin,edge);
      return {...edge,from,to:pinTarget,mm,gap:mm,
        pitches:edge.side<0 ? gridIndex : lastIndex-gridIndex};
    }).filter(edge=>edge.mm>1e-6),
  };
}
