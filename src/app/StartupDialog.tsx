import {useState} from 'react';
import {ArrowLeft,FolderOpen,FolderPlus,History,RotateCcw,Trash2} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';
import type {RecoveryEntry} from './recovery';
import type {RecentProject} from './recent-projects';

/** Stable-size startup gate. Recovery history occupies a separate view. */
export function StartupDialog({busy,error,onNew,onOpen,recoveries=[],onRestore,onDiscard,recentProjects=[],onOpenRecent,onSeeMore}:{
  busy:boolean;error:string|null;onNew:()=>void;onOpen:()=>void;
  recoveries?:RecoveryEntry[];
  onRestore?:(snapshotId:string)=>void;
  onDiscard?:(snapshotId:string)=>void;
  recentProjects?:readonly RecentProject[];onOpenRecent?:(path:string)=>void;onSeeMore?:()=>void;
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
        <div className="startup-emblem"><img src="/eddycraft-icon.svg" alt="" /></div>
        <h1 id="startup-title">EddyCraft</h1>
        <p id="startup-description">3D circuit design, routing and assembly</p>
        <div className="startup-main-actions">
          <button type="button" disabled={busy} onClick={onNew}><FolderPlus size={21}/> New Project</button>
          <button type="button" disabled={busy} onClick={onOpen}><FolderOpen size={21}/> Open Project</button>
        </div>
        <div className="startup-recent-heading">
          <strong>Recent projects</strong>
          <button type="button" onClick={onSeeMore}>See more</button>
        </div>
        <div className="startup-recent-list">
          {!recentProjects.length&&<p className="startup-recent-empty">No recent projects. Create a circuit or open a saved project.</p>}
          {recentProjects.slice(0,6).map(item=><button type="button" disabled={busy}
            key={item.path} onClick={()=>onOpenRecent?.(item.path)} title={item.path}>
            <FolderOpen size={16}/>
            <span><strong>{item.name}</strong><small>{item.path}</small></span>
            <time>{new Date(item.openedAt).toLocaleDateString()}</time>
          </button>)}
        </div>
        <div className="startup-recovery-link">
          <button type="button" disabled={busy} onClick={()=>setView('recovery')}>
            <History size={14}/> Restore previous session{recoveries.length?' ('+recoveries.length+')':''}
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
              <strong>{entries[0].name||'Untitled circuit'}</strong>
              <small>EddyCraft project ID: {projectId}</small>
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
