import {CircuitBoard,FolderOpen,FolderPlus} from 'lucide-react';
import {useLoadingTasks,visibleLoadingTasks} from './loading-tasks';

/** A mandatory startup gate. It has no Escape, outside-click or close action.
 * A valid project is required before the editor becomes interactive. */
export function StartupDialog({busy,error,onNew,onOpen}:{
  busy:boolean;error:string|null;onNew:()=>void;onOpen:()=>void;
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
      {busy&&<p className="startup-status" role="status">{current?.label??'Choosing project…'}</p>}
      {error&&<p className="startup-error" role="alert">{error}</p>}
    </section>
  </div>;
}
