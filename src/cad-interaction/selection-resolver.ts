import type {BoardHole} from '../domain/document';

/** Only physical entities participate in viewport selection. Boards are
 * deliberately absent: their substrate has no selectable identity. */
export type CadSelection =
  | {kind:'hole';hole:BoardHole}
  | {kind:'wire';id:string;segmentIndex?:number;vertexIndex?:number}
  | {kind:'component';id:string};

export type CadPickTag =
  | {kind:'hole';boardId:string;columns:number;face:'top'|'bottom'}
  | {kind:'wire';id:string;segmentIndex?:number;vertexIndex?:number}
  | {kind:'component';id:string};

export interface CadObject {
  userData:Record<string,unknown>;
  parent?:CadObject|null;
}
export interface CadIntersection {
  distance:number;
  instanceId?:number;
  object:CadObject;
}

const PRIORITY={hole:30,wire:20,component:10} as const;

function tagFor(object:CadObject):CadPickTag|null {
  let current:CadObject|null|undefined=object;
  while(current){
    const tag=current.userData.cadPick as CadPickTag|undefined;
    if(tag && (tag.kind==='hole'||tag.kind==='wire'||tag.kind==='component'))
      return tag;
    current=current.parent;
  }
  return null;
}

export function selectionKey(target:CadSelection):string {
  if(target.kind==='component')return 'component:'+target.id;
  if(target.kind==='wire')return 'wire:'+target.id+':'+(target.vertexIndex===undefined
    ?'edge:'+String(target.segmentIndex??'whole'):'vertex:'+target.vertexIndex);
  const hole=target.hole;
  return 'hole:'+(hole.boardId??'board-primary')+':'+hole.column+':'+hole.row+':'+(hole.side??'top');
}

export function selectionForIntersection(hit:CadIntersection):CadSelection|null {
  const tag=tagFor(hit.object);
  if(!tag)return null;
  if(tag.kind==='component')return tag.id?{kind:'component',id:tag.id}:null;
  if(tag.kind==='wire')return tag.id?{kind:'wire',id:tag.id,
    ...(tag.segmentIndex===undefined?{}:{segmentIndex:tag.segmentIndex}),
    ...(tag.vertexIndex===undefined?{}:{vertexIndex:tag.vertexIndex})}:null;
  if(hit.instanceId===undefined||!Number.isInteger(hit.instanceId)||
     hit.instanceId<0||!Number.isInteger(tag.columns)||tag.columns<=0||!tag.boardId)
    return null;
  return {kind:'hole',hole:{
    column:hit.instanceId%tag.columns,
    row:Math.floor(hit.instanceId/tag.columns),
    boardId:tag.boardId,
    side:tag.face,
  }};
}

/** The gizmo's existing hit-proxy rank is respected above every selectable
 * physical target. The original ray distance resolves ties within a rank. */
export function cadHitPriority(hit:CadIntersection,preferWires=false):number {
  const explicit=hit.object.userData.editorPickPriority;
  if(typeof explicit==='number'&&Number.isFinite(explicit))return explicit;
  const tag=tagFor(hit.object);
  return tag?(preferWires&&tag.kind==='wire'
    ?(tag.vertexIndex===undefined?40:60):PRIORITY[tag.kind]):0;
}

export function sortCadIntersections<T extends CadIntersection>(hits:T[],preferWires=false):T[] {
  return [...hits].sort((a,b)=>{
    const diff=cadHitPriority(b,preferWires)-cadHitPriority(a,preferWires)||a.distance-b.distance;
    if(diff)return diff;
    const ak=selectionForIntersection(a),bk=selectionForIntersection(b);
    return (ak?selectionKey(ak):'').localeCompare(bk?selectionKey(bk):'');
  });
}

/** Keep every layer's actual hit available, deduping only duplicate meshes of
 * one semantic object. No geometry/history writes happen during cycling. */
export function cadCandidates(hits:readonly CadIntersection[],preferWires=false):CadSelection[] {
  const sorted=sortCadIntersections([...hits],preferWires);
  // Active drag handles own the gesture. Never turn their hidden proxy hits
  // into a selection popup.
  if(sorted.length&&cadHitPriority(sorted[0],preferWires)>=100)return [];
  const result:CadSelection[]=[];
  const seen=new Set<string>();
  for(const hit of sorted){
    const selection=selectionForIntersection(hit);
    if(!selection)continue;
    const key=selectionKey(selection);
    if(seen.has(key))continue;
    seen.add(key);
    result.push(selection);
  }
  return result;
}
