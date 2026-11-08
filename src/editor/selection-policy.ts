import type {ComponentPlacement} from '../domain/document';

/** A transform is atomic: any locked or unplaced member blocks the whole
 * selection. A partial selection is never silently moved. */
export function canMoveSelection(ids:readonly string[],
  placements:readonly ComponentPlacement[]):boolean {
  if(ids.length===0)return false;
  const byId=new Map(placements.map(placement=>[placement.componentId,placement]));
  return ids.every(id=>{const placement=byId.get(id);
    return placement!==undefined&&!placement.locked;});
}
