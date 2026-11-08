import type {BoardHole} from '../domain/document';

/** One resolved selection target even while the pre-release store still holds
 * separate viewport/browser flags. Precedence is explicit and reusable. */
export interface SelectionSnapshot {
  selectedComponentId:string|null;
  selectedComponentIds:string[];
  selectedWireId:string|null;
  selectedNetId:string|null;
  selectedHole:BoardHole|null;
  boardSelectionActive:boolean;
  assemblySelected:boolean;
}
export type SelectionTarget =
  | {kind:'none'} | {kind:'components';ids:readonly string[]}
  | {kind:'wire';id:string} | {kind:'net';id:string} | {kind:'hole';hole:BoardHole}
  | {kind:'board'} | {kind:'assembly'};

export function selectionTarget(state:SelectionSnapshot):SelectionTarget {
  if(state.selectedComponentIds.length)
    return {kind:'components',ids:state.selectedComponentIds};
  if(state.selectedWireId) return {kind:'wire',id:state.selectedWireId};
  if(state.selectedNetId) return {kind:'net',id:state.selectedNetId};
  if(state.selectedHole) return {kind:'hole',hole:state.selectedHole};
  if(state.boardSelectionActive) return {kind:'board'};
  if(state.assemblySelected) return {kind:'assembly'};
  return {kind:'none'};
}

/** Selection writes replace all mutually exclusive flags together.
 * The owning board ID and editor mode are intentionally independent. */
export function selectTarget(target:SelectionTarget):SelectionSnapshot {
  const cleared:SelectionSnapshot={
    selectedComponentId:null, selectedComponentIds:[],
    selectedWireId:null, selectedNetId:null, selectedHole:null,
    boardSelectionActive:false, assemblySelected:false,
  };
  switch(target.kind){
    case 'components':{
      const ids=[...new Set(target.ids)];
      return {...cleared,selectedComponentIds:ids,
        selectedComponentId:ids.length===1?ids[0]:null};
    }
    case 'wire':return {...cleared,selectedWireId:target.id};
    case 'net':return {...cleared,selectedNetId:target.id};
    case 'hole':return {...cleared,selectedHole:target.hole};
    case 'board':return {...cleared,boardSelectionActive:true};
    case 'assembly':return {...cleared,assemblySelected:true};
    default:return cleared;
  }
}
