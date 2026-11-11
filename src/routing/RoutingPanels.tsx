import {useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,Check,GitBranch,RefreshCw,Route,RotateCcw,X} from 'lucide-react';
import {CadSelect} from '../app/CadSelect';
import {displayKiCadNetName} from '../domain/kicad-nets';
import {DEFAULT_ROUTE_SETTINGS,type RouteSettings,
  type RouteCandidate,type RouteProgress} from './routing-model';

const FIELD_RANGE=(n:number)=>Number.isFinite(n)?n:0;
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
          progress.completedAttempts.toLocaleString()+' global searches'}</span>
        <span>{progress.candidatesFound} alternative{progress.candidatesFound===1?'':'s'}</span>
      </div>
      {progress.totalLinks>0&&<small>
        Connected {Math.min(progress.currentLink,progress.totalLinks)} / {progress.totalLinks}
        {progress.netId?' · '+displayKiCadNetName(progress.netId):''}
      </small>}
      {progress.stageLevels&&<small>Searching up to {progress.stageLevels} height level{progress.stageLevels===1?'':'s'}</small>}
      {!compact&&<small>{(progress.routeProbes??0).toLocaleString()} route searches ·
        {' '}{progress.expandedNodes.toLocaleString()} expanded A* nodes ·
        {' '}{(progress.elapsedMs/1000).toFixed(1)} / {(progress.budgetMs/1000).toFixed(0)} s search budget
      </small>}
    </>}
  </div>;
}
export function RoutingManagerPanel({settings,onChange,onGenerate,busy,onCancel,onBenchmarkInput,nets,
  cacheMessage,missingModelCount,progress,onExportSession,exportBusy,testNotes,onTestNotes}:{settings:RouteSettings;onChange:(next:RouteSettings)=>void;
    onGenerate:()=>void;busy:boolean;onCancel:()=>void;onBenchmarkInput:()=>void;
    nets:readonly string[];cacheMessage:string|null;missingModelCount:number;
    progress:RouteProgress|null;onExportSession:()=>void;exportBusy:boolean;
    testNotes:string;onTestNotes:(notes:string)=>void}){
  const [constraints,setConstraints]=useState(false);
  const update=<K extends keyof RouteSettings>(key:K,value:RouteSettings[K])=>
    onChange({...settings,[key]:value});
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
        <strong>Single routing strategy</strong>
        <label><input type="checkbox" checked={settings.allowBareWire??true}
          onChange={e=>update('allowBareWire',e.target.checked)}/> Allow bare wire</label>
        {(settings.allowBareWire??true)&&<div className="route-bare-net-options"
          role="group" aria-label="Nets eligible for bare wire">
          <small>Allow bare wire on:</small>
          <label><input type="checkbox" checked={settings.bareWirePowerGround??true}
            onChange={e=>update('bareWirePowerGround',e.target.checked)}/> Power and ground nets</label>
          <label><input type="checkbox" checked={settings.bareWireOtherNets??false}
            onChange={e=>update('bareWireOtherNets',e.target.checked)}/> Other nets</label>
        </div>}
        <small>Short, low, non-crossing links only. Switch off to use insulated wires; solder bridges and stripped joint ends remain available.</small>
        <small>Find connected, buildable wiring while preferring lower, simpler routes.</small>
        {([
          ['congestionAvoidance','Congestion avoidance','Pressure to separate competing wire corridors',0,100],
          ['detourTolerance','Detour tolerance','Willingness to travel farther along the board',0,100],
          ['flatSearchEffort','Flat-search effort','Percent of search time reserved for level zero',10,90],
        ] as const).map(([key,label,note,min,max])=><label key={key} className="route-slider">
          <span>{label}<b>{settings[key]}%</b></span>
          <input type="range" min={min} max={max} step="5" value={settings[key]}
            onChange={event=>update(key,Number(event.target.value))}/>
          <small>{note}</small>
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
        <strong>Search budget</strong>
        <CadSelect ariaLabel="Maximum routing search time" value={String(settings.budgetSeconds??90)}
          options={[20,45,90,180,300,600,1200,1800,3600].map(seconds=>({
            value:String(seconds),
            label:seconds<60?seconds+' seconds':seconds/60+' min',
          }))}
          onChange={value=>update('budgetSeconds',Number(value))}/>
        <small>Search runs in Rust and keeps the ten best legal solutions.
          A complete solution always ranks ahead of a partial one.</small>
      </section>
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
        <button type="button" className="route-diagnostics-action"
          onClick={onBenchmarkInput}
          disabled={busy||(settings.scope==='selected'&&!settings.selectedNet)}>
          Copy benchmark input
        </button>
        <label>Testing notes
          <textarea rows={4} value={testNotes} onChange={event=>onTestNotes(event.target.value)}
            placeholder="What happened, which alternative, and what you expected"/>
        </label>
        <button type="button" className="route-diagnostics-action" disabled={exportBusy} onClick={onExportSession}>
          {exportBusy?'Exporting…':'Export test session'}
        </button>
        <small>Includes every run in this app session, your board, loaded obstacles and validation results. Works with no solutions or after Cancel. Export before closing the app.</small>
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
            {candidate.wires.filter(w=>Boolean(w.solderBridgeStart)).length} bridges · {candidate.wires.filter(w=>!w.solderBridgeStart&&w.construction==='bareWire').length} bare wires · {candidate.wires.filter(w=>!w.solderBridgeStart&&w.construction!=='bareWire').length} insulated wires
          </span>
          <span className="route-result-secondary">
            {candidate.stats.connected} links connected · {candidate.stats.unrouted} remaining
          </span>
          {(candidate.rejectedWireCount??0)>0&&<span className="route-result-secondary">
            {candidate.rejectedWireCount} physically invalid generated wire{candidate.rejectedWireCount===1?'':'s'} excluded
          </span>}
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
        {diagnosticsBusy?'Checking remaining links…':'Copy diagnostic report'}
      </button>
      <button type="button" className="route-primary" disabled={busy||stale}
        onClick={onApply}>{selected.stats.unrouted>0?'Apply partial routing':'Apply complete routing'}</button>
    </div>}
  </aside>;
}

