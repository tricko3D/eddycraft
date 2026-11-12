import {useMemo,useState} from 'react';
import {X} from 'lucide-react';
import {CadSelect} from './CadSelect';
import {ComponentSnapshot,FootprintSnapshot} from './ComponentSnapshots';
import {useModelAssets} from '../viewport/model-assets';
import {assemblyBoards,type ProjectDocument} from '../domain/document';
import type {PlaceAllOptions} from '../domain/place-all';

export function PlaceAllDialog({document,onClose,onPlace,onInspect,darkMode=false}:{
  document:ProjectDocument;onClose:()=>void;darkMode?:boolean;
  onPlace:(options:PlaceAllOptions,replaceExisting:boolean)=>void;
  onInspect:(componentId:string,tab:'model'|'footprint')=>void;
}) {
  const boards=assemblyBoards(document);
  const primary=boards[0];
  const modelRecords=useModelAssets(state=>state.records);
  const placed=new Set((document.placements??[]).map(p=>p.componentId));
  const allComponents=document.kicad?.components??[];
  const allPlaced=allComponents.length>0&&allComponents.every(c=>placed.has(c.id));
  const [replaceExisting,setReplaceExisting]=useState(false);
  const components=useMemo(()=>
    allComponents.filter(c=>replaceExisting||!placed.has(c.id)),
    [document,replaceExisting]);
  const [assignments,setAssignments]=useState<PlaceAllOptions>(()=>
    Object.fromEntries(allComponents.map(c=>{
      const existing=document.placements?.find(p=>p.componentId===c.id);
      return [c.id,{
        boardId:existing?.boardId??(boards.some(b=>b.id===document.componentBoardAssignments?.[c.id])
          ?document.componentBoardAssignments![c.id]:primary.id),
        side:existing?.side??'top' as const,
      }];
    })));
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
        {allPlaced&&!replaceExisting&&<div className="place-all-replace-warning" role="alert">
          <strong>Re-place all components?</strong>
          <p>All component placements will be cleared and recalculated. Existing
          wires will remain in their current physical positions, but their
          component connections may be broken. The operation can be undone.</p>
        </div>}
        {!allPlaced&&!components.length&&<p>There are no unplaced components.</p>}
        {(!allPlaced||replaceExisting)&&sheets.map(([sheetPath,group])=><section key={sheetPath} className="place-all-sheet">
          <div className="place-all-sheet-header">
            <span title={sheetPath}>Sheet: {document.kicad?.sheets.find(s=>
              s.id===sheetPath||sheetPath.endsWith(s.id))?.name??sheetPath}</span>
            <label>All to board
              <CadSelect ariaLabel={`Board assignment for sheet ${sheetPath}`}
                value={group.every(c=>assignments[c.id]?.boardId===assignments[group[0].id]?.boardId)
                  ?(assignments[group[0].id]?.boardId??''):''}
                onChange={value=>assignSheet(sheetPath,value)}
                options={[{value:'',label:'Mixed boards',disabled:true},
                  ...boards.map((board)=>({
                    value:board.id,label:`${board.name}, ${board.definition.label}`,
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
                  <ComponentSnapshot darkMode={darkMode} footprint={document.kicad?.footprints?.[component.footprint]??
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
                options={boards.map((board)=>({
                  value:board.id,label:`${board.name}, ${board.definition.label}`,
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
        <span>{replaceExisting?'Wires remain in place, links may break.':
          'Existing manually placed components will not move.'}</span>
        <button type="button" onClick={onClose}>Cancel</button>
        {allPlaced&&!replaceExisting?
          <button type="button" className="board-library-primary"
            onClick={()=>setReplaceExisting(true)}>Continue to re-place</button>:
          <button type="button" className="board-library-primary" disabled={!components.length}
            onClick={()=>onPlace(assignments,replaceExisting)}>
            {replaceExisting?'Re-place':'Place'} {components.length} components
          </button>}
      </footer>
    </section>
  </div>;
}
