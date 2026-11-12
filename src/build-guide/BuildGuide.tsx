import {WindowChrome} from '../app/WindowChrome';
import {isTauri} from '@tauri-apps/api/core';
import {useEffect,useMemo,useState} from 'react';
import {ArrowLeft,ArrowRight,Check,Download,Eye,RotateCcw,Save,TriangleAlert,X,SlidersHorizontal,RefreshCcw} from 'lucide-react';
import {useEditor} from '../app/store';
import {useModelAssets} from '../viewport/model-assets';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import {collectDiagnostics} from '../domain/diagnostics';
import {assemblyBoards} from '../domain/document';
import {designSnapshot,newGuide,makeGuide,changedObjects,prepareWire,mm,toggleCompletion,boardDot} from '../domain/build-guide/plan';
import type {BuildGuideState,GuideReference} from '../domain/build-guide/types';
import {Workspace3D,type CameraCommand} from '../viewport/Workspace3D';
import {DEFAULT_ASSEMBLY_VIEW,ASSEMBLY_LAYERS,type AssemblyLayer} from '../app/assembly-view-settings';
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
    guide.started,guide.reviewedQuestions,guide.reviewedAccessFindings,obstacles]);
  const diagnostics=useMemo(()=>collectDiagnostics(project,records),[project.board,project.boardInstances,project.placements,project.wires,project.kicad,project.junctions,records]);
  const steps=useMemo(()=>plan.slides.flatMap(s=>s.substeps),[plan]);
  const boards=useMemo(()=>assemblyBoards(project),[project.board,project.boardInstances]);
  const currentIndex=Math.max(0,steps.findIndex(s=>s.id===guide.activeStepId));
  const step=steps[currentIndex];
  const [stage,setStage]=useState<string|null>(guide.started?null:(guide.activeStage??'terms'));
  const [showAll,setShowAll]=useState(true);
  const [viewSide,setViewSide]=useState<CameraViewSide>('component');
  const [camera,setCamera]=useState<CameraCommand>({preset:'isometric',revision:0});
  const [orthographic,setOrthographic]=useState(false);
  const [layers,setLayers]=useState({...DEFAULT_ASSEMBLY_VIEW.visibility,airwires:false,solder:true});
  const [showLayers,setShowLayers]=useState(false);
  const [status,setStatus]=useState(''),[reset,setReset]=useState(false),[replay,setReplay]=useState(0);
  const stale=guide.baseline!==designSnapshot(project);
  const changes=useMemo(()=>stale?changedObjects(guide.baseline,project):[],[stale,guide.baseline,project]);
  const amend=(patch:Partial<BuildGuideState>)=>update({...guide,...patch});
  const choose=(id:string)=>{setStage(null);amend({activeStepId:id,activeStage:'assembly'});};
  const moveStage=(next:string)=>{setStage(next);amend({activeStage:next});};
  const isReference=stage?.startsWith('reference:')??false;
  const referenceIndex=isReference?Number(stage!.slice('reference:'.length)):0;
  const refBoard=boards[referenceIndex]??boards[0];
  const question=plan.questions.find(q=>q.id===stage);
  const earlyFocus:GuideReference={
    componentIds:[...new Set(plan.accessFindings.flatMap(q=>q.componentIds))],
    wireIds:[...new Set(plan.accessFindings.flatMap(q=>q.wireIds))],
    point:plan.accessFindings[0]?.point,
  };
  const focus:GuideReference=isReference&&refBoard?
    {boardId:refBoard.id,componentIds:[],wireIds:[],point:boardDot(refBoard)}:
    stage==='review:early'?earlyFocus:question??(stage?emptyFocus:step??emptyFocus);
  const isPrep=stage===null&&Boolean(step&&['cut','strip','mark','bend'].includes(step.kind));
  const visibility=isPrep?Object.fromEntries(ASSEMBLY_LAYERS.map(k=>[k,false])) as typeof layers:
    {...layers,board:layers.board&&step?.kind!=='flip',airwires:false};
  const wireNets=useMemo(()=>electricalForProject(project).wireNets,[project.wires,project.placements,project.kicad,project.junctions,project.board,project.boardInstances]);
  const currentWire=step?.wireIds.length===1?project.wires.find(w=>w.id===step.wireIds[0]):undefined;
  const wireColor=currentWire?(wireNets[currentWire.id]?projectNetColor(project,wireNets[currentWire.id]):'#FE7439'):undefined;
  const prep=currentWire?prepareWire(currentWire,guide.allowances[currentWire.id]):undefined;
  const pending=step?.requires.filter(id=>!guide.completed.includes(id))??[];
  const canStart=!stale&&guide.disclaimerAccepted&&!plan.blockers.length;
  const progress=guide.completed.filter(id=>steps.some(s=>s.id===id)).length;
  const referenceName=(id:string)=>project.kicad?.components.find(c=>c.id===id)?.reference??
    (project.wires.some(w=>w.id===id)?'Wire '+(project.wires.findIndex(w=>w.id===id)+1):id);
  const focusCurrent=()=>{if(focus.point)setCamera(c=>({...c,focus:[...focus.point!] as [number,number,number],revision:c.revision+1}));};
  useEffect(()=>{
    if(stage==='terms'||stage==='finished')return;
    if(focus.point)setCamera(c=>({...c,focus:[...focus.point!] as [number,number,number],
      distance:isPrep&&prep?Math.max(48,prep.cutMm*1.25):undefined,revision:c.revision+1}));
    if(stage===null&&step?.kind==='flip'){
      setViewSide(step.targetFace==='top'?'solder':'component');
      setCamera(c=>({preset:'isometric',focus:focus.point?[...focus.point] as [number,number,number]:undefined,revision:c.revision+1}));
    }else if(stage===null&&step?.kind==='solder'){
      setViewSide(step.targetFace==='top'?'component':'solder');
    }else if(stage===null&&step?.kind==='place'){
      const placement=project.placements?.find(p=>p.componentId===step.componentIds[0]);
      setViewSide(placement?.side==='bottom'?'solder':'component');
    }else if(isReference)setViewSide('component');
  },[stage,step?.id,focus.point?.[0],focus.point?.[1],focus.point?.[2]]);
  const startAssembly=()=>{
    if(guide.started){setStage(null);amend({activeStage:'assembly'});return;}
    if(!canStart)return;
    amend({started:true,reviewed:true,reviewedQuestions:plan.questions,
      reviewedAccessFindings:plan.accessFindings,activeStepId:steps[0]?.id??'',activeStage:'assembly'});
    setStage(null);setShowAll(false);
  };
  const next=()=>{
    if(stage==='terms'){if(guide.disclaimerAccepted)moveStage('reference:0');return;}
    if(isReference){moveStage(referenceIndex+1<boards.length?'reference:'+(referenceIndex+1):'review:orientation');return;}
    if(stage==='review:orientation'){if(guide.answers[stage]==='yes')moveStage('review:access');return;}
    if(stage==='review:access'){
      if(guide.answers[stage]!=='yes')return;
      if(plan.accessFindings.length){moveStage('review:early');return;}
      startAssembly();return;
    }
    if(stage==='review:early'){startAssembly();return;}
    if(stage==='finished')return;
    if(currentIndex<steps.length-1)choose(steps[currentIndex+1].id);
    else if(guide.completed.includes('inspect')){setStage('finished');amend({activeStage:'finished'});}
  };
  const previous=()=>{
    if(stage==='terms')return;
    if(isReference){moveStage(referenceIndex===0?'terms':'reference:'+(referenceIndex-1));return;}
    if(stage==='review:orientation'){moveStage('reference:'+(boards.length-1));return;}
    if(stage==='review:access'){moveStage('review:orientation');return;}
    if(stage==='review:early'){moveStage('review:access');return;}
    if(stage==='finished'){setStage(null);return;}
    if(currentIndex>0)choose(steps[currentIndex-1].id);
    else moveStage(plan.accessFindings.length?'review:early':'review:access');
  };
  const nextDisabled=stage==='terms'?!guide.disclaimerAccepted:
    stage==='review:orientation'||stage==='review:access'?guide.answers[stage]!=='yes'||(stage==='review:access'&&!plan.accessFindings.length&&!canStart):
    stage==='review:early'?!canStart:
    stage===null?currentIndex>=steps.length-1&&!guide.completed.includes('inspect'):stage==='finished';
  useEffect(()=>{
    const onKeyDown=(e:KeyboardEvent)=>{
      if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      const target=e.target;
      if(target instanceof HTMLElement&&target.closest('input, textarea, select, [contenteditable="true"]'))return;
      if(e.key==='ArrowLeft'&&stage!=='terms'){e.preventDefault();previous();}
      else if(e.key==='ArrowRight'&&!nextDisabled&&!stale){e.preventDefault();next();}
    };
    window.addEventListener('keydown',onKeyDown);
    return ()=>window.removeEventListener('keydown',onKeyDown);
  },[previous,next,nextDisabled,stale]);
  const nextLabel=stage==='review:early'||(stage==='review:access'&&!plan.accessFindings.length)?
    'Start physical assembly':stage===null&&currentIndex>=steps.length-1?'Finish guide':'Next';
  const run=async(action:()=>Promise<unknown>,success:string)=>{
    try{const result=await action();setStatus(result===false?'Cancelled.':success);}
    catch(error){setStatus(String(error));}
  };
  return <div className="build-guide-app">
    <div className="guide-window-title"><WindowChrome projectName={project.name} nativeMac={isTauri()&&/mac/i.test(navigator.platform)}/></div>
    <header className="guide-header">
      <button onClick={()=>setMode(false)}><ArrowLeft size={17}/> Project view</button>
      <div><strong>Build Guide</strong><span>{project.name}</span></div>
      <span className="guide-progress">{progress} / {steps.length} operations complete</span>
      <button onClick={()=>void run(()=>exportPlacementPdf(project),'1:1 PDF exported. Print at actual size and verify the 50 mm scale.')}><Download size={16}/> 1:1 PDF</button>
      <button onClick={()=>void run(onSave,'Project and build progress saved.')}><Save size={16}/> Save</button>
    </header>
    {stale&&<div className="guide-stale" role="alert"><TriangleAlert/><div><strong>STOP: this project differs from your build reference.</strong>
      <p>Affected: {changes.map(referenceName).join(', ')}. The original build reference and progress are retained. Review the physical assembly before restarting.</p></div>
      <button onClick={()=>setReset(true)}>Review / restart guide</button></div>}
    <div className="guide-layout">
      <nav className="guide-slides" aria-label="Build steps">
        <button className={'guide-review-link'+(stage!==null?' active':'')} onClick={()=>moveStage('terms')}><Eye size={18}/><span>Before you build<small>Terms, reference dot and visual checks</small></span></button>
        {stage!==null&&stage!=='finished'&&<div className="guide-question-list">
          <button className={stage==='terms'?'active':''} onClick={()=>moveStage('terms')}>1. Responsibility and safety</button>
          {boards.map((board,i)=><button key={board.id} className={stage==='reference:'+i?'active':''} onClick={()=>moveStage('reference:'+i)}>2. Mark {board.name}</button>)}
          <button className={stage==='review:orientation'?'active':''} onClick={()=>moveStage('review:orientation')}>3. Check placement and orientation</button>
          <button className={stage==='review:access'?'active':''} onClick={()=>moveStage('review:access')}>4. Check wiring and access</button>
          {!!plan.accessFindings.length&&<button className={stage==='review:early'?'active':''} onClick={()=>moveStage('review:early')}>5. Wire-first access review</button>}
        </div>}
        <div className="guide-nav-heading">ASSEMBLY SEQUENCE</div>
        {plan.slides.map((slide,i)=><section key={slide.id} className={'guide-slide'+(stage===null&&slide.substeps.some(s=>s.id===step?.id)?' active':'')}>
          <button className="guide-slide-title" onClick={()=>choose(slide.substeps[0].id)}>
            <span className="guide-slide-number">{i+1}</span>
            <span><small>{slide.phase}</small>{slide.title}</span>
            {slide.substeps.every(s=>guide.completed.includes(s.id))&&<Check size={16}/>}
          </button>
          {stage===null&&slide.substeps.some(s=>s.id===step?.id)&&slide.substeps.map((s,j)=><button key={s.id}
            className={'guide-substep'+(s.id===step?.id?' active':'')} onClick={()=>choose(s.id)}>
            <span>{guide.completed.includes(s.id)?'✓':String(i+1)+'.'+String(j+1)}</span>{s.title}
          </button>)}
        </section>)}
        <button className="guide-reset" onClick={()=>setReset(true)}><RotateCcw size={14}/> Restart guide</button>
      </nav>
      <main className="guide-main">
        <div className="guide-view-toolbar">
          <span>{isPrep?'WIRE PREPARATION · ISOLATED VIEW':'READ-ONLY 3D ASSEMBLY'}</span>
          {!isPrep&&<>
            <button aria-pressed={showAll} onClick={()=>setShowAll(v=>!v)}>{showAll?'Full project':'Current + completed'}</button>
            <div className="guide-visibility-anchor">
              <button aria-expanded={showLayers} onClick={()=>setShowLayers(v=>!v)}><SlidersHorizontal size={14}/> Visibility</button>
              {showLayers&&<div className="guide-visibility-popover">
                {ASSEMBLY_LAYERS.filter(k=>k!=='airwires').map(layer=><label key={layer}>
                  <input type="checkbox" checked={layers[layer]} onChange={e=>setLayers(v=>({...v,[layer as AssemblyLayer]:e.target.checked}))}/>
                  {layer.replace(/([A-Z])/g,' $1').toLowerCase()}
                </label>)}
              </div>}
            </div>
          </>}
          <button onClick={focusCurrent} disabled={!focus.point}>Focus</button>
          {!isPrep&&<button onClick={()=>setViewSide(s=>s==='component'?'solder':'component')}>{viewSide==='component'?'Solder face':'Component face'}</button>}
          <button onClick={()=>{setOrthographic(v=>!v);setCamera(c=>({preset:'top',revision:c.revision+1}));}}>{orthographic?'Perspective':'Plan view'}</button>
          <button onClick={()=>setCamera(c=>({preset:'isometric',revision:c.revision+1}))}>Isometric</button>
          {(isReference||stage===null&&step&&['mark','bend','place','flip','solder','insert'].includes(step.kind))&&
            <button onClick={()=>setReplay(v=>v+1)}><RefreshCcw size={13}/> Replay</button>}
        </div>
        <div className="guide-viewport">
          <Workspace3D readOnly visibility={visibility} displayStyle="shaded"
            projection={orthographic?'orthographic':'perspective'} viewSide={viewSide} onFacingSideChange={()=>{}}
            cameraCommand={camera} navigationInput={navigationInput}
            sceneContent={<GuideScene key={replay} project={project} guide={guide} plan={plan} focus={focus}
              step={stage===null?step:undefined} showAll={showAll} visibility={visibility}
              preparationOnly={isPrep} referenceMark={isReference} prepColor={wireColor}/>}/>
          <span className="guide-orbit-hint">{isPrep?'Only this wire is shown. All measurements start from its Sharpie-marked end.':
            'Orbit, zoom, switch faces and hide individual layers to inspect.'}</span>
        </div>
        <section className="guide-instructions" aria-live="polite">
          {stage==='terms'?<>
            <div className="guide-eyebrow">PREPARATION · 1</div><h1>Before you build</h1>
            <p>Protobo provides construction assistance, not a guarantee of circuit correctness or a working board. Independently check the circuit, dimensions, polarity, materials and electrical safety. Some installation and access constraints cannot be inferred from a model.</p>
            <label className="guide-check"><input type="checkbox" checked={guide.disclaimerAccepted} disabled={guide.started}
              onChange={e=>amend({disclaimerAccepted:e.target.checked})}/> I understand and accept responsibility for verifying the physical build.</label>
            {diagnostics.length>0&&<details><summary>{diagnostics.length} project problems to review</summary><ul>
              {diagnostics.map(d=><li key={d.id}><strong>{d.severity}: </strong>{d.message}</li>)}
            </ul></details>}
            {plan.blockers.filter(s=>!s.includes('Check')&&!s.includes('Double-check')).length>0&&
              <details><summary>Design issues requiring attention</summary><ul>
                {plan.blockers.filter(s=>!s.includes('Check')&&!s.includes('Double-check')).map((s,i)=><li key={i}>{s}</li>)}
              </ul></details>}
          </>:isReference?<>
            <div className="guide-eyebrow">PREPARATION · BOARD REFERENCE {referenceIndex+1} OF {boards.length}</div>
            <h1>Mark the reference dot on {refBoard?.name??'the board'}</h1>
            <p>The Sharpie animation shows exactly where to mark the real perfboard. This dot identifies the component face and forward corner. Keep the mark in place when turning the board over. Column 1, row 1 is the nearest hole to the dot.</p>
            <p className="guide-note">Match the physical board to the 3D view before making the mark. You can replay the animation or orbit the camera to check the corner.</p>
          </>:question?<>
            <div className="guide-eyebrow">PREPARATION · VISUAL REVIEW</div>
            <h1>{question.title}</h1><p>{question.explanation}</p>
            <p>Inspect both board faces using the viewport controls. Everything remains in its normal material and colour. The visibility menu lets you hide parts, wires and other layers without changing the design.</p>
            <div className="guide-answer-buttons">
              {(['yes','no','unsure'] as const).map(answer=><button key={answer} aria-pressed={guide.answers[question.id]===answer}
                disabled={guide.started} onClick={()=>amend({answers:{...guide.answers,[question.id]:answer}})}>
                {answer==='yes'?'Checked, looks workable':answer==='no'?'Needs design changes':'Not sure yet'}
              </button>)}
            </div>
            {guide.answers[question.id]==='no'&&<p className="guide-note">Return to the editor to correct the placement or routing before proceeding. <button onClick={()=>setMode(false)}>Open editor</button></p>}
            {stage==='review:access'&&plan.blockers.length>0&&guide.answers[question.id]==='yes'&&<details><summary>Remaining items blocking assembly</summary><ul>{plan.blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></details>}
          </>:stage==='review:early'?<>
            <div className="guide-eyebrow">PREPARATION · CONSTRUCTION ACCESS</div>
            <h1>Some wires need to go in before their components</h1>
            <p>Protobo found {plan.accessFindings.length} possible access conflicts between wire routes and nearby component bodies. These wires are placed first, while the space above them is still clear. Their shared solder joints will remain unsoldered until all required component pins and wires have been installed.</p>
            <p>Inspect the affected routes and components using the normal viewport controls. The routing order is adjusted only for these wires.</p>
            {plan.accessFindings.map(f=><p key={f.id}><strong>{f.title}:</strong> This wire may be difficult to fit after the nearby component has been mounted. Protobo schedules it before that component; leave any shared hole unsoldered until the later joint step.</p>)}
            <p className="guide-note">These checks are conservative. If the real part prevents insertion or soldering even in this order, the design needs a physical adjustment before building.</p>
          </>:stage==='finished'?<>
            <div className="guide-eyebrow">ASSEMBLY COMPLETE</div><h1>Recorded assembly complete</h1>
            <p>Every operation has been marked physically complete. Compare both sides of the real board against the model and verify polarity, joint quality, missing connections and shorts before supplying power.</p>
          </>:step?<>
            <div className="guide-eyebrow">ASSEMBLY · {currentIndex+1} OF {steps.length} · {step.kind.toUpperCase()}</div>
            <h1>{step.title}</h1><p>{step.detail}</p>
            {isPrep&&prep&&<>
              <p><span className="guide-wire-swatch" style={{background:wireColor}}/>
                Wire colour shown above, {mm(currentWire!.diameterMm)} mm diameter{currentWire?.construction==='bareWire'?' · bare conductor':''}.
              </p>
              <WireRuler prep={prep}/>
              {step.kind==='mark'&&<p className="guide-note">Colour just one end with the Sharpie. All bend distances and wire-insertion references use this marked end, not the other end.</p>}
            </>}
            {step.kind==='flip'&&<p className="guide-note">The complete assembly rotates in 3D. Keep track of the reference dot and find the indicated solder face of your real board.</p>}
            {pending.length>0&&<details><summary>{pending.length} physical operations required before completion</summary><ul>
              {pending.map(id=><li key={id}><button onClick={()=>choose(id)}>{steps.find(s=>s.id===id)?.title??id}</button></li>)}
            </ul></details>}
            {!guide.started&&<p className="guide-note">This is a preview. The preparation wizard must be completed before physical progress can be recorded.</p>}
          </>:null}
        </section>
        <div className="guide-navigation">
          <button onClick={previous} disabled={stage==='terms'}><ArrowLeft size={16}/> Previous</button>
          <span>{stage===null&&step?'Substep '+(currentIndex+1)+' of '+steps.length:
            stage==='finished'?'Completed':'Preparation'}</span>
          {stage===null&&step&&<button className={guide.completed.includes(step.id)?'guide-done':''}
            disabled={!guide.started||stale||!guide.completed.includes(step.id)&&pending.length>0}
            onClick={()=>amend({completed:toggleCompletion(guide.completed,step,plan)})}>
            <Check size={16}/> {guide.completed.includes(step.id)?'Mark incomplete':'Mark physically complete'}</button>}
          <button className="guide-primary" disabled={nextDisabled||stale} onClick={next}>{nextLabel}<ArrowRight size={16}/></button>
        </div>
        {status&&<div className="guide-status" role="status">{status}<button onClick={()=>setStatus('')} aria-label="Dismiss status"><X size={14}/></button></div>}
      </main>
    </div>
    {reset&&<div className="guide-modal-backdrop"><section className="guide-warning-dialog" role="alertdialog" aria-modal="true" aria-labelledby="reset-guide-title">
      <TriangleAlert/><h2 id="reset-guide-title">Start a new build reference?</h2>
      <p>This clears recorded completion, answers and measurements. It does not undo physical work. Compare any assembled parts with the changed design before continuing.</p>
      <p>Save a separate project copy first if you need to retain the previous build record.</p>
      <div><button autoFocus onClick={()=>setReset(false)}>Keep existing guide</button>
        <button className="guide-danger" onClick={()=>{update(newGuide(project));setReset(false);setStage('terms');setShowAll(true);}}>Start new guide</button></div>
    </section></div>}
  </div>;
}
