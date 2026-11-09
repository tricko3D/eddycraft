import {assemblyBoards,type ProjectDocument,type WirePath} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {Vec3} from '../../domain/geometry';
import type {WireAnchor} from '../model/wire';

export interface SnappedCut {
  wireId:string;
  segmentIndex:number;
  point:Vec3;
  anchor:WireAnchor;
}
/** Find a real drilled-grid position *on* a physical conductor segment.
 * An arbitrary nearby pad is not sufficient, as cuts must split real copper.
 */
export function snapWireCut(project:ProjectDocument,wire:WirePath,
  segmentIndex:number,hit:Vec3):SnappedCut|null {
  const a=wire.points[segmentIndex],b=wire.points[segmentIndex+1];
  if(!a||!b)return null;
  const delta:Vec3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const length2=delta.reduce((total,n)=>total+n*n,0);
  if(length2<1e-8)return null;
  const horizontal=Math.hypot(delta[0],delta[2])>1e-5;
  if(!horizontal)return null;
  let best:SnappedCut|null=null,bestDistance=Infinity;
  for(const board of assemblyBoards(project)){
    for(let row=0;row<board.definition.rows;row++)
      for(let column=0;column<board.definition.columns;column++){
        const [x,,z]=boardHoleWorld(board,{row,column});
        const t=((x-a[0])*delta[0]+(z-a[2])*delta[2])/
          (delta[0]**2+delta[2]**2);
        if(t<.01||t>.99)continue;
        const point:Vec3=[a[0]+t*delta[0],a[1]+t*delta[1],a[2]+t*delta[2]];
        const deviation=Math.hypot(point[0]-x,point[2]-z);
        if(deviation>.08)continue;
        const proximity=Math.hypot(point[0]-hit[0],point[1]-hit[1],point[2]-hit[2]);
        if(proximity>board.definition.pitchMm*.8||proximity>=bestDistance)continue;
        bestDistance=proximity;
        const face=point[1]>=-board.definition.thicknessMm/2?'top':'bottom';
        best={wireId:wire.id,segmentIndex,point,anchor:{
          boardId:board.id,hole:{row,column},face,
        }};
      }
  }
  return best;
}
