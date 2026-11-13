import type {Vec3} from '../../domain/geometry';
import type {PhysicalWire} from '../model/wire';

export function wireArcLengths(points: readonly Vec3[]) {
  const lengths = points.slice(1).map((point, index) => {
    const previous = points[index];
    return Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2]);
  });
  const offsets = [0];
  for (const length of lengths) offsets.push(offsets.at(-1)! + length);
  return {lengths, offsets, total: offsets.at(-1)!};
}

const vertical=(a:Vec3,b:Vec3)=>
  Math.abs(a[0]-b[0])<1e-5&&Math.abs(a[2]-b[2])<1e-5&&Math.abs(a[1]-b[1])>1e-5;

/** Physical board-hole legs remain straight. Their tiny terminal elbows are
 * never smoothed into pinched TubeGeometry rings. */
export function terminalLeadLayout(wire:PhysicalWire){
  const points=wire.points;
  const {lengths,offsets,total}=wireArcLengths(points);
  const startLead=points.length>=2&&vertical(points[0],points[1]);
  const endLead=points.length>2&&vertical(points.at(-2)!,points.at(-1)!);
  const startTrim=startLead?lengths[0]:0;
  const endTrim=endLead?lengths.at(-1)!:0;
  const insulationStart=startTrim+
    (startLead?Math.min(.38,(lengths[1]??0)*.22):0);
  const insulationEnd=total-endTrim-
    (endLead?Math.min(.38,(lengths.at(-2)??0)*.22):0);
  return {lengths,offsets,total,startLead,endLead,startTrim,endTrim,
    insulationStart,insulationEnd};
}
