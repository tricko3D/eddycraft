import * as THREE from 'three';
import {holePosition,assemblyBoards,type ComponentPlacement,type ProjectDocument}
  from './document';
import {placementFootprint,placementExtent,validatePlacement,isStagedOffBoard,
  drilledHoles} from './placement-validation';
import {boardBounds,rotateBoardVector} from './board-assembly';
import {componentWorldMeshes,modelCollisionPairs} from './mesh-collisions';
import type {ModelRecord} from '../viewport/model-assets';

export interface PlaceAllIssue {componentId:string;reference:string;reason:string}
export type PlaceAllOptions=Record<string,{boardId:string;side:'top'|'bottom'}>;
export interface PlaceAllResult {
  placements:ComponentPlacement[];
  /** All newly arranged parts, including the ones staged off-board. */
  placed:number;
  fitted:number;
  staged:number;
  unplaced:PlaceAllIssue[];
}

/** Place the largest components first. We search valid hole/rotation candidates
 * and reject both 2D courtyard collisions and genuine converted 3D model
 * intersections. If no candidate fits, stage the part in one ordered row to
 * the right of the entire assembly. Nothing is allowed to overlap silently. */
export function planPlaceAll(
  document:ProjectDocument,options:PlaceAllOptions={},
  models:Record<string,ModelRecord>={},
  selectedIds?:readonly string[],
):PlaceAllResult {
  const components=document.kicad?.components??[];
  const placements=[...(document.placements??[])];
  const already=new Set(placements.map(p=>p.componentId));
  const issues:PlaceAllIssue[]=[];
  const boards=assemblyBoards(document);
  const primary=boards[0];
  if(!primary)return {placements,placed:0,fitted:0,staged:0,unplaced:[]};
  let fitted=0,staged=0;
  // Shared assembly-space cursor. Every overflow component gets its own
  // non-overlapping X interval, even when assigned to a different board.
  let overflowCursor=Math.max(...boards.map(b=>boardBounds(b).right));
  for(const existing of placements){
    const board=boards.find(b=>b.id===(existing.boardId??primary.id));
    if(!board||!existing.freePositionMm)continue;
    const [wx]=rotateBoardVector(existing.freePositionMm[0],
      existing.freePositionMm[1],board.rotationQuarterTurns);
    const fp=placementFootprint(document,existing.componentId);
    const halfWidth=Math.max(4,fp?
      Math.abs(fp.boundsMm[2]-fp.boundsMm[0])/2:4);
    overflowCursor=Math.max(overflowCursor,board.positionMm[0]+wx+halfWidth);
  }
  overflowCursor+=12;

  const holesByBoard=new Map<string,{column:number;row:number}[]>();
  for(const instance of boards){
    const board=instance.definition;
    const holes=Array.from({length:board.columns*board.rows},(_,i)=>({
      column:i%board.columns,row:Math.floor(i/board.columns),
    }));
    holes.sort((a,b)=>{
      const da=(a.column-(board.columns-1)/2)**2+(a.row-(board.rows-1)/2)**2;
      const db=(b.column-(board.columns-1)/2)**2+(b.row-(board.rows-1)/2)**2;
      return da-db||a.row-b.row||a.column-b.column;
    });
    holesByBoard.set(instance.id,holes.slice(0,Math.min(800,holes.length)));
  }
  const included=selectedIds?new Set(selectedIds):null;
  const pending=components.filter(c=>!already.has(c.id)&&
    (!included||included.has(c.id))).sort((a,b)=>{
    const f=placementFootprint(document,a.id),g=placementFootprint(document,b.id);
    const area=(p:typeof f)=>p?
      Math.abs((p.boundsMm[2]-p.boundsMm[0])*(p.boundsMm[3]-p.boundsMm[1])):0;
    return area(g)-area(f)||a.reference.localeCompare(b.reference);
  });
  for(const component of pending){
    const footprint=placementFootprint(document,component.id)??models[component.footprint]?.footprint;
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
    const canPhysicallyFit=Boolean(footprint?.pads.some(
      p=>p.drillMm&&p.kind!=='np_thru_hole'));
    const optionsForPart:{placement:ComponentPlacement;score:number}[]=[];
    if(footprint&&canPhysicallyFit){
      const sameBoard:ProjectDocument={...document,board,
        placements:placements.filter(p=>
          (p.boardId??primary.id)===instance.id)};
      for(const turns of [0,1,2,3] as const){
        for(const anchorHole of holesByBoard.get(instance.id)??[]){
          const candidate:ComponentPlacement={
            componentId:component.id,boardId:instance.id,
            anchorHole,rotationQuarterTurns:turns,side:assignment.side,
          };
          const validation=validatePlacement(sameBoard,candidate);
          if(!validation.canPlace||isStagedOffBoard(board,candidate))continue;
          if(validation.warnings.some(w=>
            /outside|does not align|exceeds|drill|shared|overlap|intersect|cannot verify|Two pads/i.test(w)))
            continue;
          const attached=drilledHoles(board,candidate,footprint);
          const required=footprint.pads.filter(p=>p.drillMm&&p.kind!=='np_thru_hole').length;
          if(attached.length!==required||
            new Set(attached.map(h=>h.column+':'+h.row)).size!==required)continue;
          const extent=placementExtent(board,candidate,footprint);
          const halfW=(board.columns+1)*board.pitchMm/2;
          const halfD=(board.rows+1)*board.pitchMm/2;
          if(extent.left< -halfW||extent.right>halfW||extent.top< -halfD||
            extent.bottom>halfD)continue;
          const [x,,z]=holePosition(board,anchorHole);
          // Bias toward central, compact layouts but keep candidate alternatives
          // for cases where the actual 3D bodies overhang the courtyards.
          const neighbors=sameBoard.placements??[];
          const proximity=neighbors.length?Math.min(...neighbors.map(p=>{
            const [px,,pz]=holePosition(board,p.anchorHole);
            return Math.hypot(x-px,z-pz);
          })):0;
          const score=proximity*.7+Math.hypot(x,z)*.15+
            validation.warnings.length*board.pitchMm;
          optionsForPart.push({placement:candidate,score});
        }
      }
    }
    optionsForPart.sort((a,b)=>a.score-b.score);
    let fittedCandidate:ComponentPlacement|undefined;
    // BVH queries are expensive. Examine the best spatial candidates, not
    // every one of thousands of valid holes in an interactive command.
    for(const option of optionsForPart.slice(0,Math.min(120,optionsForPart.length))){
      const candidate=option.placement;
      if(!Object.keys(models).length){
        fittedCandidate=candidate;break;
      }
      const proposed={...document,placements:[...placements,candidate]};
      const touches=modelCollisionPairs(proposed,models).some(
        ([a,b])=>a===component.id||b===component.id);
      if(!touches){fittedCandidate=candidate;break;}
    }
    if(fittedCandidate){
      placements.push(fittedCandidate);
      fitted++;
      continue;
    }
    if(!footprint){
      // An unknown KiCad footprint cannot be rendered reliably. Report the
      // missing geometry, rather than fabricate a visible physical component.
      issues.push({componentId:component.id,reference:component.reference,
        reason:'KiCad footprint geometry unavailable; cannot stage a model reliably'});
      continue;
    }
    const anchorHole={column:Math.floor(board.columns/2),row:Math.floor(board.rows/2)};
    const preliminary:ComponentPlacement={componentId:component.id,boardId:instance.id,
      anchorHole,rotationQuarterTurns:0,side:assignment.side};
    const model=componentWorldMeshes(document,preliminary,models);
    const fw=Math.abs(footprint.boundsMm[2]-footprint.boundsMm[0]);
    const fd=Math.abs(footprint.boundsMm[3]-footprint.boundsMm[1]);
    // Respect real model overhangs when allocating staging width, including
    // parts wider than their footprint outlines.
    const modelSize=model?.bounds.getSize(new THREE.Vector3());
    const width=Math.max(8,fw,fd,modelSize?.x??0,modelSize?.z??0);
    // Model origins are not necessarily centred in their footprints. Offset
    // staging by the true mesh centroid to avoid crossing adjacent items.
    const [startX,,startZ]=holePosition(board,anchorHole);
    const [wx]=rotateBoardVector(startX,startZ,instance.rotationQuarterTurns);
    const modelCenterX=model?.bounds.getCenter(new THREE.Vector3()).x;
    const centerBias=(modelCenterX??instance.positionMm[0]+wx)-
      (instance.positionMm[0]+wx);
    const worldX=overflowCursor+width/2-centerBias;
    overflowCursor+=width+10;
    const [x,z]=rotateBoardVector(worldX-instance.positionMm[0],
      -instance.positionMm[1],-instance.rotationQuarterTurns);
    placements.push({...preliminary,freePositionMm:[x,z],stagedByPlaceAll:true,
      stagingReason:canPhysicallyFit?'capacity':'unsupported-pads'});
    staged++;
  }
  return {placements,placed:fitted+staged,fitted,staged,unplaced:issues};
}
