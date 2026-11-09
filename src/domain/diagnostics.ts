import {assemblyBoards,type ProjectDocument} from './document';
import {boardCollisionPairs} from './board-assembly';
import {validatePlacement,isStagedOffBoard} from './placement-validation';
import {boardHasHole} from './perfboard-library';
import {electricalForProject} from './electrical';
import type {PlaceAllIssue} from './place-all';
import {componentCollisionPairs} from './component-collisions';
import type {ModelRecord} from '../viewport/model-assets';

export type DiagnosticSeverity='error'|'warning';
export interface Diagnostic {
  id:string;severity:DiagnosticSeverity;source:string;message:string;
  componentId?:string;wireId?:string;
}
export function collectDiagnostics(
  doc:ProjectDocument,models:Record<string,ModelRecord>={},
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
  // Both footprint/hole conflicts and actual BVH mesh intersections are
  // physical collision ERRORS. The same immutable document drives the glow
  // and Problems panel, so undo/redo cannot leave a historical collision.
  const collisions=componentCollisionPairs(doc,models);
  const collisionParticipants=new Set(collisions.flatMap(c=>[c.firstId,c.secondId]));
  for(const collision of collisions){
    const a=doc.kicad?.components.find(c=>c.id===collision.firstId)?.reference??collision.firstId;
    const b=doc.kicad?.components.find(c=>c.id===collision.secondId)?.reference??collision.secondId;
    emit('error','Component collision',
      `${a} intersects ${b} (${collision.kind==='mesh-intersection'?'3D mesh':
        collision.kind==='shared-drilled-hole'?'shared drilled hole':'footprint overlap'})`,
      collision.firstId);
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
    checks.warnings.forEach(msg=>{
      const physicalConflict=/overlap|collision|intersect|shared.*hole|two pads/i.test(msg);
      if(physicalConflict && collisionParticipants.has(placement.componentId))return;
      emit(physicalConflict?'error':'warning',
        physicalConflict?'Component collision':'Placement',
        `${ref}: ${msg}`,placement.componentId);
    });
    if(isStagedOffBoard(board.definition,placement)) {
      emit('warning',placement.stagedByPlaceAll?'Place All':'Placement',
        placement.stagedByPlaceAll
          ?placement.stagingReason==='unsupported-pads'
            ?`${ref}: No supported through-hole pads; staged for manual placement.`
            :`${ref}: Could not fit on the assigned board. Consider a larger board.`
          :`${ref}: staged outside the board`,placement.componentId);
    }
  }
  for(const wire of doc.wires) {
    const contacts=[{boardId:wire.start.boardId??boards[0].id,hole:wire.start.hole},
      ...(wire.end.kind==='connected'
        ?[{boardId:wire.end.boardId,hole:wire.end.hole}]:[]),
      ...(wire.throughHoles??[]).map(joint=>({
        boardId:joint.boardId??boards[0].id,hole:joint.hole,
      }))];
    if(contacts.some(({boardId,hole})=>{
      const board=boards.find(item=>item.id===boardId);
      return !board||!boardHasHole(board.definition,hole.column,hole.row);
    }))emit('error','Wiring','Wire references a hole outside its owning board',undefined,wire.id);
  }
  // Electrical topology is a distinct, document-derived diagnostic source.
  // A physical collision warning can never certify a net as connected.
  for(const fault of electricalForProject(doc).faults) {
    all.push({id:'Electrical:'+fault.id,severity:fault.severity,
      source:'Electrical '+fault.code,message:fault.message,
      componentId:fault.componentId,wireId:fault.wireId});
  }
  // Historical Place All attempts are transient; only current, genuinely
  // unplaced items receive an attempt warning. Staged items are represented
  // in the document above, so the same warning cannot linger after Ctrl+Z.
  for(const issue of autoPlacementIssues) {
    if(doc.placements?.some(p=>p.componentId===issue.componentId))continue;
    if(!doc.kicad?.components.some(c=>c.id===issue.componentId))continue;
    emit('warning','Place All',`${issue.reference}: ${issue.reason}`,issue.componentId);
  }
  return all;
}
