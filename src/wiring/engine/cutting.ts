import type {PhysicalWire,WireAnchor} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {equal,onSegment,simplify} from './geometry';
import {anchorPoint} from './connections';
import type {ProjectDocument} from '../../domain/document';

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
  const firstPoints=simplify([...wire.points.slice(0,first+1),firstPoint]);
  const lastPoints=simplify([secondPoint,...wire.points.slice(second+1)]);
  // The original starting anchor remains on the first outer section.
  const head:PhysicalWire={...wire,points:firstPoints,end:{kind:'open'}};
  const tail:PhysicalWire|null=wire.end.kind==='connected'?{
    ...wire,id:ids[0],points:lastPoints,start:wire.end.anchor,
    end:{kind:'open'},
  }:null;
  if(firstPoints.length<2||!tail||tail.points.length<2)return null;
  if(resolution==='delete-middle')return [head,tail];
  const [a,b]=cut.anchors;
  if(!a||!b||!anchorPoint(project,a)||!anchorPoint(project,b))return null;
  if(!equal(firstPoint,anchorPoint(project,a)!)||
    !equal(secondPoint,anchorPoint(project,b)!))return null;
  const middlePoints=simplify([firstPoint,...wire.points.slice(first+1,second+1),secondPoint]);
  if(middlePoints.length<2)return null;
  const middle:PhysicalWire={
    id:ids[1],diameterMm:wire.diameterMm,points:middlePoints,
    start:a,end:{kind:'connected',anchor:b},
  };
  return [head,tail,middle];
}
