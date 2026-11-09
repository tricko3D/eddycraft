import type {PhysicalWire,WireAnchor} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {onSegment,simplify} from './geometry';
import {anchorPoint} from './connections';
import type {ProjectDocument} from '../../domain/document';
import {validatePhysicalProposal} from './routing';

export type CutResolution='delete-middle'|'connect-middle';
export interface IsolatedCuts {
  first:number;second:number;
  firstPoint:Vec3;secondPoint:Vec3;
  anchors:[WireAnchor|null,WireAnchor|null];
}
export function resolveDoubleCut(
  project:ProjectDocument,wire:PhysicalWire,cut:IsolatedCuts,
  resolution:CutResolution,
  ids:[string,string],
):PhysicalWire[]|null {
  const {first,second,firstPoint,secondPoint}=cut;
  if(first<0||second<first||second>=wire.points.length-1)return null;
  if(!onSegment(firstPoint,wire.points[first],wire.points[first+1])||
    !onSegment(secondPoint,wire.points[second],wire.points[second+1]))return null;
  if(first===second){
    const a=wire.points[first],b=wire.points[first+1];
    const axis=[0,1,2].find(i=>Math.abs(a[i]-b[i])>1e-5);
    if(axis===undefined ||
      (secondPoint[axis]-firstPoint[axis])*(b[axis]-a[axis])<=0)return null;
  }
  // A physical cut removes a kerf. Leave enough real distance between
  // surviving bare ends and the optional re-anchored middle to avoid false
  // contact and cylinder collision immediately after cutting.
  const gap=Math.max(.72,wire.diameterMm+.14);
  const before=wire.points[first],after=wire.points[second+1];
  const towardFirst:Vec3=[
    firstPoint[0]-before[0],firstPoint[1]-before[1],firstPoint[2]-before[2]];
  const towardAfter:Vec3=[
    after[0]-secondPoint[0],after[1]-secondPoint[1],after[2]-secondPoint[2]];
  const beforeLength=Math.hypot(...towardFirst),afterLength=Math.hypot(...towardAfter);
  if(beforeLength<=gap+1e-5||afterLength<=gap+1e-5)return null;
  const trimmedFirst:Vec3=[
    firstPoint[0]-gap*towardFirst[0]/beforeLength,
    firstPoint[1]-gap*towardFirst[1]/beforeLength,
    firstPoint[2]-gap*towardFirst[2]/beforeLength,
  ];
  const trimmedLast:Vec3=[
    secondPoint[0]+gap*towardAfter[0]/afterLength,
    secondPoint[1]+gap*towardAfter[1]/afterLength,
    secondPoint[2]+gap*towardAfter[2]/afterLength,
  ];
  const firstPoints=simplify([...wire.points.slice(0,first+1),trimmedFirst]);
  // The trailing section's original end becomes its start anchor. Reverse the
  // route so its stored first point is physically attached, not floating.
  const lastPoints=simplify([...wire.points.slice(second+1).reverse(),trimmedLast]);
  // The original starting anchor remains on the first outer section.
  const head:PhysicalWire={...wire,points:firstPoints,end:{kind:'open'}};
  const tail:PhysicalWire|null=wire.end.kind==='connected'?{
    ...wire,id:ids[0],points:lastPoints,start:wire.end.anchor,
    end:{kind:'open'},
  }:null;
  if(firstPoints.length<2||(tail&&tail.points.length<2))return null;
  // The original wire may already have an open end. Cutting twice can
  // isolate an unanchored middle and a loose free tail. In that case only
  // the anchored head is persisted unless the user elects to solder the
  // isolated middle to both selected board holes.
  const anchoredOuters=tail?[head,tail]:[head];
  if(resolution==='delete-middle')return anchoredOuters;
  const [a,b]=cut.anchors;
  if(!a||!b||!anchorPoint(project,a)||!anchorPoint(project,b))return null;
  const start=anchorPoint(project,a),end=anchorPoint(project,b);
  if(!start||!end)return null;
  // A cut can be above an actual drilled hole: the anchored middle acquires
  // two orthogonal vertical leads down to the corresponding physical faces.
  if(Math.hypot(start[0]-firstPoint[0],start[2]-firstPoint[2])>1e-4 ||
    Math.hypot(end[0]-secondPoint[0],end[2]-secondPoint[2])>1e-4)return null;
  const middlePoints=simplify([start,firstPoint,
    ...wire.points.slice(first+1,second+1),secondPoint,end]);
  if(middlePoints.length<2)return null;
  const middle:PhysicalWire={
    id:ids[1],diameterMm:wire.diameterMm,points:middlePoints,
    start:a,end:{kind:'connected',anchor:b},
  };
  return [...anchoredOuters,middle];
}

/** The cut decision UI must not offer a resolution that the authoritative
 * physical validator would reject when committed. IDs are deterministic
 * placeholders used solely for a transient preview, never saved. */
export function canResolveDoubleCut(
  project:ProjectDocument,wire:PhysicalWire,cut:IsolatedCuts,
  resolution:CutResolution,
):boolean {
  const pieces=resolveDoubleCut(project,wire,cut,resolution,
    ['cut-preview-outer','cut-preview-middle']);
  if(!pieces)return false;
  const unrelated=project.wires.filter(item=>item.id!==wire.id);
  return pieces.every(piece=>!validatePhysicalProposal(project,piece,[
    ...unrelated,...pieces.filter(other=>other.id!==piece.id),
  ]));
}
