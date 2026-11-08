import {useState,useEffect} from 'react';
import {LoaderCircle} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';

/** Single viewport-local loading HUD. High-priority foreground tasks blur the
 * canvas; background model conversion remains visible without blocking CAD
 * interaction for minutes while models are prepared.
 */
export function LoadingStatus() {
  const tasks=useLoadingTasks(state=>state.tasks);
  const list=visibleLoadingTasks(tasks);
  const foreground=list.find(task=>task.blocking);
  const [visible,setVisible]=useState(false);
  const signature=list.map(task=>task.id).join(',');
  useEffect(()=>{
    if(!signature){setVisible(false);return;}
    // Don't flash on single-frame viewport orientation updates, but show
    // Place All immediately so its initial yielded frame paints the overlay.
    if(foreground?.priority && foreground.priority>=20){
      setVisible(true);
      return;
    }
    const timer=window.setTimeout(()=>setVisible(true),120);
    return ()=>window.clearTimeout(timer);
  },[signature,foreground?.priority]);
  if(!list.length||!visible)return null;
  const active=foreground??list[0];
  const total=active.total;
  const done=active.current??0;
  const percent=total&&total>0?Math.min(100,Math.round(done/total*100)):null;
  return <div className={foreground?'viewport-loading-overlay':'viewport-loading-corner'}
    role="status" aria-live="polite" aria-busy={Boolean(foreground)}>
    <div className="viewport-loading-panel">
      <LoaderCircle size={22} className="cad-loading-spinner" aria-hidden="true"/>
      <div className="cad-loading-body">
        <strong>{active.label}</strong>
        {percent!==null&&<>
          <span>{done} of {total} components prepared</span>
          <div className="cad-loading-track"
            role="progressbar" aria-label={active.label}
            aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
            <div style={{width:percent+'%'}}/>
          </div>
        </>}
        {percent===null&&<span>Working…</span>}
      </div>
      {list.length>1&&<span className="cad-loading-more">
        +{list.length-1}
      </span>}
    </div>
  </div>;
}
