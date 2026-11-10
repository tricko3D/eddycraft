import {CircuitBoard,FolderOpen,FolderPlus,RotateCcw,Trash2} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';
import type {RecoveryEntry} from './recovery';

/** A mandatory startup gate. Valid new, saved or recovered project required. */
export function StartupDialog({busy,error,onNew,onOpen,recoveries=[],onRestore,onDiscard}:{
  busy:boolean;error:string|null;onNew:()=>void;onOpen:()=>void;
  recoveries?:RecoveryEntry[];
  onRestore?:(projectId:string)=>void;
  onDiscard?:(projectId:string)=>void;
}){
  const current=useLoadingTasks(state=>visibleLoadingTasks(state.tasks)[0]);
  return <div className="startup-gate">
    <section className="startup-dialog" role="dialog" aria-modal="true"
      aria-labelledby="startup-title" aria-describedby="startup-description">
      <div className="startup-emblem"><CircuitBoard size={25}/></div>
      <h1 id="startup-title">Welcome to ProtoCAD</h1>
      <p id="startup-description">Open a saved assembly or start with a KiCad project.</p>
      <div className="startup-choices">
        <button type="button" disabled={busy} onClick={onNew}>
          <FolderPlus size={22}/>
          <span><strong>New Project</strong>
            <small>Choose a KiCad project and create a 10 × 15 cm perfboard assembly.</small>
          </span>
        </button>
        <button type="button" disabled={busy} onClick={onOpen}>
          <FolderOpen size={22}/>
          <span><strong>Open Existing Project</strong>
            <small>Continue working on a saved .protocad assembly.</small>
          </span>
        </button>
      </div>
      {recoveries.length>0&&<div className="startup-recoveries">
        <h2>Recover an interrupted session</h2>
        <p>Private recovery copies are separate from manually saved assemblies.</p>
        <div className="startup-recovery-items">
          {recoveries.map(entry=><div className="startup-recovery" key={entry.projectId}>
            <div><strong>{entry.name}</strong>
              <small>{new Date(entry.modifiedAtMs).toLocaleString()}</small></div>
            <button type="button" disabled={busy}
              onClick={()=>onRestore?.(entry.projectId)} title="Restore private snapshot">
              <RotateCcw size={14}/> Restore
            </button>
            <button type="button" disabled={busy}
              onClick={()=>onDiscard?.(entry.projectId)} title="Discard private snapshot"
              aria-label={'Discard recovery for '+entry.name}><Trash2 size={15}/></button>
          </div>)}
        </div>
      </div>}
      {busy&&<p className="startup-status" role="status">{current?.label??'Choosing project…'}</p>}
      {error&&<p className="startup-error" role="alert">{error}</p>}
    </section>
  </div>;
}
