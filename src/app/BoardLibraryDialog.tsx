import {useEffect,useMemo,useState} from 'react';
import {Canvas,useThree} from '@react-three/fiber';
import {OrbitControls} from '@react-three/drei';
import {X} from 'lucide-react';
import {Board} from '../viewport/Board';
import type {BoardDefinition,BoardEdge} from '../domain/document';
import {PERFBOARD_PRESETS,makeCustomBoard} from '../domain/perfboard-library';
import {boardPhysicalSize,defaultFingerEdges} from '../domain/board-assembly';

/** Refit without remounting WebGL on each option/size change. */
function PreviewCamera({distance}:{distance:number}) {
  const camera=useThree(s=>s.camera);
  const controls=useThree(s=>s.controls);
  const invalidate=useThree(s=>s.invalidate);
  useEffect(()=>{
    camera.position.set(distance*.6,distance,distance*.8);
    camera.lookAt(0,0,0);
    const orbit=controls as {target:{set:(x:number,y:number,z:number)=>void};update:()=>void}|null;
    if(orbit){orbit.target.set(0,0,0);orbit.update();}
    invalidate();
  },[camera,controls,distance,invalidate]);
  return null;
}

export function BoardLibraryDialog({current,onClose,onApply,mode='add'}:{
  current:BoardDefinition;onClose:()=>void;onApply:(board:BoardDefinition)=>boolean;
  mode?:'add'|'change';
}) {
  const [preset,setPreset]=useState(PERFBOARD_PRESETS.some(p=>p.id===current.id)?current.id:'custom');
  const [columns,setColumns]=useState(current.columns);
  const [rows,setRows]=useState(current.rows);
  const [pitch,setPitch]=useState(current.pitchMm);
  const [thickness,setThickness]=useState(current.thicknessMm);
  const [holeDiameter,setHoleDiameter]=useState(current.holeRadiusMm*2);
  const [padDiameter,setPadDiameter]=useState(current.padOuterRadiusMm*2);
  const [edgeTabs,setEdgeTabs]=useState(Boolean(current.edgeTabs));
  const [selectedEdges,setSelectedEdges]=useState<BoardEdge[]>(
    current.fingerEdges??defaultFingerEdges(current));
  const [error,setError]=useState<string|null>(null);
  const preview=useMemo(()=>{
    const choice=PERFBOARD_PRESETS.find(b=>b.id===preset);
    if(choice)return {...choice,edgeTabs,fingerEdges:selectedEdges};
    try{return makeCustomBoard({columns,rows,pitchMm:pitch,thicknessMm:thickness,
      holeDiameterMm:holeDiameter,padDiameterMm:padDiameter,edgeTabs,
      fingerEdges:selectedEdges});}
    catch{return null;}
  },[preset,columns,rows,pitch,thickness,holeDiameter,padDiameter,edgeTabs,selectedEdges]);
  const size=preview?boardPhysicalSize(preview):null;
  const distance=Math.max(...(size??[60,60]))*.95+10;
  function apply(){
    if(!preview){setError('Enter valid board dimensions before continuing.');return;}
    if(!onApply(preview)){setError('Unable to change this board. Finish any active edit and separate joined boards first.');return;}
    onClose();
  }
  return <div className="board-library-backdrop" onMouseDown={event=>{
    if(event.target===event.currentTarget)onClose();
  }}>
    <section className="board-picker" role="dialog" aria-modal="true" aria-label="Choose perfboard">
      <header className="phase4-modal-header">
        <div><strong>{mode==='add'?'Add Perfboard':'Change Board Type'}</strong>
          <small>Pad-per-hole prototyping boards</small></div>
        <button onClick={onClose} type="button" title="Close"><X size={17}/></button>
      </header>
      <div className="board-picker-main">
        <nav className="board-picker-list" aria-label="Perfboard types">
          {PERFBOARD_PRESETS.map(item=><button key={item.id} type="button"
            className={preset===item.id?'active':''}
            onClick={()=>{if(preset!==item.id)setSelectedEdges(defaultFingerEdges(item));
              setPreset(item.id);setError(null);}}>
            {item.label}</button>)}
          <button type="button" className={preset==='custom'?'active':''}
            onClick={()=>{setPreset('custom');setError(null);}}>Custom dimensions</button>
        </nav>
        <div className="board-picker-detail">
          <div className="board-picker-preview" aria-label="Three-dimensional board preview">
            {preview?<Canvas
              camera={{position:[distance*.6,distance,distance*.8],fov:45,near:.1,far:4000}}
              gl={{antialias:true}}>
              <color attach="background" args={['#f1f4f8']}/>
              <ambientLight intensity={2}/>
              <directionalLight position={[50,90,70]} intensity={2}/>
              <Board definition={preview} interactive={false}/>
              <PreviewCamera distance={distance}/>
              <OrbitControls enableDamping makeDefault enablePan={false}
                minDistance={Math.max(12,distance*.15)} maxDistance={distance*4}/>
            </Canvas>:<span>Invalid dimensions</span>}
          </div>
          <div className="board-picker-info">
            {size&&<span>{size[0].toFixed(2)} × {size[1].toFixed(2)} mm, {preview?.columns} × {preview?.rows} holes</span>}
            <label><input type="checkbox" checked={edgeTabs} onChange={e=>setEdgeTabs(e.target.checked)}/>
              Solid edge solder fingers and M3 mounting holes</label>
          </div>
          <div className="finger-edge-picker">
            <span>Finger contacts on edges</span>
            <div className="finger-edge-diagram" role="group" aria-label="Choose board finger-contact edges">
              <span className="finger-edge-board" aria-hidden="true"/>
              {(['north','east','south','west'] as BoardEdge[]).map(edge=>
                <button key={edge} type="button"
                  disabled={!edgeTabs}
                  className={`finger-edge-toggle finger-edge-${edge} ${selectedEdges.includes(edge)?'active':''}`}
                  aria-label={`${edge} edge contacts`} aria-pressed={selectedEdges.includes(edge)}
                  title={`${edge} edge, ${selectedEdges.includes(edge)?'enabled':'disabled'}`}
                  onClick={()=>setSelectedEdges(current=>current.includes(edge)
                    ?current.filter(item=>item!==edge):[...current,edge])}>
                  <span/><span/><span/>
                </button>)}
            </div>
            <small>No contacts at the corners. Select any combination of edges.</small>
          </div>
          {preset==='custom'&&<div className="board-library-fields">
            <label>Columns <input type="number" min="2" max="100" step="1" value={columns} onChange={e=>setColumns(Number(e.target.value))}/></label>
            <label>Rows <input type="number" min="2" max="100" step="1" value={rows} onChange={e=>setRows(Number(e.target.value))}/></label>
            <label>Hole pitch (mm) <input type="number" min="1" max="10" step=".01" value={pitch} onChange={e=>setPitch(Number(e.target.value))}/></label>
            <label>Thickness (mm) <input type="number" min=".5" max="5" step=".1" value={thickness} onChange={e=>setThickness(Number(e.target.value))}/></label>
            <label>Drill Ø (mm) <input type="number" min=".1" step=".05" value={holeDiameter} onChange={e=>setHoleDiameter(Number(e.target.value))}/></label>
            <label>Pad Ø (mm) <input type="number" min=".1" step=".05" value={padDiameter} onChange={e=>setPadDiameter(Number(e.target.value))}/></label>
          </div>}
          <p className="board-library-note">The 7 × 9 cm profile uses a documented 806-hole layout. Other board outlines are nominal, so verify dimensions against your supplier.</p>
          {mode==='change'&&<p className="board-library-note">
            Existing components stay in place. Wires that cannot connect to valid holes on the new board are removed. The change can be undone.
          </p>}
          {error&&<p role="alert" className="board-library-error">{error}</p>}
        </div>
      </div>
      <footer className="phase4-modal-footer">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="board-library-primary" onClick={apply} disabled={!preview}>
          {mode==='add'?'Add Board':'Change Type'}
        </button>
      </footer>
    </section>
  </div>;
}
