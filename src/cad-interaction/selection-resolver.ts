import type {BoardHole} from '../domain/document';

/** Only physical entities participate in viewport selection. Boards are
 * deliberately absent: their substrate has no selectable identity. */
export type CadSelection =
  | {kind:'hole';hole:BoardHole}
  | {kind:'wire';id:string;segmentIndex?:number;vertexIndex?:number}
  | {kind:'component';id:string};

export type CadPickTag =
  | {kind:'hole';boardId:string;columns:number;face:'top'|'bottom'}
  | {kind:'wire';id:string;segmentIndex?:number;vertexIndex?:number;endpoint?:boolean}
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

/** Depth is the first authority, matching the actual camera view.
 * The old categorical ranking could select a pad several millimetres behind
 * the foreground conductor. Gizmos remain exclusive while actively hit.
 * A very shallow tolerance allows stable near-coplanar wire/vertex selection
 * without enabling arbitrary behind-the-model picking.
 */
export const PICK_SURFACE_TOLERANCE_MM=0.36;
export const PICK_LAYER_DEPTH_MM=0.62;

export function cadHitPriority(hit:CadIntersection,preferWires=false):number {
  // GizmoViewport and the camera-normal control own nested meshes.
  // Their priority is defined on the parent group and must pass the
  // same visibility filter as the CAD geometry selection.
  let node:CadObject|null|undefined=hit.object;
  while(node){
    const explicit=node.userData.editorPickPriority;
    if(typeof explicit==='number'&&Number.isFinite(explicit))return explicit;
    node=node.parent;
  }
  const tag=tagFor(hit.object);
  if(!tag)return 0;
  if(preferWires&&tag.kind==='wire')return tag.vertexIndex===undefined?40:60;
  return PRIORITY[tag.kind];
}

export function sortCadIntersections<T extends CadIntersection>(
  hits:T[],preferWires=false,preferredWireId:string|null=null,
):T[] {
  // Compute the closest surface once. Pairwise "within tolerance" comparisons
  // are not transitive and can reorder the same geometry between pointer moves.
  const front=hits.reduce((min,hit)=>
    cadHitPriority(hit,preferWires)>=100?min:Math.min(min,hit.distance),Infinity);
  const priority=(tag:CadPickTag|null)=>{
    if(!tag)return 0;
    // Physical wire endpoints take priority over their adjoining span and pad
    // when all candidates are within the foremost visible depth layer.
    if(tag.kind==='wire'&&tag.endpoint)return 300;
    if(preferWires&&tag.kind==='wire')
      return (tag.id===preferredWireId?200:100)+
        (tag.vertexIndex===undefined?0:10);
    return tag.kind==='wire'?3:tag.kind==='hole'?2:1;
  };
  return [...hits].sort((a,b)=>{
    const aGizmo=cadHitPriority(a,preferWires)>=100;
    const bGizmo=cadHitPriority(b,preferWires)>=100;
    if(aGizmo!==bGizmo)return aGizmo?-1:1;
    if(aGizmo&&bGizmo)return a.distance-b.distance;
    const aLayer=a.distance<=front+PICK_SURFACE_TOLERANCE_MM?0:1;
    const bLayer=b.distance<=front+PICK_SURFACE_TOLERANCE_MM?0:1;
    if(aLayer!==bLayer)return aLayer-bLayer;
    if(aLayer===1&&a.distance!==b.distance)return a.distance-b.distance;
    const rankDiff=priority(tagFor(b.object))-priority(tagFor(a.object));
    if(rankDiff)return rankDiff;
    const distanceDiff=a.distance-b.distance;
    if(distanceDiff)return distanceDiff;
    const ak=selectionForIntersection(a),bk=selectionForIntersection(b);
    return (ak?selectionKey(ak):'').localeCompare(
      bk?selectionKey(bk):'');
  });
}

function isOccluder(hit:CadIntersection):boolean {
  let node:CadObject|null|undefined=hit.object;
  while(node){
    if(node.userData.cadOccluder===true)return true;
    node=node.parent;
  }
  return false;
}

/** Only keep the first visible depth layer. This same result feeds hover,
 * pointer-down and click handlers, rather than cycling through the whole ray.
 * Gizmo hits own the event and prevent selecting anything behind them.
 */
export function visibleCadIntersections<T extends CadIntersection>(
  hits:T[],preferWires=false,preferredWireId:string|null=null,
):T[] {
  // Decorative raycastable meshes never define the first visible picking
  // surface. Only explicitly selectable geometry, physical occluders and
  // gizmo handles are eligible to block the pointer.
  const relevant=hits.filter(hit=>Boolean(selectionForIntersection(hit))||
    isOccluder(hit)||cadHitPriority(hit,preferWires)>=100);
  const sorted=sortCadIntersections(relevant,preferWires,preferredWireId);
  const gizmos=sorted.filter(hit=>cadHitPriority(hit,preferWires)>=100);
  if(gizmos.length)return gizmos.filter(hit=>
    hit.distance<=gizmos[0].distance+PICK_SURFACE_TOLERANCE_MM);
  const depth=sorted.reduce((min,hit)=>Math.min(min,hit.distance),Infinity);
  if(!Number.isFinite(depth))return [];
  return sorted.filter(hit=>hit.distance<=depth+PICK_LAYER_DEPTH_MM);
}

export function cadCandidates(hits:readonly CadIntersection[],preferWires=false,
  preferredWireId:string|null=null):CadSelection[] {
  const sorted=visibleCadIntersections([...hits],preferWires,preferredWireId);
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
