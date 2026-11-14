import {useState} from 'react';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {save} from '@tauri-apps/plugin-dialog';
import {Download, Printer} from 'lucide-react';
import {placementPdf, type PlacementSheet} from '../domain/build-guide/placement-sheet';

export function PlacementPdf({sheets}: {sheets:readonly PlacementSheet[]}) {
  const [index,setIndex]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const sheet=sheets[Math.min(index,sheets.length-1)];
  if (!sheet) return <section className="placement-pdf"><p>Add a board to generate a placement sheet.</p></section>;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  }

  return <section className="placement-pdf" aria-label="Placement PDF preview">
    <div className="placement-pdf-toolbar">
      {sheets.length>1 ? <label>Sheet <select value={Math.min(index,sheets.length-1)}
        onChange={event=>setIndex(Number(event.target.value))}>
        {sheets.map((item,i)=><option key={i} value={i}>{item.title}</option>)}
      </select></label> : <strong>{sheet.title}</strong>}
      <span>1:1 on paper</span>
      <button className="secondary-action" type="button" disabled={busy || !isTauri()} onClick={()=>void run(async()=>{
        const path=await save({defaultPath:'placement-guide.pdf',filters:[{name:'PDF',extensions:['pdf']}]});
        if(path) await invoke('save_placement_pdf',{path,pdf:placementPdf(sheets)});
      })}><Download size={14} aria-hidden="true"/> Save PDF</button>
      <button className="primary-action" type="button" disabled={busy || !isTauri()} onClick={()=>void run(async()=>{
        await invoke('print_placement_sheet',{pdf:placementPdf([sheet]),sheet});
      })}><Printer size={14} aria-hidden="true"/> Print{ sheets.length>1 ? ' sheet' : ''}</button>
    </div>
    {error && <p className="placement-pdf-error" role="alert">{error}</p>}
    <div className="placement-pdf-paper-area">
      <svg className="placement-pdf-paper" viewBox={`0 0 ${sheet.width} ${sheet.height}`}
        style={{aspectRatio:`${sheet.width} / ${sheet.height}`}} role="img"
        aria-label={`${sheet.title}, placement sheet`}>
        {sheet.marks.map((mark,i)=>{
          switch(mark.kind) {
            case 'rect': return <rect key={i} x={mark.x} y={mark.y} width={mark.width} height={mark.height} fill="none" stroke="black" strokeWidth={mark.stroke}/>;
            case 'circle': return <circle key={i} cx={mark.x} cy={mark.y} r={mark.radius} fill={mark.filled?'black':'none'} stroke="black" strokeWidth={mark.stroke}/>;
            case 'line': return <line key={i} x1={mark.x} y1={mark.y} x2={mark.x2} y2={mark.y2} stroke="black" strokeWidth={mark.stroke}/>;
            case 'text': return <text key={i} x={mark.x} y={mark.y} fontSize={mark.size} fontFamily="Arial, sans-serif">{mark.text}</text>;
          }
        })}
      </svg>
    </div>
  </section>;
}
