import {useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,Check,GitBranch,RefreshCw,Route,RotateCcw,Trash2,X} from 'lucide-react';
import {CadSelect} from '../app/CadSelect';
import {InfoHint} from '../app/CustomTooltip';
import {AlertTriangle,PanelRightClose} from 'lucide-react';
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
        <span>{(progress.elapsedMs/1000).toFixed(0)} / {(progress.budgetMs/1000).toFixed(0)} seconds</span>
        <span>{progress.candidatesFound} alternative{progress.candidatesFound===1?'':'s'} found</span>
      </div>
      {progress.totalLinks>0&&<small>
        Connected {Math.min(progress.currentLink,progress.totalLinks)} / {progress.totalLinks}
      </small>}
    </>}
  </div>;
}
export function RoutingManagerPanel({settings,onChange,onGenerate,busy,onCancel,nets,
  missingModelCount,progress}:{settings:RouteSettings;onChange:(next:RouteSettings)=>void;
    onGenerate:()=>void;busy:boolean;onCancel:()=>void;
    nets:readonly string[];missingModelCount:number;progress:RouteProgress|null}){
  const [constraints,setConstraints]=useState(false);
  const [preferences,setPreferences]=useState(false);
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
        <button type="button" className="route-disclosure" aria-expanded={preferences}
          onClick={()=>setPreferences(value=>!value)}>
          {preferences?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          Routing preferences
        </button>
        {preferences&&<div className="route-preferences">
          <label><input type="checkbox" checked={settings.allowBareWire??false}
            onChange={e=>update('allowBareWire',e.target.checked)}/> Allow bare wire
            <InfoHint text="Bare-wire routing is experimental. It works best for suitable shared power or ground connections; manual routing may produce better results."/></label>
          <div className={'route-bare-net-options'+
              (!(settings.allowBareWire??false)?' disabled':'')}
            role="group" aria-label="Nets eligible for bare wire"
            aria-disabled={!(settings.allowBareWire??false)}>
            <small>Allow bare wire on:</small>
            <label><input type="checkbox" checked={settings.bareWirePowerGround??true}
              disabled={!(settings.allowBareWire??false)}
              onChange={e=>update('bareWirePowerGround',e.target.checked)}/> Power and ground nets</label>
            <label><input type="checkbox" checked={settings.bareWireOtherNets??false}
              disabled={!(settings.allowBareWire??false)}
              onChange={e=>update('bareWireOtherNets',e.target.checked)}/> Other nets</label>
          </div>

          {([
            ['congestionAvoidance','Congestion avoidance','Pressure to separate competing wire corridors',0,100],
            ['detourTolerance','Detour tolerance','Willingness to travel farther along the board',0,100],
            ['flatSearchEffort','Flat-search effort','Percent of search time reserved for level zero',10,90],
          ] as const).map(([key,label,note,min,max])=><label key={key} className="route-slider">
            <span>{label} <InfoHint text={note}/><b>{settings[key]}%</b></span>
            <input type="range" min={min} max={max} step="5" value={settings[key]}
              onChange={event=>update(key,Number(event.target.value))}/>

          </label>)}
        </div>}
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
        <CadSelect ariaLabel="Maximum routing search time" value={String(settings.budgetSeconds??60)}
          options={[20,45,60,90,180,300,600,1200,1800,3600].map(seconds=>({
            value:String(seconds),
            label:seconds<60?seconds+' seconds':seconds/60+' min',
          }))}
          onChange={value=>update('budgetSeconds',Number(value))}/>

      </section>
      {missingModelCount>0&&<p className="route-model-warning" role="alert"><AlertTriangle size={15}/><span>
        {missingModelCount} placed component model{missingModelCount===1?' is':'s are'} not fully available.
        Routing will use known geometry, but component clearance cannot be guaranteed
        until the models finish loading.
      </span></p>}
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

export function RoutingResultsPanel({candidates,selectedId,appliedId,onSelect,onDelete,
  onApply,onGenerate,onAddBudget,onCollapse,canAddBudget,budgetSeconds,busy,reason,progress}:{candidates:readonly RouteCandidate[];
    selectedId:string|null;appliedId:string|null;onSelect:(id:string)=>void;
    onDelete:(id:string)=>void;onApply:()=>void;onGenerate:()=>void;
    onAddBudget:()=>void;onCollapse:()=>void;canAddBudget:boolean;budgetSeconds:number;
    busy:boolean;reason:string|null;progress:RouteProgress|null}){
  const selected=useMemo(()=>candidates.find(x=>x.id===selectedId),[candidates,selectedId]);
  return <aside className="inspector-panel routing-results-panel" aria-label="Routing results">
    <div className="panel-heading route-results-heading"><span>ROUTING RESULTS</span>
      <div className="route-results-heading-actions">
        <button type="button" className="route-add-budget"
          title={`Continue exploring new routes for another ${budgetSeconds} seconds, retaining results`}
          onClick={onAddBudget} disabled={busy||!canAddBudget}>Add more budget</button>
        <button type="button" className="tiny-icon" title="Regenerate alternatives"
          aria-label="Regenerate alternatives" onClick={onGenerate} disabled={busy}>
          <RefreshCw size={15}/></button>
        <button type="button" className="tiny-icon" title="Collapse routing results"
          aria-label="Collapse routing results" onClick={onCollapse}>
          <PanelRightClose size={16}/>
        </button>
      </div>
    </div>
    <div className="inspector-scroll routing-results-scroll">
      {busy&&<RoutingSearchProgress progress={progress}/>}
      {!busy&&!candidates.length&&<div className="route-empty">
        <GitBranch size={21}/><strong>No solutions generated</strong>
        <p>{reason??'Choose preferences in Routing Manager, then generate alternatives.'}</p>
      </div>}
      {candidates.length>0&&<>
        <p className="route-result-intro">{candidates.length} distinct alternative{candidates.length===1?'':'s'}.
          Click to preview or replace the applied solution.</p>
        {reason&&<p className="route-cache-note">{reason}</p>}
        {candidates.map((candidate,index)=><div key={candidate.id}
          className={candidate.id===selectedId?'route-result-card selected':'route-result-card'}
          role="button" tabIndex={0} aria-pressed={candidate.id===selectedId}
          onClick={()=>onSelect(candidate.id)}
          onKeyDown={event=>{if(event.target!==event.currentTarget)return;
            if(event.key==='Enter'||event.key===' '){
              event.preventDefault();onSelect(candidate.id);
            }
          }}>
          <span className="route-result-title">
            <strong>{String(index+1).padStart(2,'0')} · {candidate.id===appliedId?'Applied solution':
              index===0?'Best preference match':'Alternative'}</strong>
            <span className="route-result-title-actions">
              {candidate.id===appliedId?<Check size={14}/>:candidate.id===selectedId?<Check size={14}/>:null}
              <button type="button" className="route-result-delete" title="Delete solution"
                aria-label={'Delete routing alternative '+(index+1)}
                onClick={event=>{event.stopPropagation();onDelete(candidate.id);}}>
                <Trash2 size={14}/>
              </button>
            </span>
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
          {candidate.unroutedNets.length>0&&<span className="route-result-secondary">
            Remaining nets: {candidate.unroutedNets.slice(0,3).map(displayKiCadNetName).join(', ')}
            {candidate.unroutedNets.length>3?' +'+(candidate.unroutedNets.length-3)+' more':''}
          </span>}
        </div>)}
      </>}
    </div>
    {selected&&<div className="route-results-footer">
      <span>{selected.id===appliedId?'Applied':
        selected.stats.unrouted>0?'Previewing partial':'Previewing complete'} alternative
        {' '}{candidates.findIndex(c=>c.id===selectedId)+1}</span>
      {selected.stats.unrouted>0&&<span className="route-results-warning">
        This is not a complete circuit route. Remaining airwires will stay visible
        and can be routed in another pass.
      </span>}
      {selected.id!==appliedId&&<button type="button" className="route-primary"
        disabled={busy} onClick={onApply}>{appliedId?'Replace with selected solution':
          selected.stats.unrouted>0?'Apply partial routing':'Apply complete routing'}</button>}
    </div>}
  </aside>;
}
