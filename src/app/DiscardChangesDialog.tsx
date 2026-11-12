import {useState} from 'react';
import {AlertTriangle,X} from 'lucide-react';

export function DiscardChangesDialog({onConfirm,onCancel}:{
  onConfirm:(dontAskAgain:boolean)=>void;
  onCancel:()=>void;
}){
  const [dontAskAgain,setDontAskAgain]=useState(false);
  return <div style={{position:'fixed',inset:0,zIndex:9100,
    background:'var(--dialog-backdrop)',display:'grid',placeItems:'center'}}>
    <section role="alertdialog" aria-modal="true"
      aria-labelledby="discard-edit-title" aria-describedby="discard-edit-detail"
      style={{width:390,maxWidth:'calc(100vw - 32px)',
        background:'var(--surface)',color:'var(--text)',borderRadius:6,
        padding:20,boxShadow:'0 15px 50px rgba(0,0,0,.34)',
        border:'1px solid var(--edge)',display:'grid',gap:15}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
        <strong id="discard-edit-title" style={{display:'flex',
          alignItems:'center',gap:9,fontSize:16}}>
          <AlertTriangle size={19} color="#d97706"/> Discard editing changes?
        </strong>
        <button type="button" aria-label="Close" onClick={onCancel}
          style={{cursor:'pointer',background:'none',border:0,color:'var(--muted)'}}>
          <X size={19}/>
        </button>
      </div>
      <div id="discard-edit-detail" style={{lineHeight:1.5,fontSize:13,color:'var(--muted)'}}>
        This will restore the project to the start of the current editing session.
        You can accept the edit instead to keep these changes.
      </div>
      <label style={{display:'flex',alignItems:'center',gap:8,
        fontSize:12,cursor:'pointer',color:'var(--text)'}}>
        <input type="checkbox" checked={dontAskAgain}
          onChange={event=>setDontAskAgain(event.target.checked)}/>
        Don't ask again when discarding edits
      </label>
      <div style={{display:'flex',justifyContent:'flex-end',gap:8}}>
        <button type="button" onClick={onCancel}
          style={{border:'1px solid var(--edge)',background:'var(--surface-alt)',
            padding:'8px 14px',borderRadius:6,cursor:'pointer'}}>Keep editing</button>
        <button type="button" onClick={()=>onConfirm(dontAskAgain)}
          style={{border:'1px solid #b42318',background:'#c7352a',
            color:'#fff',padding:'8px 14px',borderRadius:6,
            cursor:'pointer',fontWeight:600}}>Discard changes</button>
      </div>
    </section>
  </div>;
}
