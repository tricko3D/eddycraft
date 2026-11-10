import {generateRoutingAlternatives,type RouteSettings,type RouteCandidate,
  type RouteProgress} from './autorouter';
import {diagnoseRoutingCandidate} from './route-diagnostics';
import type {ProjectDocument} from '../domain/document';
import type {ComponentObstacle} from '../wiring/engine/collisions';

interface RouteRequest {
  kind?:'route';
  document:ProjectDocument;
  settings:RouteSettings;
  obstacles:ComponentObstacle[];
}
interface DiagnoseRequest {
  kind:'diagnose';
  document:ProjectDocument;
  settings:RouteSettings;
  candidate:RouteCandidate;
  progress:RouteProgress|null;
  obstacles:ComponentObstacle[];
}

/** Isolated routing/probe context: expensive searches never block the 3D
 * viewport, and both requests can be cancelled by terminating the worker. */
self.onmessage=(event:MessageEvent<RouteRequest|DiagnoseRequest>)=>{
  try{
    const request=event.data;
    if(request.kind==='diagnose'){
      const report=diagnoseRoutingCandidate(
        request.document,request.settings,request.candidate,
        request.obstacles,request.progress);
      self.postMessage({type:'diagnostics',report});
      return;
    }
    const {document,settings,obstacles}=request;
    const result=generateRoutingAlternatives(document,settings,obstacles,{
      onProgress:progress=>self.postMessage({type:'progress',progress}),
      onCandidate:candidate=>self.postMessage({type:'candidate',candidate}),
    });
    self.postMessage({type:'complete',result});
  }catch(error){
    self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)});
  }
};
