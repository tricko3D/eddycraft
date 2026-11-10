import {useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,Check,GitBranch,RefreshCw,Route,RotateCcw,SlidersHorizontal,X} from 'lucide-react';
import {CadSelect} from '../app/CadSelect';
import {displayKiCadNetName} from '../domain/kicad-nets';
import {DEFAULT_ROUTE_SETTINGS,ROUTE_PRESETS,type RouteSettings,type RouteMetric,
  type RoutePreset,type RouteCandidate} from './autorouter';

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
const FIELD_RANGE=(n:number)=>Number.isFinite(n)?n:0;
export function RoutingManagerPanel({settings,onChange,onGenerate,busy,onCancel,nets,
  cacheMessage,missingModelCount}:{settings:RouteSettings;onChange:(next:RouteSettings)=>void;
    onGenerate:()=>void;busy:boolean;onCancel:()=>void;
    nets:readonly string[];cacheMessage:string|null;missingModelCount:number}){
  const [advanced,setAdvanced]=useState(false);
  const [constraints,setConstraints]=useState(false);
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
        <strong>Alternatives</strong>
        <CadSelect ariaLabel="Number of routing alternatives"
          value={String(settings.alternatives)}
          options={[3,5,8,10].map(n=>({value:String(n),label:n+' solutions'}))}
          onChange={value=>update('alternatives',Number(value))}/>
      </section>
      {missingModelCount>0&&<p className="route-cache-note" role="status">
        {missingModelCount} placed component model{missingModelCount===1?' is':'s are'} not fully available.
        Routing will use known geometry, but component clearance cannot be guaranteed
        until the models finish loading.
      </p>}
      {cacheMessage&&<p className="route-cache-note" role="status">{cacheMessage}</p>}
      <div className="route-manager-actions">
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
  reason,stale}:{candidates:readonly RouteCandidate[];selectedId:string|null;
    onSelect:(id:string)=>void;onApply:()=>void;onGenerate:()=>void;
    busy:boolean;reason:string|null;stale:boolean}){
  const selected=useMemo(()=>candidates.find(x=>x.id===selectedId),
    [candidates,selectedId]);
  return <aside className="inspector-panel routing-results-panel" aria-label="Routing results">
    <div className="panel-heading"><span>ROUTING RESULTS</span>
      <button type="button" className="tiny-icon" title="Regenerate alternatives"
        aria-label="Regenerate alternatives" onClick={onGenerate} disabled={busy}>
        <RefreshCw size={15}/></button>
    </div>
    <div className="inspector-scroll routing-results-scroll">
      {busy&&<p className="route-cache-note" role="status">Searching for physical routes…</p>}
      {!busy&&!candidates.length&&<div className="route-empty">
        <GitBranch size={21}/><strong>No solutions generated</strong>
        <p>{reason??'Choose preferences in RoutingManager, then generate alternatives.'}</p>
      </div>}
      {candidates.length>0&&<>
        <p className="route-result-intro">{candidates.length} distinct alternative{candidates.length===1?'':'s'}.
          Click to preview in the viewport.</p>
        {stale&&<p className="route-cache-note">The circuit changed. Cached candidates are rechecked before application.</p>}
        {candidates.map((candidate,index)=><button type="button" key={candidate.id}
          className={candidate.id===selectedId?'route-result-card selected':'route-result-card'}
          aria-pressed={candidate.id===selectedId}
          onClick={()=>onSelect(candidate.id)}>
          <span className="route-result-title">
            <strong>{String(index+1).padStart(2,'0')} · {index===0?'Best preference match':'Alternative'}</strong>
            {candidate.id===selectedId&&<Check size={14}/>}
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
            {candidate.stats.connected} links routed · {candidate.stats.unrouted} not routed
          </span>
        </button>)}
      </>}
    </div>
    {selected&&<div className="route-results-footer">
      <span>Previewing alternative {candidates.findIndex(c=>c.id===selectedId)+1}</span>
      <button type="button" className="route-primary" disabled={busy||stale}
        onClick={onApply}>Apply selected solution</button>
    </div>}
  </aside>;
}
