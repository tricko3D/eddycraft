import {useEffect,useMemo,useState} from 'react';
import {AlertTriangle,ChevronDown,ChevronUp, XCircle, RotateCcw,X} from 'lucide-react';
import {useEditor,isDocumentDirty} from './store';
import {collectDiagnostics,type Diagnostic} from '../domain/diagnostics';
import {useModelAssets} from '../viewport/model-assets';

type Filter='all'|'error'|'warning';

export function DiagnosticsStatusBar({onNavigate,onRetryModel}:{
  onNavigate:(issue:Diagnostic)=>void;
  onRetryModel:(componentId:string)=>void;
}) {
  const document=useEditor(s=>s.document);
  const dirty=useEditor(isDocumentDirty);
  const projectPath=useEditor(s=>s.projectPath);
  const issues=useEditor(s=>s.autoPlacementIssues);
  const modelRecords=useModelAssets(s=>s.records);
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState<Filter>('all');
  const [dismissed,setDismissed]=useState<Set<string>>(()=>new Set());
  // Dismissal is local to a diagnostic revision. As soon as a document edit,
  // undo/redo or model load changes the underlying state, issues can reappear.
  useEffect(()=>setDismissed(new Set()),[document,modelRecords,issues]);
  const diagnostics=useMemo(()=>collectDiagnostics(document,modelRecords,issues),
    [document,modelRecords,issues]);
  const active=diagnostics.filter(d=>!dismissed.has(d.id));
  const errorCount=active.filter(d=>d.severity==='error').length;
  const warningCount=active.length-errorCount;
  const shown=active.filter(d=>filter==='all'||d.severity===filter);
  return <div className="cad-status-area">
    {open && <section className="cad-problems" aria-label="Assembly problems">
      <header onClick={()=>setOpen(false)} title="Close Problems" className="cad-problems-heading">
        <strong>Problems</strong>
        <div className="cad-problems-filters" aria-label="Problem filters"
          onClick={event=>event.stopPropagation()}>
          {(['all','error','warning'] as const).map(kind=><button type="button" key={kind}
            className={filter===kind?'active':''} aria-pressed={filter===kind}
            onClick={()=>setFilter(kind)}>{kind==='all'?'All':kind==='error'?'Errors':'Warnings'}</button>)}
        </div>
        <button type="button" className="cad-problems-dismiss-all"
          onClick={event=>{event.stopPropagation();
            setDismissed(current=>new Set([...current,...shown.map(d=>d.id)]));}}
          disabled={!shown.length} title="Dismiss visible problems until the next document change">
          Dismiss visible
        </button>
        <button type="button" className="cad-problems-close" onClick={event=>{
          event.stopPropagation();setOpen(false);}}
          title="Close Problems"><ChevronDown size={17}/></button>
      </header>
      <div className="cad-problems-list">
        {!shown.length && <p className="cad-problems-empty">No {filter==='all'?'problems':filter+'s'} to show.</p>}
        {shown.map(issue=><div key={issue.id} className="cad-problem-row">
          <button type="button" className="cad-problem-jump"
            onClick={()=>onNavigate(issue)} title="Select affected item">
          {issue.severity==='error'?<XCircle size={15} className="cad-error-icon"/>:
            <AlertTriangle size={15} className="cad-warning-icon"/>}
          <span className="cad-problem-message">{issue.message}</span>
          <small>{issue.source}</small>
          </button>
          {issue.source==='3D model' && issue.componentId &&
            <button type="button" className="cad-problem-retry"
              title="Retry model import" onClick={()=>onRetryModel(issue.componentId!)}>
              <RotateCcw size={13}/> Retry
            </button>}
          <button type="button" className="cad-problem-dismiss"
            onClick={()=>setDismissed(current=>new Set([...current,issue.id]))}
            aria-label={`Dismiss ${issue.message}`}
            title="Dismiss until the next document change"><X size={13}/></button>
        </div>)}
      </div>
    </section>}
    <footer className="cad-statusbar cad-status-clickable" role="button"
      tabIndex={0} aria-expanded={open} aria-label={open?'Close Problems':'Open Problems'}
      onClick={()=>{setFilter('all');setOpen(value=>!value);}}
      onKeyDown={event=>{
        if(event.key==='Enter'||event.key===' '){event.preventDefault();
          setFilter('all');setOpen(value=>!value);}
      }}>
      <span className="cad-save-state" title={dirty?'Document contains unsaved changes':projectPath?'Document matches the last save':'New assembly has not been saved to disk'}>
        {dirty?'Modified':projectPath?'Saved':'New'}</span>
      <span className="status-divider"/>
      <span>mm</span>
      <span className="status-grow"/>
      <span className="cad-problems-trigger"><XCircle size={14}
        className={errorCount?'cad-error-icon':''}/>{errorCount}</span>
      <span className="cad-problems-trigger"><AlertTriangle size={14}
        className={warningCount?'cad-warning-icon':''}/>{warningCount}</span>
      <span className="cad-problems-trigger cad-problems-toggle">
        {open?<ChevronDown size={15}/>:<ChevronUp size={15}/>}
        Problems
      </span>
    </footer>
  </div>;
}
