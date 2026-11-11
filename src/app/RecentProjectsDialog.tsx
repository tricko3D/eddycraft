import {FolderOpen,X} from 'lucide-react';
import type {RecentProject} from './recent-projects';
import {forgetRecentProject} from './recent-projects';

export function RecentProjectsDialog({projects,onOpen,onClose}:{
  projects:readonly RecentProject[];onOpen:(path:string)=>void;onClose:()=>void;
}){
  return <div className="recent-projects-backdrop" role="presentation"
    onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}}>
    <section className="recent-projects-modal" role="dialog" aria-modal="true"
      aria-labelledby="recent-projects-title">
      <header><h2 id="recent-projects-title">Recent projects</h2>
        <button className="tiny-icon" title="Close" onClick={onClose}><X size={17}/></button>
      </header>
      <div className="recent-projects-list">
        {!projects.length&&<p>No recent projects.</p>}
        {projects.map(item=><div className="recent-project-row" key={item.path}>
          <button onClick={()=>onOpen(item.path)} title={item.path}>
            <FolderOpen size={17}/>
            <span><strong>{item.name}</strong><small>{item.path}</small></span>
            <time>{new Date(item.openedAt).toLocaleDateString()}</time>
          </button>
          <button type="button" className="recent-remove" title="Remove from recent projects"
            onClick={()=>forgetRecentProject(item.path)}><X size={14}/></button>
        </div>)}
      </div>
    </section>
  </div>;
}
