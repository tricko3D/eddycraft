import {useState} from 'react';
import {X} from 'lucide-react';
import type {BoardDefinition} from '../domain/document';
import {PERFBOARD_PRESETS,makeCustomBoard} from '../domain/perfboard-library';

export function BoardLibraryDialog({current,onClose,onApply}:{
  current:BoardDefinition;onClose:()=>void;onApply:(board:BoardDefinition)=>boolean;
}) {
  const [preset,setPreset]=useState(PERFBOARD_PRESETS.some(p=>p.id===current.id)?current.id:'custom');
  const [columns,setColumns]=useState(current.columns);
  const [rows,setRows]=useState(current.rows);
  const [pitch,setPitch]=useState(current.pitchMm);
  const [thickness,setThickness]=useState(current.thicknessMm);
  const [holeDiameter,setHoleDiameter]=useState(current.holeRadiusMm*2);
  const [padDiameter,setPadDiameter]=useState(current.padOuterRadiusMm*2);
  const [edgeTabs,setEdgeTabs]=useState(Boolean(current.edgeTabs));
  const [error,setError]=useState<string|null>(null);
  const base=PERFBOARD_PRESETS.find(p=>p.id===preset);
  const width=((base?.columns??columns)+1)*(base?.pitchMm??pitch);
  const height=((base?.rows??rows)+1)*(base?.pitchMm??pitch);
  function apply(){
    try {
      const chosen=preset==='custom'
        ? makeCustomBoard({columns,rows,pitchMm:pitch,thicknessMm:thickness,
            holeDiameterMm:holeDiameter,padDiameterMm:padDiameter,edgeTabs})
        : base ? {...base,edgeTabs} : makeCustomBoard({columns,rows,pitchMm:pitch,
            thicknessMm:thickness,holeDiameterMm:holeDiameter,padDiameterMm:padDiameter,edgeTabs});
      if(!onApply(chosen)){setError('Existing wires require the same board hole grid, pitch and thickness. Remove or relocate the wires before changing those dimensions.');return;}
      onClose();
    } catch(e){setError(String(e instanceof Error?e.message:e));}
  }
  return <div className="board-library-backdrop" onMouseDown={e=>{
    if(e.target===e.currentTarget)onClose();
  }}>
    <div className="board-library-dialog" role="dialog" aria-modal="true" aria-label="Perfboard library">
      <header><strong>Perfboard Library</strong><button type="button" title="Close" onClick={onClose}><X size={17}/></button></header>
      <div className="board-library-body">
        <label>Board <select value={preset} onChange={e=>{
          const id=e.target.value;setPreset(id);setError(null);
          const board=PERFBOARD_PRESETS.find(b=>b.id===id);
          if(board){setColumns(board.columns);setRows(board.rows);setPitch(board.pitchMm);
            setThickness(board.thicknessMm);setHoleDiameter(board.holeRadiusMm*2);
            setPadDiameter(board.padOuterRadiusMm*2);}
        }}>
          {PERFBOARD_PRESETS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
          <option value="custom">Custom size</option>
        </select></label>
        <div className="board-library-fields">
          <label>Columns <input type="number" min="2" max="100" step="1" disabled={preset!=='custom'} value={columns} onChange={e=>setColumns(Number(e.target.value))}/></label>
          <label>Rows <input type="number" min="2" max="100" step="1" disabled={preset!=='custom'} value={rows} onChange={e=>setRows(Number(e.target.value))}/></label>
          <label>Hole pitch (mm) <input type="number" min="1" max="10" step=".01" disabled={preset!=='custom'} value={pitch} onChange={e=>setPitch(Number(e.target.value))}/></label>
          <label>Thickness (mm) <input type="number" min=".5" max="5" step=".1" disabled={preset!=='custom'} value={thickness} onChange={e=>setThickness(Number(e.target.value))}/></label>
          <label>Drill Ø (mm) <input type="number" min=".1" step=".05" disabled={preset!=='custom'} value={holeDiameter} onChange={e=>setHoleDiameter(Number(e.target.value))}/></label>
          <label>Pad Ø (mm) <input type="number" min=".1" step=".05" disabled={preset!=='custom'} value={padDiameter} onChange={e=>setPadDiameter(Number(e.target.value))}/></label>
        </div>
        <label className="board-library-check"><input type="checkbox" checked={edgeTabs} onChange={e=>setEdgeTabs(e.target.checked)}/> Edge tabs</label>
        <p className="board-library-note">Hole-grid dimensions: {width.toFixed(2)} × {height.toFixed(2)} mm. Nominal commercial board dimensions and margins vary by supplier. Edge tabs extend beyond the hole grid.</p>
        {error && <p role="alert" className="board-library-error">{error}</p>}
      </div>
      <footer><button type="button" onClick={onClose}>Cancel</button><button type="button" className="board-library-primary" onClick={apply}>Use board</button></footer>
    </div>
  </div>;
}
