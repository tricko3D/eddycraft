import {useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,Check,GitBranch,RefreshCw,Route,RotateCcw,SlidersHorizontal,X,GripVertical} from 'lucide-react';
import {CadSelect} from '../app/CadSelect';
import {displayKiCadNetName} from '../domain/kicad-nets';
import {DEFAULT_ROUTE_SETTINGS,ROUTE_PRESETS,normalizeTechniqueOrder,type RouteTechnique,type RouteSettings,type RouteMetric,
  type RoutePreset,type RouteCandidate,type RouteProgress} from './routing-model';

const METRICS:{key:RouteMetric;label:string}[]=[
  {key:'sides',label:'Fewer board sides'},
  {key:'levels',label:'Fewer elevation levels'},
  {key:'bends',label:'Fewer bends'},
  {key:'transitions',label:'Fewer side transitions'},
  {key:'congestion',label:'Physical accessibility'},
  {key:'length',label:'Shorter wires'},
];
const STYLES:{id:Exclude<RoutePreset,'custom'>;label:string}[]=[
  {id:'easy',label:'Easy to Build'},
  {id:'flat',label:'Flat Wiring'},
  {id:'single',label:'Single Side'},
  {id:'compact',label:'Compact'},
];
const TECHNIQUES:Record<RouteTechnique,{label:string;difficulty:number;description:string}>={
  bareWire:{label:'Bare wire',difficulty:1,description:'Straight exposed conductor, no diagonal runs'},
  solderBridge:{label:'Adjacent-pad solder bridge',difficulty:2,description:'Up to four cardinal neighbours around one pad, five connected pads in a cross'},
  sharedJoint:{label:'Shared solder joint',difficulty:3,description:'Up to four wires per pad, one incoming wire from each cardinal direction'},
};
const FIELD_RANGE=(n:number)=>Number.isFinite(n)?n:0;
/** Count real multiway physical contacts, not speculative planned forks. */
function physicalForkCount(candidate:RouteCandidate):number{
  const sites=new Map<string,Set<string>>();
  for(const wire of candidate.wires){
    const anchors=[wire.start,
      ...(wire.end.kind==='connected'?[wire.end.anchor]:[]),
      ...(wire.solderBridgeStart?[wire.solderBridgeStart]:[])];
    for(const anchor of anchors){
      const key=anchor.boardId+':'+anchor.hole.column+':'+anchor.hole.row;
      const attached=sites.get(key)??new Set<string>();
      attached.add(wire.id);sites.set(key,attached);
    }
  }
  return [...sites.values()].filter(ids=>ids.size>=3).length;
}
function RoutingSearchProgress({progress,compact=false}:{
  progress:RouteProgress|null;compact?:boolean;
}){
  const stage=progress?.phase==='validating'?'Checking route validity':
    progress?.phase==='searching'?'Searching physical routes':'Preparing routing graph';
  const total=progress?.totalAttempts??0;
  return <div className={compact?'route-progress compact':'route-progress'} role="status">
    <div className="route-progress-header">
      <span className="route-progress-spinner" aria-hidden="true"/>
      <strong>{stage}</strong>
    </div>
    {progress&&<>
      {total>0?<progress max={Math.max(1,total)} value={progress.completedAttempts}
        aria-label="Completed routing alternatives search attempts"/>:
        <progress max={Math.max(1,progress.budgetMs)}
          value={Math.min(progress.elapsedMs,progress.budgetMs)}
          aria-label="Elapsed native routing search budget"/>}
      <div className="route-progress-stats">
        <span>{total>0?'Search '+progress.completedAttempts+' / '+total:
          progress.completedAttempts.toLocaleString()+' searches explored'}</span>
        <span>{progress.candidatesFound} valid alternative{progress.candidatesFound===1?'':'s'}</span>
      </div>
      {progress.totalLinks>0&&<small>
        Link {Math.min(progress.currentLink,progress.totalLinks)} / {progress.totalLinks}
        {progress.netId?' · '+displayKiCadNetName(progress.netId):''}
      </small>}
      {!compact&&<small>{progress.expandedNodes.toLocaleString()} search nodes ·
        {' '}{(progress.elapsedMs/1000).toFixed(1)} / {(progress.budgetMs/1000).toFixed(0)} s search budget
      </small>}
    </>}
  </div>;
}
export function RoutingManagerPanel({settings,onChange,onGenerate,busy,onCancel,nets,
  cacheMessage,missingModelCount,progress}:{settings:RouteSettings;onChange:(next:RouteSettings)=>void;
    onGenerate:()=>void;busy:boolean;onCancel:()=>void;
    nets:readonly string[];cacheMessage:string|null;missingModelCount:number;
    progress:RouteProgress|null}){
  const [advanced,setAdvanced]=useState(false);
  const [constraints,setConstraints]=useState(false);
  const [dragTechnique,setDragTechnique]=useState<RouteTechnique|null>(null);
  const order=normalizeTechniqueOrder(settings.techniqueOrder);
  const moveTechnique=(from:RouteTechnique,to:RouteTechnique)=>{
    if(from===to)return;
    const next=order.filter(value=>value!==from);
    next.splice(next.indexOf(to),0,from);
    onChange({...settings,techniqueOrder:next});
  };
  const stepTechnique=(technique:RouteTechnique,delta:number)=>{
    const index=order.indexOf(technique),destination=index+delta;
    if(destination<0||destination>=order.length)return;
    const next=[...order];[next[index],next[destination]]=[next[destination],next[index]];
    onChange({...settings,techniqueOrder:next});
  };
  const update=<K extends keyof RouteSettings>(key:K,value:RouteSettings[K])=>
    onChange({...settings,[key]:value});
  const choose=(preset:Exclude<RoutePreset,'custom'>)=>
    onChange({...settings,preset,weights:{...ROUTE_PRESETS[preset]}});
  return <aside className="browser-panel routing-manager-panel" aria-label="RoutingManager">
    <div className="panel-heading"><span>ROUTING MANAGER</span></div>
    <div className="browser-scroll routing-manager-form">
      <section className="route-section">
        <strong>Routing scope</strong>
        <CadSelect ariaLabel="Routing scope" value={settings.scope}
          options={[{value:'all',label:'All unrouted nets'},{value:'selected',label:'Selected net'}]}
          onChange={value=>update('scope',value as RouteSettings['scope'])}/>
        {settings.scope==='selected'&&<CadSelect ariaLabel="Select net to route"
          value={settings.selectedNet??''}
          options={nets.map(id=>({value:id,label:displayKiCadNetName(id)}))}
          placeholder="Choose a net"
          onChange={value=>update('selectedNet',value)}/>}
      </section>
      <section className="route-section">
        <strong>Routing style</strong>
        <div className="route-presets">
          {STYLES.map(option=><button type="button" key={option.id}
            className={settings.preset===option.id?'route-preset active':'route-preset'}
            aria-pressed={settings.preset===option.id}
            onClick={()=>choose(option.id)}>{option.label}</button>)}
        </div>
        {settings.preset==='custom'&&<small>Custom weighting</small>}
      </section>
      <section className="route-section route-techniques">
        <strong>Connection technique priority</strong>
        <small>Drag to reorder. Rust explores alternate methods across search attempts,
          then ranks solutions using this priority. Arrow keys also reorder.</small>
        <div className="route-technique-list" role="list" aria-label="Routing method priority">
          {order.map((technique,index)=>{
            const item=TECHNIQUES[technique];
            return <div key={technique} role="listitem"
              className={'route-technique'+(dragTechnique===technique?' dragging':'')}
              onDragOver={event=>event.preventDefault()}
              onDrop={event=>{
                event.preventDefault();
                if(dragTechnique)moveTechnique(dragTechnique,technique);
                setDragTechnique(null);
              }}>
              <button type="button" className="route-technique-handle"
                draggable aria-label={item.label+', position '+(index+1)+
                  '. Drag or press up/down arrows to change priority'}
                onDragStart={event=>{
                  event.dataTransfer.effectAllowed='move';
                  event.dataTransfer.setData('text/plain',technique);
                  setDragTechnique(technique);
                }}
                onDragEnd={()=>setDragTechnique(null)}
                onKeyDown={event=>{
                  if(event.key==='ArrowUp'||event.key==='ArrowDown'){
                    event.preventDefault();
                    stepTechnique(technique,event.key==='ArrowUp'?-1:1);
                  }
                }}><GripVertical size={17}/></button>
              <span className="route-technique-index">{index+1}</span>
              <span className="route-technique-copy"><b>{item.label}</b>
                <small>{item.description}</small></span>
              <span className="route-technique-difficulty"
                title="Estimated relative difficulty when assembling by hand">
                {item.difficulty}/5
              </span>
            </div>;
          })}
        </div>
      </section>
      <section className="route-section">
        <button type="button" className="route-disclosure"
          onClick={()=>setAdvanced(v=>!v)} aria-expanded={advanced}>
          {advanced?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          <SlidersHorizontal size={14}/> Advanced preferences
        </button>
        {advanced&&METRICS.map(item=><label key={item.key} className="route-slider">
          <span>{item.label}<b>{settings.weights[item.key]}%</b></span>
          <input type="range" min="0" max="100" step="5"
            value={settings.weights[item.key]}
            onChange={event=>onChange({...settings,preset:'custom',
              weights:{...settings.weights,[item.key]:Number(event.target.value)}})}/>
        </label>)}
      </section>
      <section className="route-section">
        <button type="button" className="route-disclosure" aria-expanded={constraints}
          onClick={()=>setConstraints(v=>!v)}>
          {constraints?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          Physical constraints
        </button>
        {constraints&&<div className="route-constraints">
          <label>Allowed board sides
            <CadSelect ariaLabel="Allowed routing sides" value={settings.side}
              options={[{value:'both',label:'Both sides'},{value:'top',label:'Component side only'},
                {value:'bottom',label:'Solder side only'}]}
              onChange={value=>update('side',value as RouteSettings['side'])}/>
          </label>
          <label>Maximum elevation levels
            <input type="number" min="1" max="8" value={settings.maxLevels}
              onChange={e=>update('maxLevels',Math.max(1,Math.min(8,FIELD_RANGE(+e.target.value))))}/>
          </label>
          <label>Maximum height (mm)
            <input type="number" min=".8" max="50" step=".2" value={settings.maximumHeightMm}
              onChange={e=>update('maximumHeightMm',Math.max(.8,Math.min(50,FIELD_RANGE(+e.target.value))))}/>
          </label>
          <label>Wire diameter (mm)
            <input type="number" min=".2" max="2" step=".05" value={settings.diameterMm}
              onChange={e=>update('diameterMm',Math.max(.2,Math.min(2,FIELD_RANGE(+e.target.value))))}/>
          </label>
          <label>Additional clearance (mm)
            <input type="number" min=".08" max="2" step=".02" value={settings.clearanceMm}
              onChange={e=>update('clearanceMm',Math.max(.08,Math.min(2,FIELD_RANGE(+e.target.value))))}/>
          </label>
          <button className="route-reset" type="button" onClick={()=>onChange({
            ...DEFAULT_ROUTE_SETTINGS,scope:settings.scope,selectedNet:settings.selectedNet,
          })}><RotateCcw size={12}/> Restore defaults</button>
        </div>}
      </section>
      <section className="route-section">
        <strong>Search mode</strong>
        <label className="route-deep-toggle">
          <input type="checkbox" checked={Boolean(settings.deepSearch)}
            onChange={event=>onChange({...settings,deepSearch:event.target.checked,
              alternatives:event.target.checked?10:settings.alternatives})}/>
          <span><b>Deep Search (Rust)</b>
            <small>Parallel exploration of routing orders, elevations and alternative
              paths. Keep only the best 10 solutions, prioritizing completed circuits.</small>
          </span>
        </label>
      </section>
      <section className="route-section">
        <strong>Search budget</strong>
        <CadSelect ariaLabel="Maximum routing search time" value={String(settings.budgetSeconds??90)}
          options={[20,45,90,180,300,600,1200,1800,3600].map(seconds=>({
            value:String(seconds),
            label:seconds<60?seconds+' seconds':seconds/60+' min',
          }))}
          onChange={value=>update('budgetSeconds',Number(value))}/>
        <small>Rust explores until this budget expires or you cancel. Deep Search
          spends more effort on each candidate and retains the ten best results.</small>
      </section>
      {!settings.deepSearch&&<section className="route-section">
        <strong>Alternatives</strong>
        <CadSelect ariaLabel="Number of routing alternatives"
          value={String(settings.alternatives)}
          options={[3,5,8,10].map(n=>({value:String(n),label:n+' solutions'}))}
          onChange={value=>update('alternatives',Number(value))}/>
      </section>}
      {missingModelCount>0&&<p className="route-cache-note" role="status">
        {missingModelCount} placed component model{missingModelCount===1?' is':'s are'} not fully available.
        Routing will use known geometry, but component clearance cannot be guaranteed
        until the models finish loading.
      </p>}
      {cacheMessage&&<p className="route-cache-note" role="status">{cacheMessage}</p>}
      <div className="route-manager-actions">
        {busy&&<RoutingSearchProgress progress={progress} compact/>}
        {busy?<button type="button" className="route-primary" onClick={onCancel}>
          <X size={15}/> Cancel routing
        </button>:<button type="button" className="route-primary" onClick={onGenerate}
          disabled={settings.scope==='selected'&&!settings.selectedNet}>
          <Route size={15}/> Generate solutions
        </button>}
      </div>
    </div>
  </aside>;
}

export function RoutingResultsPanel({candidates,selectedId,onSelect,onApply,onGenerate,busy,
  reason,stale,progress,onDiagnostics,diagnosticsBusy}:{candidates:readonly RouteCandidate[];
    selectedId:string|null;onSelect:(id:string)=>void;onApply:()=>void;
    onGenerate:()=>void;onDiagnostics:()=>void;diagnosticsBusy:boolean;
    busy:boolean;reason:string|null;stale:boolean;progress:RouteProgress|null}){
  const selected=useMemo(()=>candidates.find(x=>x.id===selectedId),
    [candidates,selectedId]);
  return <aside className="inspector-panel routing-results-panel" aria-label="Routing results">
    <div className="panel-heading"><span>ROUTING RESULTS</span>
      <button type="button" className="tiny-icon" title="Regenerate alternatives"
        aria-label="Regenerate alternatives" onClick={onGenerate} disabled={busy}>
        <RefreshCw size={15}/></button>
    </div>
    <div className="inspector-scroll routing-results-scroll">
      {busy&&<RoutingSearchProgress progress={progress}/>}
      {!busy&&!candidates.length&&<div className="route-empty">
        <GitBranch size={21}/><strong>No solutions generated</strong>
        <p>{reason??'Choose preferences in RoutingManager, then generate alternatives.'}</p>
      </div>}
      {candidates.length>0&&<>
        <p className="route-result-intro">{candidates.length} distinct alternative{candidates.length===1?'':'s'}.
          Click to preview in the viewport.</p>
        {reason&&<p className="route-cache-note">{reason}</p>}
        {stale&&<p className="route-cache-note">The circuit changed. Cached candidates are rechecked before application.</p>}
        {candidates.map((candidate,index)=><button type="button" key={candidate.id}
          className={candidate.id===selectedId?'route-result-card selected':'route-result-card'}
          aria-pressed={candidate.id===selectedId}
          onClick={()=>onSelect(candidate.id)}>
          <span className="route-result-title">
            <strong>{String(index+1).padStart(2,'0')} · {index===0?'Best preference match':'Alternative'}</strong>
            {candidate.id===selectedId&&<Check size={14}/>}
          </span>
          <span className={candidate.stats.unrouted>0?'route-result-status partial':'route-result-status complete'}>
            {candidate.stats.unrouted>0
              ?'Partial solution · '+candidate.stats.unrouted+' unresolved link'+(candidate.stats.unrouted===1?'':'s')
              :'All targeted physical links connected'}
          </span>
          <span className="route-result-measures">
            <span><b>{candidate.stats.sides}</b> sides</span>
            <span><b>{candidate.stats.levels}</b> levels</span>
            <span><b>{candidate.stats.bends}</b> bends</span>
          </span>
          <span className="route-result-secondary">
            {candidate.stats.length.toFixed(1)} mm wire · {candidate.stats.transitions} side changes
          </span>
          <span className="route-result-secondary">
            {physicalForkCount(candidate)} forks ·
            {' '}{candidate.wires.filter(w=>w.construction==='bareWire').length} bare wires ·
            {' '}{candidate.wires.filter(w=>w.solderBridgeStart).length} solder bridges ·
            {' '}{candidate.wires.filter(w=>w.construction!=='bareWire'&&!w.solderBridgeStart).length} other wires
          </span>
          <span className="route-result-secondary">
            {candidate.stats.connected} links connected · {candidate.stats.unrouted} remaining
          </span>
          {candidate.unroutedNets.length>0&&<span className="route-result-secondary">
            Remaining nets: {candidate.unroutedNets.slice(0,3).map(displayKiCadNetName).join(', ')}
            {candidate.unroutedNets.length>3?' +'+(candidate.unroutedNets.length-3)+' more':''}
          </span>}
        </button>)}
      </>}
    </div>
    {selected&&<div className="route-results-footer">
      <span>{selected.stats.unrouted>0?'Previewing partial':'Previewing complete'} alternative
        {' '}{candidates.findIndex(c=>c.id===selectedId)+1}</span>
      {selected.stats.unrouted>0&&<span className="route-results-warning">
        This is not a complete circuit route. Remaining airwires will stay visible
        and can be routed in another pass.
      </span>}
      <button type="button" className="route-diagnostics-action"
        disabled={diagnosticsBusy||stale} onClick={onDiagnostics}>
        {diagnosticsBusy?'Checking remaining links…':'Save diagnostic report…'}
      </button>
      <button type="button" className="route-primary" disabled={busy||stale}
        onClick={onApply}>{selected.stats.unrouted>0?'Apply partial routing':'Apply complete routing'}</button>
    </div>}
  </aside>;
}
