import {GitCompareArrows,ShieldAlert,X} from 'lucide-react';
import type {KiCadSourceDiff,KiCadSourceChange} from '../domain/kicad-sync';

const names:Record<KiCadSourceChange['entity'],string>={
  component:'Components',pad:'Pads and pin nets',footprint:'Footprints',
  net:'Electrical nets',sheet:'Schematic sheets',
};
const order:KiCadSourceChange['entity'][]=['component','pad','footprint','net','sheet'];

export function KiCadSourceReviewDialog({diff,stale,onAccept,onReject}:{
  diff:KiCadSourceDiff;stale:boolean;onAccept:()=>void;onReject:()=>void;
}){
  const blocked=diff.conflicts.length>0||stale;
  return <div className="board-library-backdrop">
    <section className="place-all-dialog kicad-sync-dialog" role="dialog" aria-modal="true"
      aria-label="Review KiCad changes">
      <header className="phase4-modal-header">
        <div><strong>Review KiCad changes</strong>
          <small>Nothing in your physical assembly changes until you accept.</small></div>
        <button type="button" title="Reject KiCad changes" aria-label="Reject KiCad changes"
          onClick={onReject}><X size={17}/></button>
      </header>
      <div className="kicad-sync-content">
        <div className="kicad-sync-summary">
          <GitCompareArrows size={20}/>
          <span>{diff.changes.length} source {diff.changes.length===1?'change':'changes'} detected</span>
          {diff.conflicts.length>0&&<strong>{diff.conflicts.length} blocking conflict(s)</strong>}
        </div>
        {stale&&<p className="kicad-sync-conflict" role="alert">
          The assembly changed during review. Reject this proposal and check KiCad again.
        </p>}
        {diff.conflicts.length>0&&<div className="kicad-sync-conflict" role="alert">
          <ShieldAlert size={17}/>
          <div><strong>Physical work is protected</strong>
            <p>Changes affecting placed components or board assignments require manual
              resolution before synchronization. Nothing will be unplaced or deleted automatically.</p>
          </div>
        </div>}
        {order.map(entity=>{
          const items=diff.changes.filter(c=>c.entity===entity);
          if(!items.length)return null;
          return <section className="kicad-sync-group" key={entity}>
            <h3>{names[entity]} <span>{items.length}</span></h3>
            {items.map(change=><div className="kicad-sync-row" key={change.id}>
              <span className={'kicad-sync-kind kicad-sync-'+change.kind}>
                {change.kind}</span>
              <div className="kicad-sync-change">
                <strong>{change.label}</strong><p>{change.detail}</p>
                {change.conflict&&<p className="kicad-sync-blocker">{change.conflict}</p>}
              </div>
            </div>)}
          </section>;
        })}
      </div>
      <footer className="phase4-modal-footer">
        <span>{blocked?'Acceptance blocked until conflicts are resolved.':
          'Existing boards, placements and wires are preserved. Undo is available.'}</span>
        <button type="button" onClick={onReject}>Reject</button>
        <button type="button" className="board-library-primary"
          disabled={blocked||!diff.changes.length} onClick={onAccept}>
          Accept changes
        </button>
      </footer>
    </section>
  </div>;
}
