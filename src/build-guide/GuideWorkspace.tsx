import {useEffect,useMemo} from 'react';
import {ArrowLeft,ArrowRight,Check,Download,Pause,Play,RotateCcw,TriangleAlert} from 'lucide-react';
import {create} from 'zustand';
import {useEditor} from '../app/store';
import {useModelAssets} from '../viewport/model-assets';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {assemblyBoards,type ProjectDocument} from '../domain/document';
import {boardDot,newGuide,makeGuide,toggleCompletion,designSnapshot} from '../domain/build-guide/plan';
import type {BuildGuideState,GuidePlan,GuideSubstep,GuideSlide,GuideReference} from '../domain/build-guide/types';
import type {AssemblyVisibility} from '../app/assembly-view-settings';
import {DEFAULT_ASSEMBLY_VIEW} from '../app/assembly-view-settings';
import {exportPlacementPdf} from './export';

export interface Playback {
  stepId:string;elapsed:number;duration:number;playing:boolean;
  reset:(stepId:string,duration:number)=>void;
  seek:(seconds:number)=>void;
  play:(playing:boolean)=>void;
}
export const useGuidePlayback=create<Playback>(set=>({
  stepId:'',elapsed:0,duration:0,playing:true,
  reset:(stepId,duration)=>set({stepId,elapsed:0,duration,playing:duration>0}),
  seek:elapsed=>set(s=>({elapsed:Math.max(0,Math.min(s.duration,elapsed)),playing:false})),
  play:playing=>set(s=>({playing,elapsed:playing&&s.elapsed>=s.duration?0:s.elapsed})),
}));
const animationLength=(step?:GuideSubstep,stage?:string):number=>{
  if(stage?.startsWith('reference:'))return 2.5;
  if(!step)return 0;
  return {cut:0,strip:2.4,mark:2.5,bend:2.8,place:2.6,flip:2.4,solder:1.9,insert:2.6,twist:2.2,reference:2.5,inspect:0}[step.kind]??0;
};
const wirePrepKinds=new Set(['cut','strip','mark','bend']);
export interface GuideWorkspaceController {
  stage:string;guide:BuildGuideState;plan:GuidePlan;
  slides:GuideSlide[];step?:GuideSubstep;slide?:GuideSlide;
  boardIndex:number;reference?:GuideReference;preparationOnly:boolean;
  visibility:AssemblyVisibility;
  progress:number;total:number;stale:boolean;ready:boolean;
  goTo:(id:string)=>void;showPreparation:()=>void;next:()=>void;previous:()=>void;
  nextDisabled:boolean;previousDisabled:boolean;nextLabel:string;
  setAccepted:(value:boolean)=>void;answer:(value:'yes'|'no'|'unsure')=>void;
  toggleDone:()=>void;restart:()=>void;
}
export function useBuildGuideWorkspace(project:ProjectDocument,enabled:boolean):GuideWorkspaceController {
  const update=useEditor(s=>s.updateBuildGuide);
  const models=useModelAssets(s=>s.records);
  const guide=useMemo(()=>project.buildGuide??newGuide(project),[project]);
  useEffect(()=>{if(enabled&&!project.buildGuide)update(guide);},[enabled,project.buildGuide,guide,update]);
  const obstacles=useMemo(()=>enabled?componentObstacles(project):[],
    [enabled,project.board,project.boardInstances,project.placements,project.wires,project.kicad,project.junctions,models]);
  const plan=useMemo(()=>enabled?makeGuide(project,guide,obstacles):{slides:[],questions:[],accessFindings:[],joints:[],blockers:[]},
    [enabled,project.board,project.boardInstances,project.placements,project.wires,project.kicad,
      project.junctions,guide.started,guide.reviewedQuestions,guide.reviewedAccessFindings,
      guide.answers,guide.allowances,obstacles]);
  const slides=plan.slides;
  const steps=useMemo(()=>slides.flatMap(s=>s.substeps),[slides]);
  const step=steps.find(s=>s.id===guide.activeStepId)??steps[0];
  const slide=slides.find(s=>s.substeps.some(t=>t.id===step?.id));
  const stepIndex=Math.max(0,steps.findIndex(s=>s.id===step?.id));
  const boards=useMemo(()=>assemblyBoards(project),[project]);
  const stage=guide.activeStage??(guide.started?'assembly':'terms');
  const boardIndex=stage.startsWith('reference:')?Math.max(0,Number(stage.slice(10))||0):0;
  const preparationOnly=stage==='assembly'&&Boolean(step&&wirePrepKinds.has(step.kind));
  const visibility=useMemo(()=>preparationOnly?Object.fromEntries(
      Object.keys(DEFAULT_ASSEMBLY_VIEW.visibility).map(key=>[key,false])) as AssemblyVisibility:
      DEFAULT_ASSEMBLY_VIEW.visibility,[preparationOnly]);
  const reference=stage.startsWith('reference:')&&boards[boardIndex]
    ?{boardId:boards[boardIndex].id,point:boardDot(boards[boardIndex]),componentIds:[],wireIds:[]}:undefined;
  const stale=guide.baseline!==designSnapshot(project);
  const ready=!stale&&guide.disclaimerAccepted&&!plan.blockers.length;
  const progress=guide.completed.filter(id=>steps.some(s=>s.id===id)).length;
  const mutate=(patch:Partial<BuildGuideState>)=>update({...guide,...patch});
  const stageTo=(value:string)=>mutate({activeStage:value});
  const goTo=(id:string)=>mutate({activeStage:'assembly',activeStepId:id});
  const begin=()=>{
    if(guide.started){stageTo('assembly');return;}
    if(!ready)return;
    mutate({started:true,reviewed:true,reviewedQuestions:plan.questions,
      reviewedAccessFindings:plan.accessFindings,activeStage:'assembly',activeStepId:steps[0]?.id??''});
  };
  const next=()=>{
    if(stage==='terms'){if(guide.disclaimerAccepted)stageTo('reference:0');return;}
    if(stage.startsWith('reference:')){stageTo(boardIndex+1<boards.length?'reference:'+(boardIndex+1):'review:orientation');return;}
    if(stage==='review:orientation'){if(guide.answers[stage]==='yes')stageTo('review:access');return;}
    if(stage==='review:access'){if(guide.answers[stage]!=='yes')return;plan.accessFindings.length?stageTo('review:early'):begin();return;}
    if(stage==='review:early'){begin();return;}
    if(stage==='finished')return;
    if(stepIndex+1<steps.length)goTo(steps[stepIndex+1].id);
    else if(guide.completed.includes('inspect'))stageTo('finished');
  };
  const previous=()=>{
    if(stage==='terms')return;
    if(stage.startsWith('reference:')){stageTo(boardIndex?'reference:'+(boardIndex-1):'terms');return;}
    if(stage==='review:orientation'){stageTo('reference:'+(boards.length-1));return;}
    if(stage==='review:access'){stageTo('review:orientation');return;}
    if(stage==='review:early'){stageTo('review:access');return;}
    if(stage==='finished'){stageTo('assembly');return;}
    if(stepIndex>0)goTo(steps[stepIndex-1].id);
    else stageTo(plan.accessFindings.length?'review:early':'review:access');
  };
  const nextDisabled=stale||(stage==='terms'&&!guide.disclaimerAccepted)||
    ((stage==='review:orientation'||stage==='review:access')&&guide.answers[stage]!=='yes')||
    ((stage==='review:early'||stage==='review:access'&&!plan.accessFindings.length)&&!ready)||
    (stage==='finished')||
    (stage==='assembly'&&stepIndex===steps.length-1&&!guide.completed.includes('inspect'));
  const previousDisabled=stage==='terms';
  const nextLabel=stage==='review:early'||stage==='review:access'&&!plan.accessFindings.length
    ?'Start assembly':stage==='assembly'&&stepIndex===steps.length-1?'Finish':'Next';
  const setAccepted=(value:boolean)=>mutate({disclaimerAccepted:value});
  const answer=(value:'yes'|'no'|'unsure')=>mutate({answers:{...guide.answers,[stage]:value}});
  const toggleDone=()=>step&&mutate({completed:toggleCompletion(guide.completed,step,plan)});
  const restart=()=>update(newGuide(project));
  useEffect(()=>{
    if(!enabled)return;
    useGuidePlayback.getState().reset(stage==='assembly'?step?.id??'':stage,animationLength(step,stage));
  },[enabled,stage,step?.id]);
  useEffect(()=>{
    if(!enabled)return;
    const handle=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
      if(event.target instanceof HTMLElement&&event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      if(event.key==='ArrowRight'&&!nextDisabled){event.preventDefault();next();}
      if(event.key==='ArrowLeft'&&!previousDisabled){event.preventDefault();previous();}
    };
    window.addEventListener('keydown',handle);
    return ()=>window.removeEventListener('keydown',handle);
  },[enabled,stage,guide,step?.id,nextDisabled,previousDisabled]);
  return {stage,guide,plan,slides,step,slide,boardIndex,reference,preparationOnly,visibility,
    progress,total:steps.length,stale,ready,goTo,showPreparation:()=>stageTo('terms'),next,previous,nextDisabled,previousDisabled,nextLabel,
    setAccepted,answer,toggleDone:()=>{toggleDone();},restart};
}

