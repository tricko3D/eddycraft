import type {CadSelection} from './selection-resolver';

/** Ephemeral, not serialized or recorded in project undo history. */
export interface OverlapCycle {
  candidates:readonly CadSelection[];
  index:number;
  x:number;
  y:number;
}
export function cycleOverlap(state:OverlapCycle,deltaY:number):OverlapCycle {
  if(!state.candidates.length||!Number.isFinite(deltaY)||deltaY===0)return state;
  const count=state.candidates.length;
  const next=(state.index+(deltaY>0?1:-1)+count)%count;
  return {...state,index:next};
}

/** Mouse hover is an immediate selection, just like a wheel step. */
export function selectOverlapIndex(state:OverlapCycle,index:number):OverlapCycle {
  if(!Number.isInteger(index)||index<0||index>=state.candidates.length
    ||index===state.index)return state;
  return {...state,index};
}
