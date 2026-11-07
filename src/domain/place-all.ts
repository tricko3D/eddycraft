import {holePosition,assemblyBoards,type ComponentPlacement,type ProjectDocument} from './document';
import {placementFootprint,placementExtent,validatePlacement,isStagedOffBoard,drilledHoles} from './placement-validation';

export interface PlaceAllIssue {componentId:string;reference:string;reason:string}
/** A component always has an explicit target board and mounting face. */
export type PlaceAllOptions=Record<string,{boardId:string;side:'top'|'bottom'}>;
export interface PlaceAllResult {
  placements:ComponentPlacement[];
  placed:number;
  unplaced:PlaceAllIssue[];
}

/** Conservative deterministic packing. Ambiguous geometry is left unplaced,
 * not misrepresented as an electrically or mechanically verified layout. */
export function planPlaceAll(document:ProjectDocument,options:PlaceAllOptions={}):PlaceAllResult {
  const components=document.kicad?.components??[];
  const placements=[...(document.placements??[])];
  const already=new Set(placements.map(p=>p.componentId));
  const issues:PlaceAllIssue[]=[];
  const boards=assemblyBoards(document);
  const primary=boards[0];
  // Keep a separate candidate grid per board, so the component's board
  // assignment is authoritative and no other board's placements collide.
  const candidateCache=new Map<string,{column:number;row:number}[]>();
  for(const instance of boards){
    const board=instance.definition;
    const holes=Array.from({length:board.columns*board.rows},(_,i)=>({
      column:i%board.columns,row:Math.floor(i/board.columns),
    })).sort((a,b)=>{
      const da=(a.column-(board.columns-1)/2)**2+(a.row-(board.rows-1)/2)**2;
      const db=(b.column-(board.columns-1)/2)**2+(b.row-(board.rows-1)/2)**2;
      return da-db||a.row-b.row||a.column-b.column;
    });
    candidateCache.set(instance.id,holes.slice(0,800));
  }
  // Larger footprints go first to avoid trapping them inside scattered parts.
  const pending=components.filter(c=>!already.has(c.id)).sort((a,b)=>{
    const f=placementFootprint(document,a.id), g=placementFootprint(document,b.id);
    const area=(p:typeof f)=>p?(p.boundsMm[2]-p.boundsMm[0])*(p.boundsMm[3]-p.boundsMm[1]):0;
    return area(g)-area(f)||a.reference.localeCompare(b.reference);
  });
  for(const component of pending) {
    const footprint=placementFootprint(document,component.id);
    if(!footprint) {
      issues.push({componentId:component.id,reference:component.reference,reason:'KiCad footprint geometry unavailable'});
      continue;
    }
    if(!footprint.pads.some(p=>p.drillMm&&p.kind!=='np_thru_hole')) {
      issues.push({componentId:component.id,reference:component.reference,reason:'No supported through-hole electrical pads'});
      continue;
    }
    const assignment=options[component.id]??{
      boardId:document.componentBoardAssignments?.[component.id]??primary.id,
      side:'top' as const,
    };
    const instance=boards.find(b=>b.id===assignment.boardId);
    if(!instance){
      issues.push({componentId:component.id,reference:component.reference,
        reason:'Assigned board no longer exists'});
      continue;
    }
    const board=instance.definition;
    const candidates=candidateCache.get(instance.id)??[];
    const side=assignment.side;
    // Validate against only this board's physical placements. Coordinates
    // in a ComponentPlacement are local to its BoardInstance.
    const work:ProjectDocument={...document,board,
      placements:placements.filter(p=>(p.boardId??primary.id)===instance.id)};
    let best:{placement:ComponentPlacement;score:number}|null=null;
    for(const turns of [0,1,2,3] as const) {
      for(const anchorHole of candidates) {
          const candidate:ComponentPlacement={
            componentId:component.id,boardId:instance.id,anchorHole,rotationQuarterTurns:turns,side,
          };
          const result=validatePlacement(work,candidate);
          if(!result.canPlace||isStagedOffBoard(board,candidate))continue;
          const blocking=result.warnings.some(w=>
            /outside|does not align|exceeds|drill|shared|overlap|intersect|cannot verify|Two pads/i.test(w));
          if(blocking)continue;
          const attached=drilledHoles(board,candidate,footprint);
          const required=footprint.pads.filter(p=>p.drillMm&&p.kind!=='np_thru_hole').length;
          if(attached.length!==required||new Set(attached.map(h=>h.column+':'+h.row)).size!==required)
            continue;
          const extent=placementExtent(board,candidate,footprint);
          const halfWidth=(board.columns+1)*board.pitchMm/2;
          const halfDepth=(board.rows+1)*board.pitchMm/2;
          if(extent.left < -halfWidth || extent.right > halfWidth ||
            extent.top < -halfDepth || extent.bottom > halfDepth)continue;
          const [x,,z]=holePosition(board,anchorHole);
          // Favor the component face with predictable top-side assembly,
          // and tighter clusters without eliminating access around outlines.
          const neighbors=placements.filter(p=>(p.boardId??primary.id)===instance.id);
          const neighborCost=neighbors.length?Math.min(...neighbors.map(p=>{
            const [px,,pz]=holePosition(board,p.anchorHole);
            return Math.hypot(x-px,z-pz);
          })):0;
          const score=neighborCost*.7+Math.hypot(x,z)*.15+
            (side==='bottom'?board.pitchMm*2:0)+
            result.warnings.length*board.pitchMm;
          if(!best||score<best.score) best={placement:candidate,score};
      }
    }
    if(best) {
      placements.push(best.placement);
    } else {
      issues.push({componentId:component.id,reference:component.reference,
        reason:'No collision-free, pad-aligned position found on the assigned board and face'});
    }
  }
  return {placements,placed:placements.length-(document.placements??[]).length,unplaced:issues};
}
