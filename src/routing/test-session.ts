import type {ProjectDocument} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import type {NativeRoutingRequest,NativeResult,NativeCandidateReview} from './native-autorouter';
import type {RouteCandidate,RouteProgress,RouteSettings} from './routing-model';

export const ROUTING_ENGINE_VERSION='p7-rebuild-6';
export interface RoutingTestRun {
  id:number;startedAt:string;finishedAt?:string;
  status:'running'|'completed'|'cancelled'|'failed';
  document:ProjectDocument;settings:RouteSettings;
  benchmarkRequest:NativeRoutingRequest;missingContacts:string[];
  initialAirwires:number;initialFaults:ReturnType<typeof analyzeElectrical>['faults'];
  modelReadiness:unknown;buildInfo?:unknown;
  progress:RouteProgress[];
  candidates:{native:RouteCandidate;review:NativeCandidateReview}[];
  nativeResult?:NativeResult;error?:string;
}
export function captureRoutingRun(document:ProjectDocument,settings:RouteSettings,
  request:NativeRoutingRequest,missingContacts:string[],modelReadiness:unknown):RoutingTestRun {
  const graph=analyzeElectrical(document);
  return {
    id:request.requestId,startedAt:new Date().toISOString(),status:'running',
    document:structuredClone(document),settings:{...settings},benchmarkRequest:structuredClone(request),
    missingContacts:[...missingContacts],initialAirwires:graph.airwires.length,
    initialFaults:graph.faults,modelReadiness:structuredClone(modelReadiness),progress:[],candidates:[],
  };
}
export function sessionReport(runs:RoutingTestRun[],notes:string,
  currentDocument:ProjectDocument,selectedCandidateId:string|null){
  return {format:'protocad-routing-test-session-v1',engineVersion:ROUTING_ENGINE_VERSION,
    exportedAt:new Date().toISOString(),notes,
    environment:{userAgent:navigator.userAgent,logicalProcessors:navigator.hardwareConcurrency},
    runs,currentDocument,selectedCandidateId,
    currentElectrical:analyzeElectrical(currentDocument),
  };
}
