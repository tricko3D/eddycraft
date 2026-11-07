import {useMemo,useState} from 'react';
import {AlertTriangle,CheckCircle2,ChevronDown,ChevronUp, XCircle} from 'lucide-react';
import {useEditor,isDocumentDirty} from './store';
import {collectDiagnostics,type Diagnostic} from '../domain/diagnostics';
import {useModelAssets} from '../viewport/model-assets';

type Filter='all'|'error'|'warning';

export function DiagnosticsStatusBar({onNavigate}:{
  onNavigate:(issue:Diagnostic)=>void;
}) {
  const document=useEditor(s=>s.document);
  const dirty=useEditor(isDocumentDirty);
  const issues=useEditor(s=>s.autoPlacementIssues);
  const modelRecords=useModelAssets(s=>s.records);
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState<Filter>('all');
  const diagnostics=useMemo(()=>collectDiagnostics(document,modelRecords,issues),
    [document,modelRecords,issues]);
  const errorCount=diagnostics.filter(d=>d.severity==='error').length;
  const warningCount=diagnostics.length-errorCount;
  const shown=diagnostics.filter(d=>filter==='all'||d.severity===filter);
  return <div className="cad-status-area">
    {open && <section className="cad-problems" aria-label="Assembly problems">
      <header>
        <strong>Problems</strong>
        <div className="cad-problems-filters" aria-label="Problem filters">
          {(['all','error','warning'] as const).map(kind=><button type="button" key={kind}
            className={filter===kind?'active':''} aria-pressed={filter===kind}
            onClick={()=>setFilter(kind)}>{kind==='all'?'All':kind==='error'?'Errors':'Warnings'}</button>)}
        </div>
        <button type="button" className="cad-problems-close" onClick={()=>setOpen(false)}
          title="Close Problems"><ChevronDown size={17}/></button>
      </header>
      <div className="cad-problems-list">
        {!shown.length && <p className="cad-problems-empty">No {filter==='all'?'problems':filter+'s'} to show.</p>}
        {shown.map(issue=><button type="button" key={issue.id} className="cad-problem-row"
          onClick={()=>onNavigate(issue)} title="Select affected item">
          {issue.severity==='error'?<XCircle size={15} className="cad-error-icon"/>:
            <AlertTriangle size={15} className="cad-warning-icon"/>}
          <span className="cad-problem-message">{issue.message}</span>
          <small>{issue.source}</small>
        </button>)}
      </div>
    </section>}
    <footer className="cad-statusbar">
      <span className="cad-save-state" title={dirty?'Document contains unsaved changes':'Document matches the last save'}>
        {dirty?'Modified':'Saved'}</span>
      <span className="status-divider"/>
      <span>mm</span>
      <span className="status-grow"/>
      <button type="button" className="cad-problems-trigger" onClick={()=>{setFilter('error');setOpen(true);}}
        title="Show errors"><XCircle size={14} className={errorCount?'cad-error-icon':''}/>{errorCount}</button>
      <button type="button" className="cad-problems-trigger" onClick={()=>{setFilter('warning');setOpen(true);}}
        title="Show warnings"><AlertTriangle size={14} className={warningCount?'cad-warning-icon':''}/>{warningCount}</button>
      <button type="button" className="cad-problems-trigger cad-problems-toggle"
        onClick={()=>{setFilter('all');setOpen(!open);}}
        aria-expanded={open} title={open?'Close Problems':'Open Problems'}>
        {open?<ChevronDown size={16}/>:<ChevronUp size={16}/>}
        Problems
      </button>
    </footer>
  </div>;
}
