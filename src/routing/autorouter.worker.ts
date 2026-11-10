import {generateRoutingAlternatives,type RouteSettings} from './autorouter';
import type {ProjectDocument} from '../domain/document';
import type {ComponentObstacle} from '../wiring/engine/collisions';

/** Isolated search context: no React, Three.js or editor store dependencies.
 * Terminating the worker cancels a search without freezing the 3D viewport. */
self.onmessage=(event:MessageEvent<{
  document:ProjectDocument;
  settings:RouteSettings;
  obstacles:ComponentObstacle[];
}>)=>{
  try{
    const {document,settings,obstacles}=event.data;
    const result=generateRoutingAlternatives(document,settings,obstacles,{
      onProgress:progress=>self.postMessage({type:'progress',progress}),
      onCandidate:candidate=>self.postMessage({type:'candidate',candidate}),
    });
    self.postMessage({type:'complete',result});
  }catch(error){
    self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)});
  }
};
