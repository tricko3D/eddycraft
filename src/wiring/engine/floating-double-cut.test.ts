import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {canResolveDoubleCut,resolveDoubleCut} from './cutting';

const project=createDocument();
const board=assemblyBoards(project)[0];
const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
const [x8]=boardHoleWorld(board,{column:8,row:5});
const [x6]=boardHoleWorld(board,{column:6,row:5});
const [x7]=boardHoleWorld(board,{column:7,row:5});
const wire:PhysicalWire={
  id:'open',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'open'},
  points:[[x5,.06,z],[x5,3,z],[x8,3,z]],
};
const cuts={
  first:1,second:1,
  firstPoint:[x6,3,z] as const,secondPoint:[x7,3,z] as const,
  anchors:[
    {boardId:board.id,face:'top' as const,hole:{column:6,row:5}},
    {boardId:board.id,face:'top' as const,hole:{column:7,row:5}},
  ] as [typeof wire.start,typeof wire.start],
};

describe('floating middle from a double cut',()=>{
  it('allows Delete even when the original far end was open',()=>{
    expect(canResolveDoubleCut(project,wire,cuts,'delete-middle')).toBe(true);
    const result=resolveDoubleCut(project,wire,cuts,'delete-middle',['tail','middle']);
    expect(result).toHaveLength(1);
    expect(result?.[0].start).toEqual(wire.start);
    expect(result?.[0].end.kind).toBe('open');
  });
  it('allows Keep by connecting the floating middle to both selected holes',()=>{
    expect(canResolveDoubleCut(project,wire,cuts,'connect-middle')).toBe(true);
    const result=resolveDoubleCut(project,wire,cuts,'connect-middle',['tail','middle']);
    expect(result).toHaveLength(2);
    expect(result?.[1].start.hole).toEqual({column:6,row:5});
    expect(result?.[1].end).toEqual({kind:'connected',anchor:cuts.anchors[1]});
  });
});
