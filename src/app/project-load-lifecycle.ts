import type {ProjectDocument} from '../domain/document';
import type {LoadingSession} from './loading-tasks';

/** A single project load spans native file I/O, document hydration, model
 * conversion for placed components, and the first fully populated 3D frames.
 * None of those phases owns permission to hide the loading overlay alone.
 *
 * This transient coordinator stores object identity, NOT the saved project ID:
 * reopening the same project still creates a new load epoch and stale
 * render callbacks cannot release the new project's overlay.
 */
let active:{document:ProjectDocument;session:LoadingSession}|null=null;

export function handOffProjectLoad(document:ProjectDocument,session:LoadingSession):void {
  if(active&&active.session.id!==session.id)active.session.finish();
  active={document,session};
  session.setLabel('Preparing 3D workspace');
}
export function projectLoadEpoch(document:ProjectDocument):number {
  return active?.document===document?active.session.id:0;
}
/** The viewport's readiness criterion: all unique models referenced by
 * *placed* components must have a terminal native loading status. Background
 * models not currently placed must not prevent the editor from becoming usable.
 */
export function placedModelReadiness(document:ProjectDocument,
  records:Record<string,{status:string}|undefined>,
):{done:number;total:number} {
  const footprintById=new Map((document.kicad?.components??[]).map(
    component=>[component.id,component.footprint]));
  const required=new Set((document.placements??[])
    .map(placement=>footprintById.get(placement.componentId))
    .filter((footprint):footprint is string=>Boolean(footprint)));
  let done=0;
  for(const footprint of required){
    const status=records[footprint]?.status;
    if(status&&status!=='preparing')done++;
  }
  return {done,total:required.size};
}

export function projectLoadAssets(document:ProjectDocument,done:number,total:number):void {
  if(active?.document!==document)return;
  active.session.setLabel(done<total?'Loading placed component models':'Rendering 3D workspace');
  if(total>0)active.session.progress(done,total);
}
export function finishProjectLoad(document:ProjectDocument):boolean {
  if(active?.document!==document)return false;
  const session=active.session;
  active=null;
  session.finish();
  return true;
}
export function cancelProjectLoad(session:LoadingSession):void {
  if(active?.session.id===session.id)active=null;
  session.finish();
}

/** Cooperatively give WebView one paint before the synchronously hydrated
 * document and mesh scene are mounted. There is no artificial time delay.
 */
export async function allowLoadingPaint():Promise<void> {
  await new Promise<void>(resolve=>{
    requestAnimationFrame(()=>setTimeout(resolve,0));
  });
}