export function GuideSidebar({controller:c}:{controller:GuideWorkspaceController}){
  return <div className="guide-browser">
    <div className="guide-browser-heading">BUILD GUIDE · ASSEMBLY SEQUENCE</div>
    <button className={'guide-browser-item'+(c.stage!=='assembly'?' selected':'')}
      onClick={c.showPreparation}>
      <span>Preparation</span><small>Reference mark and design review</small>
    </button>
    {c.slides.map((slide,i)=><button key={slide.id}
      className={'guide-browser-item'+(c.slide?.id===slide.id&&c.stage==='assembly'?' selected':'')}
      onClick={()=>c.goTo(slide.substeps[0]?.id??'')} disabled={!slide.substeps.length}>
      <span className="guide-browser-number">{i+1}.</span>
      <span className="guide-browser-text">{slide.title}
        <small>{slide.phase} · {slide.substeps.filter(s=>c.guide.completed.includes(s.id)).length}/{slide.substeps.length} completed</small>
      </span>
    </button>)}
  </div>;
}

export function GuidePlaybackBar(){
  const {elapsed,duration,playing,seek,play}=useGuidePlayback();
  useEffect(()=>{
    if(!playing||!duration)return;
    const handle=window.setInterval(()=>{
      useGuidePlayback.setState(s=>{
        const elapsed=Math.min(s.duration,s.elapsed+.05);
        return {elapsed,playing:elapsed<s.duration};
      });
    },50);
    return ()=>window.clearInterval(handle);
  },[playing,duration]);
  if(!duration)return <div className="guide-playback-spacer"/>;
  const format=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  return <div className="guide-playback" role="group" aria-label="Animation playback">
    <button type="button" title={playing?'Pause animation':'Play animation'} onClick={()=>play(!playing)}>
      {playing?<Pause size={16}/>:<Play size={16}/>}</button>
    <input type="range" min={0} max={duration} step={.01} value={elapsed}
      aria-label="Animation timeline" onChange={e=>seek(Number(e.target.value))}/>
    <span>{format(elapsed)} / {format(duration)}</span>
    <button type="button" title="Replay from start" onClick={()=>{
      seek(0);play(true);
    }}><RotateCcw size={14}/></button>
  </div>;
}

