import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {onSegment,simplify} from './geometry';

export interface IsolatedCuts {
  first:number;second:number;
  firstPoint:Vec3;secondPoint:Vec3;
}

/** Remove the span between two cuts. Persist only pieces that still have a
 * physical board anchor. In particular, an open-ended original wire cannot
 * retain its floating middle or its detached far tail.
 */
export function resolveDoubleCut(
  wire:PhysicalWire,cut:IsolatedCuts,tailId:string,
):PhysicalWire[]|null {
  const {first,second,firstPoint,secondPoint}=cut;
  if(first<0||second<first||second>=wire.points.length-1)return null;
  if(!onSegment(firstPoint,wire.points[first],wire.points[first+1])||
    !onSegment(secondPoint,wire.points[second],wire.points[second+1]))return null;
  if(first===second){
    const a=wire.points[first],b=wire.points[first+1];
    const axis=[0,1,2].find(i=>Math.abs(a[i]-b[i])>1e-5);
    if(axis===undefined||
      (secondPoint[axis]-firstPoint[axis])*(b[axis]-a[axis])<=0)return null;
  }
  // Leave a small physical kerf on both surviving cut ends.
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
  if(firstPoints.length<2)return null;
  const head:PhysicalWire={...wire,points:firstPoints,end:{kind:'open'}};
  if(wire.end.kind==='open')return [head];
  if(!tailId||tailId===wire.id)return null;
  const lastPoints=simplify([...wire.points.slice(second+1).reverse(),trimmedLast]);
  if(lastPoints.length<2)return null;
  const tail:PhysicalWire={
    ...wire,id:tailId,points:lastPoints,start:wire.end.anchor,
    end:{kind:'open'},
  };
  return [head,tail];
}
