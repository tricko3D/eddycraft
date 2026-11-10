import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {displaceSegment,displaceSegmentGroup,displaceVertices} from './segments';
import {remapMovedSegmentSelection,remapMovedVertices} from './segment-selection';

const project=createDocument(),board=assemblyBoards(project)[0];
const [ax,,az]=boardHoleWorld(board,{column:5,row:5});
const [bx,,bz]=boardHoleWorld(board,{column:9,row:5});
const wire:PhysicalWire={
  id:'selected',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'connected',anchor:{
    boardId:board.id,face:'top',hole:{column:9,row:5},
  }},
  points:[[ax,.06,az],[ax,3,az],[bx,3,bz],[bx,.06,bz]],
};

describe('selection follows actual conductor geometry',()=>{
  it('tracks the translated section when boundary elbows are inserted',()=>{
    const delta:[number,number,number]=[0,0,board.definition.pitchMm];
    const moved=displaceSegment(wire,1,delta,[])!;
    expect(remapMovedSegmentSelection(wire,moved,[1],delta)).toEqual([2]);
    expect(remapMovedSegmentSelection(wire,moved,[0,1],delta)).toEqual([0,2]);
  });
  it('tracks actual bend vertices after a valid corner movement',()=>{
    const delta:[number,number,number]=[0,0,board.definition.pitchMm];
    const moved=displaceVertices(wire,[1],delta);
    expect(moved).not.toBeNull();
    const mapped=remapMovedVertices(wire,moved!,[1],delta);
    expect(mapped).toHaveLength(1);
    expect(moved!.points[mapped[0]][2]).toBeCloseTo(az+delta[2]);
    expect(moved!.points.at(-1)).toEqual(wire.points.at(-1));
  });
  it('keeps selected segments mapped through a grouped translation',()=>{
    const shifted=displaceSegmentGroup(wire,[1,2],[0,.66,0],[]);
    // The final section is anchored, so a group containing it must be rejected.
    expect(shifted).toBeNull();
    const second:PhysicalWire={...wire,end:{kind:'open'}};
    const moved=displaceSegmentGroup(second,[1,2],[0,.66,0],[])!;
    expect(remapMovedSegmentSelection(second,moved,[1,2],[0,.66,0]).length)
      .toBeGreaterThan(0);
  });
});
