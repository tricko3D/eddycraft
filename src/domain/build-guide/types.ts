import type {Vec3} from '../geometry';
export type AccessAnswer = 'yes' | 'no' | 'unsure';
export interface WireAllowance { startMm:number; endMm:number; stripStartMm:number; stripEndMm:number }
export interface BuildGuideState {
  version:1;
  /** Physical design at guide creation, excludes this state and schematic artwork. */
  baseline:string;
  started:boolean;
  reviewed:boolean;
  disclaimerAccepted:boolean;
  completed:string[];
  activeStepId:string;
  answers:Record<string,AccessAnswer>;
  allowances:Record<string,WireAllowance>;
  /** Freeze the reviewed access questions once physical assembly starts. */
  reviewedQuestions?:GuideQuestion[];
  /** Freeze actual access findings before physical work starts. */
  reviewedAccessFindings?:GuideQuestion[];
  /** Current preparation screen; browsing does not mark physical work complete. */
  activeStage?:string;
}
export interface GuideReference {
  boardId?:string; componentIds:string[]; wireIds:string[]; jointKey?:string;
  point?:Vec3;
}
export interface GuideQuestion extends GuideReference {
  id:string; title:string; explanation:string;
  kind:'mounting'|'access'|'solder-access'|'fit'|'wire-access';
}
export interface GuideSubstep extends GuideReference {
  id:string; title:string; detail:string; requires:string[];
  kind:'reference'|'place'|'cut'|'strip'|'mark'|'bend'|'twist'|'insert'|'flip'|'solder'|'inspect';
  bendIndex?:number;
  /** Physical board face on which this joint is soldered. */
  targetFace?:'top'|'bottom';
}
export interface GuideSlide {id:string; title:string; phase:string; substeps:GuideSubstep[]}
export interface GuideJoint extends GuideReference {
  key:string; column:number; row:number;
  ends:{wireId:string; end:'start'|'end'; face:'top'|'bottom'}[];
  pins:{componentId:string; pin:string}[];
}
export interface WirePreparation {
  pathMm:number; cutMm:number; startStripMm:number; endStripMm:number;
  exposed:{fromMm:number;toMm:number}[];
  bends:{atMm:number;segmentMm:number;angleDeg:number;direction:Vec3;point:Vec3}[];
  allowance:WireAllowance;
}
export interface GuidePlan {slides:GuideSlide[]; questions:GuideQuestion[]; accessFindings:GuideQuestion[]; joints:GuideJoint[]; blockers:string[]}
export function validBuildGuide(value:unknown):value is BuildGuideState {
  if(!value||typeof value!=='object')return false;
  const v=value as BuildGuideState;
  const record=(x:unknown)=>!!x&&typeof x==='object'&&!Array.isArray(x);
  return v.version===1&&typeof v.baseline==='string'&&v.baseline.length<20_000_000&&
    typeof v.started==='boolean'&&typeof v.reviewed==='boolean'&&typeof v.disclaimerAccepted==='boolean'&&
    typeof v.activeStepId==='string'&&Array.isArray(v.completed)&&v.completed.every(x=>typeof x==='string')&&
    record(v.answers)&&Object.values(v.answers).every(x=>['yes','no','unsure'].includes(x))&&
    (v.activeStage===undefined||(typeof v.activeStage==='string'&&v.activeStage.length<100))&&
    (v.reviewedAccessFindings===undefined||(Array.isArray(v.reviewedAccessFindings)&&v.reviewedAccessFindings.every(q=>
      q&&typeof q.id==='string'&&typeof q.title==='string'&&typeof q.explanation==='string'&&
      Array.isArray(q.componentIds)&&q.componentIds.every(x=>typeof x==='string')&&
      Array.isArray(q.wireIds)&&q.wireIds.every(x=>typeof x==='string')&&
      (q.point===undefined||(Array.isArray(q.point)&&q.point.length===3&&q.point.every(Number.isFinite))))))&&
    (v.reviewedQuestions===undefined||(Array.isArray(v.reviewedQuestions)&&v.reviewedQuestions.every(q=>
      q&&typeof q.id==='string'&&typeof q.title==='string'&&typeof q.explanation==='string'&&
      ['mounting','access','solder-access','fit','wire-access'].includes(q.kind)&&
      Array.isArray(q.componentIds)&&q.componentIds.every(x=>typeof x==='string')&&
      Array.isArray(q.wireIds)&&q.wireIds.every(x=>typeof x==='string')&&
      (q.point===undefined||(Array.isArray(q.point)&&q.point.length===3&&q.point.every(Number.isFinite))))))&&
    record(v.allowances)&&Object.values(v.allowances).every(a=>record(a)&&
      [a.startMm,a.endMm,a.stripStartMm,a.stripEndMm].every(n=>Number.isFinite(n)&&n>=0&&n<=100));
}
