import {holePosition,type ComponentPlacement,type ProjectDocument} from './document';
import {placementFootprint,placementExtent,validatePlacement,isStagedOffBoard,drilledHoles} from './placement-validation';

export interface PlaceAllIssue {componentId:string;reference:string;reason:string}
export interface PlaceAllResult {
  placements:ComponentPlacement[];
  placed:number;
  unplaced:PlaceAllIssue[];
}

/** Conservative deterministic packing. Ambiguous geometry is left unplaced,
 * not misrepresented as an electrically or mechanically verified layout. */
export function planPlaceAll(document:ProjectDocument):PlaceAllResult {
  const components=document.kicad?.components??[];
  const placements=[...(document.placements??[])];
  const already=new Set(placements.map(p=>p.componentId));
  const issues:PlaceAllIssue[]=[];
  const board=document.board;
  const holeOrder=Array.from({length:board.columns*board.rows},(_,i)=>({
    column:i%board.columns,row:Math.floor(i/board.columns),
  })).sort((a,b)=>{
    const da=(a.column-(board.columns-1)/2)**2+(a.row-(board.rows-1)/2)**2;
    const db=(b.column-(board.columns-1)/2)**2+(b.row-(board.rows-1)/2)**2;
    return da-db || a.row-b.row || a.column-b.column;
  });
  const work:ProjectDocument={...document,placements};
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
    let best:{placement:ComponentPlacement;score:number}|null=null;
    // Hard cap protects the UI from pathological 100×100 boards; traverse
    // center-first and consider opposite faces/orientations in the same budget.
    const candidates=holeOrder.slice(0,Math.min(800,holeOrder.length));
    for(const side of ['top','bottom'] as const) {
      for(const turns of [0,1,2,3] as const) {
        for(const anchorHole of candidates) {
          const candidate:ComponentPlacement={
            componentId:component.id,anchorHole,rotationQuarterTurns:turns,side,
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
          const neighborCost=placements.length?Math.min(...placements.map(p=>{
            const [px,,pz]=holePosition(board,p.anchorHole);
            return Math.hypot(x-px,z-pz);
          })):0;
          const score=neighborCost*.7+Math.hypot(x,z)*.15+
            (side==='bottom'?board.pitchMm*2:0)+
            result.warnings.length*board.pitchMm;
          if(!best||score<best.score) best={placement:candidate,score};
        }
      }
    }
    if(best) {
      placements.push(best.placement);
    } else {
      issues.push({componentId:component.id,reference:component.reference,
        reason:'No collision-free, pad-aligned position found on either face'});
    }
  }
  return {placements,placed:placements.length-(document.placements??[]).length,unplaced:issues};
}
