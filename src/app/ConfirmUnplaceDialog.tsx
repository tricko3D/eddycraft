import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

export function ConfirmUnplaceDialog({ reference, count=1, onConfirm, onCancel }: {
  reference: string;
  count?:number;
  onConfirm: (skipForSession:boolean) => void;
  onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [skipForSession,setSkipForSession]=useState(false);
  useEffect(() => {
    const previous=document.activeElement instanceof HTMLElement
      ? document.activeElement : null;
    cancel.current?.focus();
    const key=(event:KeyboardEvent)=>{
      if (event.key==='Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown',key,true);
    return ()=>{
      window.removeEventListener('keydown',key,true);
      previous?.focus();
    };
  },[onCancel]);
  return <div className="unplace-confirm-overlay">
    <section className="unplace-confirm-dialog" role="alertdialog" aria-modal="true"
      aria-labelledby="unplace-confirm-title"
      aria-describedby="unplace-confirm-description">
      <header>
        <div className="unplace-confirm-heading">
          <AlertTriangle size={19} aria-hidden="true"/>
          <strong id="unplace-confirm-title">{count>1?'Remove selected components from board?':'Remove component from board?'}</strong>
        </div>
        <button type="button" className="unplace-confirm-close"
          aria-label="Cancel" onClick={onCancel}><X size={16}/></button>
      </header>
      <p id="unplace-confirm-description">
        <strong>{reference}</strong> will be removed from the physical assembly.
        {count===1?'It will stay':'They will stay'} in the component browser and
        KiCad schematic. You can undo this change.
      </p>
      <footer>
        <label className="unplace-session-choice">
          <input type="checkbox" checked={skipForSession}
            onChange={event=>setSkipForSession(event.target.checked)}/>
          Don't ask this again
        </label>
        <button ref={cancel} type="button" onClick={onCancel}>Cancel</button>
        <button type="button" className="unplace-confirm-danger" onClick={()=>onConfirm(skipForSession)}>
          <Trash2 size={15}/> {count>1?'Unplace selected':'Unplace component'}
        </button>
      </footer>
    </section>
  </div>;
}
