import type {BoardDefinition,ComponentPlacement,PhysicalFootprint} from './document';
import {componentLeadAttachments} from './component-leads';
type Point=[number,number,number];

export interface TrimBox {min:Point;max:Point}
/** Footprint-local volumes, before component mirroring/rotation. Imported pin
 * tails are cut halfway into the substrate. The actual pad/hole attachment
 * decides eligibility; neither a mesh name nor a guessed net grants access.
 * The upper half, bodies, SMD/NPTH pads and staged pins remain untouched. */
export function pinTrimColumns(board:BoardDefinition,placement:ComponentPlacement,
  footprint:PhysicalFootprint):TrimBox[] {
  const radius=board.holeRadiusMm;
  return componentLeadAttachments(board,placement,footprint).map(attachment=>{
    const [x,z]=footprint.pads[attachment.padIndex].atMm;
    return {min:[x-radius,-Infinity,z-radius],
      max:[x+radius,-board.thicknessMm/2,z+radius]};
  });
}

/** Exact box difference, producing disjoint conservative obstacle pieces.
 * Subtraction precedes wire-radius inflation, so the sides of a cutout still
 * enforce clearance. Never remove a complete multi-pin/body mesh. */
export function subtractTrimBox(box:TrimBox,cut:TrimBox):TrimBox[] {
  const low=box.min.map((v,k)=>Math.max(v,cut.min[k])) as Point;
  const high=box.max.map((v,k)=>Math.min(v,cut.max[k])) as Point;
  if(low.some((v,k)=>v>=high[k]))return [box];
  const pieces:TrimBox[]=[];
  const rest:TrimBox={min:[...box.min],max:[...box.max]};
  for(const axis of [0,1,2] as const){
    if(rest.min[axis]<low[axis]){
      const max:Point=[...rest.max];max[axis]=low[axis];
      pieces.push({min:[...rest.min],max});rest.min[axis]=low[axis];
    }
    if(rest.max[axis]>high[axis]){
      const min:Point=[...rest.min];min[axis]=high[axis];
      pieces.push({min,max:[...rest.max]});rest.max[axis]=high[axis];
    }
  }
  return pieces;
}
export function trimmedObstacleBoxes(box:TrimBox,cuts:readonly TrimBox[]):TrimBox[]{
  return cuts.reduce((pieces,cut)=>pieces.flatMap(piece=>subtractTrimBox(piece,cut)),[box]);
}
