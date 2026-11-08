import {useState,useEffect} from 'react';
import {LoaderCircle} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';

/** Non-blocking operation status: long model conversion remains visible without
 * covering the viewport or hiding other concurrent activity. */
export function LoadingStatus() {
  const tasks=useLoadingTasks(state=>state.tasks);
  const list=visibleLoadingTasks(tasks);
  const [visible,setVisible]=useState(false);
  const signature=list.map(task=>task.id).join(',');
  useEffect(()=>{
    if(!signature){setVisible(false);return;}
    // Skip a spinner flash for a one-frame viewport reset.
    const timer=window.setTimeout(()=>setVisible(true),150);
    return ()=>window.clearTimeout(timer);
  },[signature]);
  if(!list.length||!visible)return null;
  const active=list[0];
  const total=active.total;
  const done=active.current??0;
  const percent=total&&total>0?Math.min(100,Math.round(done/total*100)):null;
  return <div className="cad-loading-status" role="status" aria-live="polite">
    <LoaderCircle size={15} className="cad-loading-spinner" aria-hidden="true"/>
    <div className="cad-loading-body">
      <span>{active.label}{percent!==null?` · ${done}/${total}`:''}</span>
      {percent!==null&&<div className="cad-loading-track"
        role="progressbar" aria-label={active.label}
        aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div style={{width:percent+'%'}}/>
      </div>}
    </div>
    {list.length>1&&<span className="cad-loading-more">+{list.length-1}</span>}
  </div>;
}
