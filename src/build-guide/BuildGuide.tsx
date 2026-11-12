import {WindowChrome} from '../app/WindowChrome';
import {isTauri} from '@tauri-apps/api/core';
import {useEffect,useMemo,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Download,Eye,Play,RotateCcw,Save,TriangleAlert,X} from 'lucide-react';
import {useEditor} from '../app/store';
import {useModelAssets} from '../viewport/model-assets';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {collectDiagnostics} from '../domain/diagnostics';
import {designSnapshot,newGuide,makeGuide,changedObjects,prepareWire,mm,toggleCompletion} from '../domain/build-guide/plan';
import type {BuildGuideState,GuideReference,WireAllowance} from '../domain/build-guide/types';
import {Workspace3D,type CameraCommand} from '../viewport/Workspace3D';
import {DEFAULT_ASSEMBLY_VIEW} from '../app/assembly-view-settings';
import type {NavigationInput} from '../app/navigation-input';
import type {CameraViewSide} from '../viewport/camera-view-side';
import {GuideScene} from './GuideScene';
import {exportPlacementPdf} from './export';
import './build-guide.css';
const emptyFocus:GuideReference={componentIds:[],wireIds:[]};
export function BuildEditWarning(){
  const warning=useEditor(s=>s.buildEditWarning),resolve=useEditor(s=>s.resolveBuildEdit);
  if(!warning)return null;
  return <div className="guide-modal-backdrop"><section className="guide-warning-dialog" role="alertdialog" aria-modal="true" aria-labelledby="build-edit-title">
    <TriangleAlert size={36}/><h2 id="build-edit-title">Your physical assembly has already started</h2>
    <p>This edit can make the project different from the board you are building. Completed work will not automatically match the new design.</p>
    <p>The original build reference and progress will be retained. Review affected parts, wires and joints before continuing assembly.</p>
    <div><button autoFocus onClick={()=>resolve(false)}>Cancel edit</button><button className="guide-danger" onClick={()=>resolve(true)}>Apply edit and review the build</button></div>
  </section></div>;
}
function WireRuler({prep}:{prep:ReturnType<typeof prepareWire>}){
  const width=600,left=20,span=560,scale=span/Math.max(1,prep.cutMm);
  return <svg className="guide-wire-ruler" viewBox={`0 0 ${width} 90`} role="img" aria-label={`Straight wire ${mm(prep.cutMm)} millimetres, marked end at left`}>
    <line x1={left} y1={40} x2={left+span} y2={40} stroke="#21495a" strokeWidth={9}/>
    {prep.exposed.map((range,i)=><line key={i} x1={left+range.fromMm*scale} x2={left+range.toMm*scale} y1={40} y2={40} stroke="#d99453" strokeWidth={9}/>)}
    <circle cx={left} cy={40} r={7} fill="#17242d"/>
    <text x={left} y={20}>MARKED END · 0 mm</text><text x={left+span} y={20} textAnchor="end">{mm(prep.cutMm)} mm total</text>
    {prep.bends.map((b,i)=><g key={i}><line x1={left+b.atMm*scale} x2={left+b.atMm*scale} y1={33} y2={52} stroke="#dd7127"/><text x={left+b.atMm*scale} y={68} textAnchor="middle">{i+1}</text></g>)}
    <text x={left} y={86}>Copper = exposed sections. Numbers = bend positions, measured from the marked end.</text>
  </svg>;
}
export function BuildGuide({navigationInput,onSave}:{navigationInput:NavigationInput;onSave:()=>Promise<boolean>}){
  const project=useEditor(s=>s.document),update=useEditor(s=>s.updateBuildGuide),setMode=useEditor(s=>s.setBuildGuideMode);
  const records=useModelAssets(s=>s.records);
  const guide=useMemo(()=>project.buildGuide??newGuide(project),[project]);
  useEffect(()=>{if(!project.buildGuide)update(guide);},[project.buildGuide,guide,update]);
  const obstacles=useMemo(()=>componentObstacles(project),[project.board,project.boardInstances,project.placements,project.wires,project.kicad,project.junctions,records]);
  const plan=useMemo(()=>makeGuide(project,guide,obstacles),[project.board,project.boardInstances,
    project.placements,project.wires,project.kicad,project.junctions,guide.answers,guide.allowances,
    guide.started,guide.reviewedQuestions,obstacles]);
  const diagnostics=useMemo(()=>collectDiagnostics(project,records),[project.board,project.boardInstances,project.placements,project.wires,project.kicad,project.junctions,records]);
  const steps=useMemo(()=>plan.slides.flatMap(s=>s.substeps),[plan]);
  const index=Math.max(0,steps.findIndex(s=>s.id===guide.activeStepId)),step=steps[index];
  const [review,setReview]=useState<string|null>('overview');
  const [showAll,setShowAll]=useState(true),[viewSide,setViewSide]=useState<CameraViewSide>('component');
  const [camera,setCamera]=useState<CameraCommand>({preset:'isometric',revision:0});
  const [orthographic,setOrthographic]=useState(false),[status,setStatus]=useState(''),[reset,setReset]=useState(false);
  const [drafts,setDrafts]=useState<Record<string,WireAllowance>>({});
  const stale=guide.baseline!==designSnapshot(project);
  const changes=useMemo(()=>stale?changedObjects(guide.baseline,project):[],[stale,guide.baseline,project]);
  const question=plan.questions.find(q=>q.id===review);
  const focus:GuideReference=question??(review?emptyFocus:step??emptyFocus);
  const amend=(patch:Partial<BuildGuideState>)=>update({...guide,...patch});
  const choose=(id:string)=>{setReview(null);amend({activeStepId:id});};
  const focusCurrent=()=>{if(focus.point)setCamera(c=>({...c,focus:focus.point?[...focus.point] as [number,number,number]:undefined,revision:c.revision+1}));};
  useEffect(()=>{if(focus.point)setCamera(c=>({...c,focus:focus.point?[...focus.point] as [number,number,number]:undefined,revision:c.revision+1}));},[question?.id,step?.id,review]);
  const pending=step?.requires.filter(id=>!guide.completed.includes(id))??[];
  const canStart=!stale&&guide.reviewed&&guide.disclaimerAccepted&&!plan.blockers.length;
  const currentWire=step?.wireIds.length===1?project.wires.find(w=>w.id===step.wireIds[0]):undefined;
  const prep=currentWire?prepareWire(currentWire,guide.allowances[currentWire.id]):undefined;
  const run=async(action:()=>Promise<unknown>,success:string)=>{try{const result=await action();setStatus(result===false?'Cancelled.':success);}catch(error){setStatus(String(error));}};
  const gotoReview=()=>{setReview('overview');setShowAll(true);};
  const progress=guide.completed.filter(id=>steps.some(s=>s.id===id)).length;
  const referenceName=(id:string)=>project.kicad?.components.find(c=>c.id===id)?.reference??(project.wires.some(w=>w.id===id)?`Wire ${project.wires.findIndex(w=>w.id===id)+1}`:id);
  return <div className="build-guide-app">
    <div className="guide-window-title"><WindowChrome projectName={project.name} nativeMac={isTauri()&&/mac/i.test(navigator.platform)}/></div>
    <header className="guide-header"><button onClick={()=>setMode(false)}><ArrowLeft size={17}/> Project view</button>
      <div><strong>Build Guide</strong><span>{project.name}</span></div>
      <span className="guide-progress">{progress} / {steps.length} operations complete</span>
      <button onClick={()=>void run(()=>exportPlacementPdf(project),'1:1 PDF exported. Print at actual size and verify the 50 mm scale.')}><Download size={16}/> 1:1 PDF</button>
      <button onClick={()=>void run(onSave,'Project and build progress saved.')}><Save size={16}/> Save</button>
    </header>
    {stale&&<div className="guide-stale" role="alert"><TriangleAlert/><div><strong>STOP: this project differs from your build reference.</strong>
      <p>Affected: {changes.map(referenceName).join(', ')}. Your original reference and progress are retained. Review the physical assembly before starting a new guide.</p></div>
      <button onClick={()=>setReset(true)}>Review / restart guide</button></div>}
    {!stale&&guide.started&&<div className="guide-started">Physical assembly in progress · browsing does not change completion · project edits require a warning</div>}
    <div className="guide-layout">
      <nav className="guide-slides" aria-label="Build steps">
        <button className={`guide-review-link ${review?'active':''}`} onClick={gotoReview}><Eye size={18}/><span>Before you build<small>{plan.blockers.length?`${plan.blockers.length} items to resolve`:'Review and access confirmed'}</small></span></button>
        {review&&<div className="guide-question-list"><button className={review==='overview'?'active':''} onClick={gotoReview}>Full-project review</button>
          <button className={review==='measurements'?'active':''} onClick={()=>setReview('measurements')}>Wire cut / strip measurements</button>
          {plan.questions.map(q=><button key={q.id} className={review===q.id?'active':''} onClick={()=>setReview(q.id)}>
            <span>{guide.answers[q.id]==='yes'?'✓':guide.answers[q.id]==='no'?'!':'○'}</span>{q.title}</button>)}
        </div>}
        <div className="guide-nav-heading">ASSEMBLY SEQUENCE</div>
        {plan.slides.map((slide,i)=><section key={slide.id} className={`guide-slide ${!review&&slide.substeps.some(s=>s.id===step?.id)?'active':''}`}>
          <button className="guide-slide-title" onClick={()=>choose(slide.substeps[0].id)}><span className="guide-slide-number">{i+1}</span><span><small>{slide.phase}</small>{slide.title}</span>
            {slide.substeps.every(s=>guide.completed.includes(s.id))&&<Check size={16}/>}</button>
          {slide.substeps.map((s,j)=><button key={s.id} className={`guide-substep ${!review&&s.id===step?.id?'active':''}`} onClick={()=>choose(s.id)}>
            <span>{guide.completed.includes(s.id)?'✓':`${i+1}.${j+1}`}</span>{s.title}</button>)}
        </section>)}
        <button className="guide-reset" onClick={()=>setReset(true)}><RotateCcw size={14}/> Restart guide</button>
      </nav>
      <main className="guide-main">
        <div className="guide-view-toolbar"><span>READ-ONLY 3D ASSEMBLY</span><button aria-pressed={showAll} onClick={()=>setShowAll(v=>!v)}>{showAll?'Full project':'Current + completed'}</button>
          <button onClick={focusCurrent} disabled={!focus.point}>Focus current</button>
          <button onClick={()=>setViewSide(s=>s==='component'?'solder':'component')}>{viewSide==='component'?'View solder face':'View component face'}</button>
          <button onClick={()=>{setOrthographic(v=>!v);setCamera(c=>({preset:'top',revision:c.revision+1}));}}>{orthographic?'Perspective':'Plan view'}</button>
          <button onClick={()=>setCamera(c=>({preset:'isometric',revision:c.revision+1}))}>Isometric</button>
        </div>
        <div className="guide-viewport">
          <Workspace3D readOnly visibility={{...DEFAULT_ASSEMBLY_VIEW.visibility,airwires:false,solder:false}} displayStyle="shaded"
            projection={orthographic?'orthographic':'perspective'} viewSide={viewSide} onFacingSideChange={()=>{}}
            cameraCommand={camera} navigationInput={navigationInput}
            sceneContent={<GuideScene project={project} guide={guide} plan={plan} focus={focus} step={review?undefined:step} showAll={showAll}/>}/>
          <span className="guide-orbit-hint">Orbit and zoom to inspect · dot marks component face and forward corner</span>
        </div>
        <section className="guide-instructions" aria-live="polite">
          {review==='overview'?<>
            <div className="guide-eyebrow">BEFORE CUTTING OR SOLDERING</div><h1>Review the entire project first</h1>
            <p>Explore every slide, both board faces and all shared joints. Think through insertion, bending and soldering access before committing to the physical build.</p>
            <label className="guide-check"><input type="checkbox" checked={guide.reviewed} disabled={guide.started} onChange={e=>amend({reviewed:e.target.checked})}/> I have reviewed the complete project and assembly sequence.</label>
            <div className="guide-disclaimer"><strong>Responsibility for the build</strong><p>Protobo provides construction assistance, not a guarantee of design correctness or a working board. You are responsible for checking the circuit, dimensions, materials and assembly. Proceed at your own risk; the guide may contain errors.</p>
              <label><input type="checkbox" checked={guide.disclaimerAccepted} disabled={guide.started} onChange={e=>amend({disclaimerAccepted:e.target.checked})}/> I understand and will independently verify the build.</label></div>
            {diagnostics.length>0&&<details><summary>{diagnostics.length} project Problems to review</summary><ul>{diagnostics.map(d=><li key={d.id}><strong>{d.severity}: </strong>{d.message}</li>)}</ul></details>}
            <p className="guide-note">Access checks use conservative model bounds or footprint estimates. They do not establish hand/tool clearance. Review the highlighted questions and confirm the actual wire preparation dimensions.</p>
            {plan.blockers.length>0&&<details><summary>{plan.blockers.length} preparation items remain</summary><ul>{plan.blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></details>}
            <div className="guide-actions"><button onClick={()=>setReview('measurements')}>Review wire measurements <ArrowRight size={16}/></button>
              <button className="guide-primary" disabled={!canStart||guide.started} onClick={()=>{amend({started:true,reviewedQuestions:plan.questions,activeStepId:steps[0]?.id??''});setReview(null);setShowAll(false);}}><Play size={16}/> {guide.started?'Assembly started':'Start physical assembly'}</button></div>
          </>:review==='measurements'?<>
            <div className="guide-eyebrow">STRAIGHT WIRE PREPARATION</div><h1>Confirm cut tails and stripping</h1>
            <p>The modeled path does not specify extra insertion tails or real bend radius. Enter the additional tail length beyond each modeled endpoint and the total stripped length from each cut end. Values are in millimetres. Zero is valid only when the modeled path already includes the required tail.</p>
            <p className="guide-note">Existing intermediate stripped spans are preserved. Cut lengths are centerline-based; verify actual bend radius and fit with a sample before preparing a batch.</p>
            {project.wires.filter(w=>!(w.solderBridgeStart&&w.points.length===2)).map(w=>{
              const value=drafts[w.id]??guide.allowances[w.id]??{startMm:0,endMm:0,stripStartMm:0,stripEndMm:0};
              const wirePrep=prepareWire(w,value);return <div className="guide-measurement" key={w.id}>
                <strong>Wire {project.wires.indexOf(w)+1} · modeled path {mm(wirePrep.pathMm)} mm · cut {mm(wirePrep.cutMm)} mm {guide.allowances[w.id]?'✓ confirmed':''}</strong>
                <div className="guide-measurement-fields">{([['startMm','Marked-end extra tail'],['endMm','Other-end extra tail'],['stripStartMm','Marked-end strip'],['stripEndMm','Other-end strip']] as const).map(([key,label])=><label key={key}>{label}<input type="number" min="0" max="100" step="0.1" value={value[key]} disabled={guide.started||w.construction==='bareWire'&&key.startsWith('strip')} onChange={e=>setDrafts(d=>({...d,[w.id]:{...value,[key]:Number(e.target.value)}}))}/></label>)}</div>
                <button disabled={guide.started||Object.values(value).some(n=>!Number.isFinite(n)||n<0||n>100)||w.construction!=='bareWire'&&(value.stripStartMm<value.startMm||value.stripEndMm<value.endMm||value.stripStartMm+value.stripEndMm>wirePrep.cutMm)} onClick={()=>amend({allowances:{...guide.allowances,[w.id]:value}})}>Confirm wire dimensions</button>
              </div>;})}
            {!project.wires.length&&<p>No wires in this assembly.</p>}
          </>:question?<>
            <div className="guide-eyebrow">ASSEMBLY ACCESS REVIEW</div><h1>{question.title}</h1><p>{question.explanation}</p>
            <p className="guide-note">Highlighted: {question.componentIds.map(referenceName).concat(question.wireIds.map(referenceName)).join(', ')||'shared board hole'}. Inspect from both faces before answering.</p>
            <div className="guide-answer-buttons">{(['yes','no','unsure'] as const).map(answer=><button key={answer} disabled={guide.started} aria-pressed={guide.answers[question.id]===answer} onClick={()=>amend({answers:{...guide.answers,[question.id]:answer}})}>{answer==='yes'?'Yes, accessible / verified':answer==='no'?'No':'Not sure'}</button>)}</div>
            {guide.answers[question.id]==='no'&&<div className="guide-note">{question.kind==='access'?'This wire group will be inserted before components. Shared joints still wait for every conductor before soldering.':'This needs a design change before building.'} If access or fit remains difficult, reroute, reposition parts, or use a larger board with more spacing. <button onClick={()=>setMode(false)}>Return to project</button></div>}
          </>:step?<>
            <div className="guide-eyebrow">OPERATION {index+1} OF {steps.length} · {step.kind.toUpperCase()}</div><h1>{step.title}</h1><p>{step.detail}</p>
            {prep&&['cut','strip','bend'].includes(step.kind)&&<WireRuler prep={prep}/>}
            {pending.length>0&&<details><summary>{pending.length} required operations before completion</summary><ul>{pending.map(id=><li key={id}><button onClick={()=>choose(id)}>{steps.find(s=>s.id===id)?.title??id}</button></li>)}</ul></details>}
            {!guide.started&&<p className="guide-note">Previewing only. Complete the preparation review and explicitly start physical assembly to record progress.</p>}
            <div className="guide-actions"><button disabled={index===0} onClick={()=>choose(steps[index-1].id)}><ArrowLeft size={16}/> Previous</button>
              <button className="guide-primary" disabled={!guide.started||stale||!canStart||!guide.completed.includes(step.id)&&pending.length>0} onClick={()=>amend({completed:toggleCompletion(guide.completed,step,plan)})}><Check size={16}/> {guide.completed.includes(step.id)?'Mark incomplete':'Mark physically complete'}</button>
              <button disabled={index===steps.length-1} onClick={()=>choose(steps[index+1].id)}>Next <ArrowRight size={16}/></button></div>
          </>:null}
        </section>
        {status&&<div className="guide-status" role="status">{status}<button onClick={()=>setStatus('')} aria-label="Dismiss status"><X size={14}/></button></div>}
      </main>
    </div>
    {reset&&<div className="guide-modal-backdrop"><section className="guide-warning-dialog" role="alertdialog" aria-modal="true" aria-labelledby="reset-guide-title"><TriangleAlert/><h2 id="reset-guide-title">Start a new build reference?</h2>
      <p>This clears recorded completion, answers and measurements. It does not undo physical work. Compare any assembled parts with the changed design before continuing.</p>
      <p>Save a copy of the project first if you need to retain the previous build record.</p><div><button autoFocus onClick={()=>setReset(false)}>Keep existing guide</button><button className="guide-danger" onClick={()=>{update(newGuide(project));setDrafts({});setReset(false);gotoReview();}}>Start new guide</button></div></section></div>}
  </div>;
}
