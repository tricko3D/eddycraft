import {assemblyBoards,type ProjectDocument} from './document';
import {boardCollisionPairs} from './board-assembly';
import {validatePlacement,isStagedOffBoard} from './placement-validation';
import {boardHasHole} from './perfboard-library';
type ModelSummary={status:'preparing'|'ready'|'partial'|'missing'|'failed';errors:string[]};
import type {PlaceAllIssue} from './place-all';

export type DiagnosticSeverity='error'|'warning';
export interface Diagnostic {
  id:string;severity:DiagnosticSeverity;source:string;message:string;
  componentId?:string;wireId?:string;
}
export function collectDiagnostics(
  doc:ProjectDocument,models:Record<string,ModelSummary>={},
  autoPlacementIssues:PlaceAllIssue[]=[],
):Diagnostic[] {
  const all:Diagnostic[]=[];
  const emit=(severity:DiagnosticSeverity,source:string,message:string,
    componentId?:string,wireId?:string)=>{
    all.push({id:`${source}:${componentId??wireId??''}:${message}`,
      severity,source,message,componentId,wireId});
  };
  for(const missing of doc.kicad?.missingFootprints??[]) {
    const affected=doc.kicad?.components.find(component=>component.footprint===missing.id);
    emit('error','KiCad footprint',`${missing.references.join(', ')}: ${missing.reason}`,affected?.id);
  }
  for(const warning of doc.kicad?.mappingWarnings??[])
    emit('warning','KiCad mapping',warning);
  for(const component of doc.kicad?.components??[]) {
    const record=models[component.footprint];
    if(record?.status==='failed'||record?.status==='missing') {
      emit('warning','3D model',`${component.reference}: ${record.errors[0]??'3D model unavailable'}`,component.id);
    } else if(record?.status==='partial') {
      emit('warning','3D model',`${component.reference}: some model parts unavailable`,component.id);
    }
  }
  for(const [first,second] of boardCollisionPairs(doc)){
    const names=assemblyBoards(doc);
    const a=names.findIndex(b=>b.id===first)+1;
    const b=names.findIndex(b=>b.id===second)+1;
    emit('error','Board collision',`Board ${a} overlaps Board ${b}`);
  }
  const boards=assemblyBoards(doc);
  for(const placement of doc.placements??[]) {
    const board=boards.find(b=>b.id===(placement.boardId??boards[0].id));
    if(!board){
      emit('error','Placement','Component is assigned to a missing board',placement.componentId);
      continue;
    }
    const sameBoard={...doc,board:board.definition,
      placements:(doc.placements??[]).filter(p=>
        (p.boardId??boards[0].id)===board.id)};
    const ref=doc.kicad?.components.find(c=>c.id===placement.componentId)?.reference??placement.componentId;
    const checks=validatePlacement(sameBoard,placement);
    checks.errors.forEach(msg=>emit('error','Placement',`${ref}: ${msg}`,placement.componentId));
    checks.warnings.forEach(msg=>emit('warning','Placement',`${ref}: ${msg}`,placement.componentId));
    if(isStagedOffBoard(board.definition,placement))
      emit('warning','Placement',`${ref}: staged outside the board`,placement.componentId);
  }
  for(const wire of doc.wires) {
    const holes=[wire.start.hole,...(wire.throughHoles??[]).map(j=>j.hole)];
    if(holes.some(h=>!boardHasHole(doc.board,h.column,h.row)))
      emit('error','Wiring','Wire references a hole outside the current board',undefined,wire.id);
  }
  for(const issue of autoPlacementIssues)
    emit('warning','Place All',`${issue.reference}: ${issue.reason}`,issue.componentId);
  return all;
}
