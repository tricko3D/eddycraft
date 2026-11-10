import type {RouteSettings,RouteCandidate,RouteProgress} from './autorouter';
import {diagnoseRoutingCandidate} from './route-diagnostics';
import type {ProjectDocument} from '../domain/document';
import type {ComponentObstacle} from '../wiring/engine/collisions';

/** TypeScript worker performs diagnostics only. The complete automatic
 * routing search runs natively in Rust via Tauri run_autorouter. */
interface DiagnoseRequest {
  kind:'diagnose';
  document:ProjectDocument;
  settings:RouteSettings;
  candidate:RouteCandidate;
  progress:RouteProgress|null;
  obstacles:ComponentObstacle[];
}
self.onmessage=(event:MessageEvent<DiagnoseRequest>)=>{
  try{
    const request=event.data;
    if(request.kind!=='diagnose')
      throw new Error('Routing generation is available only from the native Rust backend.');
    const report=diagnoseRoutingCandidate(
      request.document,request.settings,request.candidate,
      request.obstacles,request.progress);
    self.postMessage({type:'diagnostics',report});
  }catch(error){
    self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)});
  }
};