export function GuideWorkspacePanel({controller:c}:{controller:GuideWorkspaceController}){
  const step=c.step,stage=c.stage;
  const currentSlide=c.slide;
  const within=currentSlide?Math.max(0,currentSlide.substeps.findIndex(s=>s.id===step?.id))+1:0;
  const count=currentSlide?.substeps.length??0;
  const question=c.plan.questions.find(q=>q.id===stage);
  const boards=assemblyBoards(useEditor.getState().document);
  return <div className="guide-inline-panel">
    <GuidePlaybackBar/>
    <div className="guide-inline-instructions">
      {stage==='terms'?<><strong>Before you build</strong><p>Verify the physical parts, polarity, electrical safety, and geometry against the project. Protobo assists construction but cannot guarantee a working or safe circuit.</p>
        <label><input type="checkbox" checked={c.guide.disclaimerAccepted} disabled={c.guide.started} onChange={e=>c.setAccepted(e.target.checked)}/> I understand and accept responsibility for verifying my build.</label></>:
        stage.startsWith('reference:')?<><strong>Mark the reference dot on {boards[c.boardIndex]?.name}</strong><p>Mark the forward corner on the component face. The small black ink circle stays on the physical board when it is turned over.</p></>:
        question?<><strong>{question.title}</strong><p>{question.explanation}</p>
          <div className="guide-review-answers">{(['yes','no','unsure'] as const).map(value=>
            <button key={value} aria-pressed={c.guide.answers[stage]===value} onClick={()=>c.answer(value)}>
              {value==='yes'?'Checked':value==='no'?'Needs changes':'Unsure'}</button>)}</div></>:
        stage==='review:early'?<><strong>These wires go in before nearby components</strong><p>{c.plan.accessFindings.length} possible insertion conflicts were found. The affected wires have been scheduled before the obstructing parts, with soldering deferred until shared holes are ready.</p></>:
        stage==='finished'?<><strong>Assembly record complete</strong><p>Inspect every solder joint, polarity and unintended bridge. Test continuity without power before connecting the supply.</p></>:
        step?<><div className="guide-inline-heading"><small>{currentSlide?.title}</small><strong>{step.title}</strong></div>
          <p>{step.detail}</p>
          {c.preparationOnly&&step.wireIds.length===1&&<small>Dimensions from the Sharpie-marked wire end. Wire preparation shows only this conductor.</small>}
          {c.stale&&<p className="guide-warning">The project changed after assembly started. Review the changes before continuing.</p>}
        </>:null}
    </div>
    <div className="guide-inline-navigation">
      <button type="button" onClick={c.previous} disabled={c.previousDisabled} title="Previous instruction"><ArrowLeft size={18}/></button>
      <span>{stage==='assembly'?('Step '+within+' of '+count):'Preparation'}</span>
      {stage==='assembly'&&step&&<button type="button" className="guide-physical-done"
        disabled={!c.guide.started||c.stale||step.requires.some(id=>!c.guide.completed.includes(id))}
        onClick={c.toggleDone}><Check size={15}/>{c.guide.completed.includes(step.id)?'Completed':'Mark done'}</button>}
      <button type="button" className="guide-next" onClick={c.next} disabled={c.nextDisabled}>{c.nextLabel}<ArrowRight size={17}/></button>
      <button type="button" title="Export 1:1 printed placement mask" onClick={()=>
        void exportPlacementPdf(useEditor.getState().document).catch(error=>window.alert(String(error)))}><Download size={16}/> 1:1 PDF</button>
    </div>
  </div>;
}

export function BuildEditWarning(){
  const warning=useEditor(s=>s.buildEditWarning),resolve=useEditor(s=>s.resolveBuildEdit);
  if(!warning)return null;
  return <div className="guide-modal-backdrop"><section className="guide-warning-dialog" role="alertdialog" aria-modal="true" aria-labelledby="build-edit-title">
    <TriangleAlert size={36}/><h2 id="build-edit-title">Your physical assembly has already started</h2>
    <p>This edit can make the project different from the board you are building. Completed work will not automatically match the new design.</p>
    <div><button autoFocus onClick={()=>resolve(false)}>Cancel edit</button><button className="guide-danger" onClick={()=>resolve(true)}>Apply edit and review the build</button></div>
  </section></div>;
}
