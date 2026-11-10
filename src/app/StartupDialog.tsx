import {useState} from 'react';
import {ArrowLeft,CircuitBoard,FolderOpen,FolderPlus,History,RotateCcw,Trash2} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';
import type {RecoveryEntry} from './recovery';

/** Stable-size startup gate. Recovery history occupies a separate view. */
export function StartupDialog({busy,error,onNew,onOpen,recoveries=[],onRestore,onDiscard}:{
  busy:boolean;error:string|null;onNew:()=>void;onOpen:()=>void;
  recoveries?:RecoveryEntry[];
  onRestore?:(snapshotId:string)=>void;
  onDiscard?:(snapshotId:string)=>void;
}){
  const [view,setView]=useState<'start'|'recovery'>('start');
  const current=useLoadingTasks(state=>visibleLoadingTasks(state.tasks)[0]);
  const groups=new Map<string,RecoveryEntry[]>();
  for(const entry of recoveries){
    const key=entry.projectId||'unknown';
    groups.set(key,[...(groups.get(key)??[]),entry]);
  }
  return <div className="startup-gate">
    <section className={'startup-dialog'+(view==='recovery'?' startup-history-view':'')}
      role="dialog" aria-modal="true" aria-labelledby="startup-title"
      aria-describedby="startup-description">
      {view==='start'?<>
        <div className="startup-emblem"><CircuitBoard size={25}/></div>
        <h1 id="startup-title">Welcome to ProtoCAD</h1>
        <p id="startup-description">Open an assembly, import KiCad, or recover previous work.</p>
        <div className="startup-choices">
          <button type="button" disabled={busy} onClick={onNew}>
            <FolderPlus size={22}/>
            <span><strong>New Project</strong>
              <small>Import KiCad and start a new perfboard assembly.</small></span>
          </button>
          <button type="button" disabled={busy} onClick={onOpen}>
            <FolderOpen size={22}/>
            <span><strong>Open Existing Project</strong>
              <small>Open a manually saved .protocad assembly.</small></span>
          </button>
          <button type="button" disabled={busy} onClick={()=>setView('recovery')}>
            <History size={22}/>
            <span><strong>Recover a Previous Save</strong>
              <small>Browse private restore points from the past seven days
                {recoveries.length?' ('+recoveries.length+')':''}.</small></span>
          </button>
        </div>
      </>:<>
        <div className="startup-history-heading">
          <button type="button" className="startup-history-back" disabled={busy}
            onClick={()=>setView('start')} aria-label="Back to start"><ArrowLeft size={19}/></button>
          <div><h1 id="startup-title">Recover a Previous Save</h1>
            <p id="startup-description">Private restore points, kept for seven days.
              Restoring uses Save As and never overwrites your saved project.</p>
          </div>
        </div>
        <div className="startup-history-list">
          {groups.size===0&&<p className="startup-history-empty">No recovery snapshots available.</p>}
          {[...groups].map(([projectId,entries])=><section className="startup-history-group"
            key={projectId}>
            <div className="startup-history-project">
              <strong>{entries[0].name||'Untitled assembly'}</strong>
              <small>ProtoCAD project ID: {projectId}</small>
            </div>
            {entries.map(entry=><div className="startup-recovery" key={entry.snapshotId}>
              <div><strong>{new Date(entry.modifiedAtMs).toLocaleString()}</strong>
                <small>{Math.max(1,Math.round(entry.bytes/1024))} KB snapshot</small></div>
              <button type="button" disabled={busy} onClick={()=>onRestore?.(entry.snapshotId)}>
                <RotateCcw size={14}/> Restore
              </button>
              <button type="button" disabled={busy}
                onClick={()=>onDiscard?.(entry.snapshotId)} title="Delete this restore point"
                aria-label={'Delete recovery dated '+new Date(entry.modifiedAtMs).toLocaleString()}>
                <Trash2 size={15}/>
              </button>
            </div>)}
          </section>)}
        </div>
      </>}
      {busy&&<p className="startup-status" role="status">{current?.label??'Opening project…'}</p>}
      {error&&<p className="startup-error" role="alert">{error}</p>}
    </section>
  </div>;
}
