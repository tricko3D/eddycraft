import {createContext,useContext} from 'react';
import type {CadSelection} from './selection-resolver';

/** R3F children and DOM viewport share one selection dispatcher.
 * Tool-specific behavior is owned by the dispatcher, not by raycasting. */
export type CadPick = (target:CadSelection,event:MouseEvent,additive?:boolean)=>void;
export const CadPickContext=createContext<CadPick|null>(null);
export function useCadPick():CadPick|null {
  return useContext(CadPickContext);
}
