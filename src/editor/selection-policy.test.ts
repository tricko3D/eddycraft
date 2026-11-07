import {describe,expect,it} from 'vitest';
import {canMoveSelection} from './selection-policy';
import type {ComponentPlacement} from '../domain/document';
const placements:ComponentPlacement[]=[
  {componentId:'A',boardId:'board-primary',anchorHole:{column:2,row:2},side:'top',rotationQuarterTurns:0},
  {componentId:'B',boardId:'board-primary',anchorHole:{column:3,row:2},side:'top',rotationQuarterTurns:0,locked:true},
];
describe('atomic selection precedence',()=>{
  it('permits fully movable selections',()=>expect(canMoveSelection(['A'],placements)).toBe(true));
  it('blocks mixed locked/unlocked groups',()=>{
    expect(canMoveSelection(['A','B'],placements)).toBe(false);
    expect(canMoveSelection(['B'],placements)).toBe(false);
  });
  it('blocks partial selections including unplaced components',()=>{
    expect(canMoveSelection(['A','C'],placements)).toBe(false);
    expect(canMoveSelection([],placements)).toBe(false);
  });
});
