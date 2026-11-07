import {useMemo,useState} from 'react';
import {X} from 'lucide-react';
import {CadSelect} from './CadSelect';
import {ComponentSnapshot,FootprintSnapshot} from './ComponentSnapshots';
import {useModelAssets} from '../viewport/model-assets';
import {assemblyBoards,type ProjectDocument} from '../domain/document';
import type {PlaceAllOptions} from '../domain/place-all';

export function PlaceAllDialog({document,onClose,onPlace,onInspect}:{
  document:ProjectDocument;onClose:()=>void;onPlace:(options:PlaceAllOptions)=>void;
  onInspect:(componentId:string,tab:'model'|'footprint')=>void;
}) {
  const boards=assemblyBoards(document);
  const primary=boards[0];
  const modelRecords=useModelAssets(state=>state.records);
  const components=useMemo(()=>{
    const placed=new Set((document.placements??[]).map(p=>p.componentId));
    return (document.kicad?.components??[]).filter(c=>!placed.has(c.id));
  },[document]);
  const [assignments,setAssignments]=useState<PlaceAllOptions>(()=>
    Object.fromEntries(components.map(c=>[c.id,{
      boardId:boards.some(b=>b.id===document.componentBoardAssignments?.[c.id])
        ?document.componentBoardAssignments![c.id]:primary.id,side:'top' as const}])));
  const sheets=useMemo(()=>{
    const groups=new Map<string,typeof components>();
    for(const component of components){
      const key=component.sheetPath||'/';
      groups.set(key,[...(groups.get(key)??[]),component]);
    }
    return [...groups.entries()];
  },[components]);
  function update(id:string,field:'boardId'|'side',value:string) {
    setAssignments(current=>{
      const previous=current[id]??{boardId:primary.id,side:'top' as const};
      return {...current,[id]:field==='side'
        ? {...previous,side:value==='bottom'?'bottom' as const:'top' as const}
        : {...previous,boardId:value}};
    });
  }
  function assignSheet(sheetPath:string,boardId:string){
    const group=sheets.find(([path])=>path===sheetPath)?.[1]??[];
    setAssignments(current=>{
      const next={...current};
      for(const component of group)next[component.id]={
        ...(next[component.id]??{boardId:primary.id,side:'top'}),
        boardId,
      };
      return next;
    });
  }
  return <div className="board-library-backdrop" onMouseDown={event=>{
    if(event.target===event.currentTarget)onClose();
  }}>
    <section className="place-all-dialog" role="dialog" aria-modal="true"
      aria-label="Place All component assignments">
      <header className="phase4-modal-header">
        <div><strong>Place All</strong><small>Choose a board and side for each component.</small></div>
        <button type="button" onClick={onClose} title="Close"><X size={17}/></button>
      </header>
      <div className="place-all-content">
        {!components.length&&<p>All imported components are already placed.</p>}
        {sheets.map(([sheetPath,group])=><section key={sheetPath} className="place-all-sheet">
          <div className="place-all-sheet-header">
            <span title={sheetPath}>Sheet: {document.kicad?.sheets.find(s=>
              s.id===sheetPath||sheetPath.endsWith(s.id))?.name??sheetPath}</span>
            <label>All to board
              <CadSelect ariaLabel={`Board assignment for sheet ${sheetPath}`}
                value={group.every(c=>assignments[c.id]?.boardId===assignments[group[0].id]?.boardId)
                  ?(assignments[group[0].id]?.boardId??''):''}
                onChange={value=>assignSheet(sheetPath,value)}
                options={[{value:'',label:'Mixed boards',disabled:true},
                  ...boards.map((board,index)=>({
                    value:board.id,label:`Board ${index+1}, ${board.definition.label}`,
                  }))]}/>
            </label>
          </div>
          <div className="place-all-assignment-list">
            {group.map(component=><div key={component.id} className="place-all-assignment-row">
              <div className="place-all-visuals">
                <button type="button" className="place-all-preview-button"
                  title={`Inspect 3D model of ${component.reference}`}
                  aria-label={`Inspect 3D model of ${component.reference}`}
                  onClick={()=>onInspect(component.id,'model')}>
                  <ComponentSnapshot footprint={document.kicad?.footprints?.[component.footprint]??
                    modelRecords[component.footprint]?.footprint}
                    footprintName={component.footprint}/>
                </button>
                <button type="button" className="place-all-preview-button"
                  title={`Inspect footprint of ${component.reference}`}
                  aria-label={`Inspect footprint of ${component.reference}`}
                  onClick={()=>onInspect(component.id,'footprint')}>
                  <FootprintSnapshot component={component}
                    footprint={document.kicad?.footprints?.[component.footprint]??
                      modelRecords[component.footprint]?.footprint}/>
                </button>
              </div>
              <div className="place-all-component"><strong>{component.reference}</strong>
                <span>{component.value||component.footprint}</span></div>
              <CadSelect ariaLabel={`Board for ${component.reference}`}
                value={assignments[component.id]?.boardId??primary.id}
                onChange={value=>update(component.id,'boardId',value)}
                options={boards.map((board,index)=>({
                  value:board.id,label:`Board ${index+1}, ${board.definition.label}`,
                }))}/>
              <CadSelect ariaLabel={`Side for ${component.reference}`}
                value={assignments[component.id]?.side??'top'}
                onChange={value=>update(component.id,'side',value)}
                options={[{value:'top',label:'Component side'},
                  {value:'bottom',label:'Solder side'}]}/>
            </div>)}
          </div>
        </section>)}
      </div>
      <footer className="phase4-modal-footer">
        <span>Existing manually placed components will not move.</span>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="board-library-primary" disabled={!components.length}
          onClick={()=>onPlace(assignments)}>Place {components.length} components</button>
      </footer>
    </section>
  </div>;
}
