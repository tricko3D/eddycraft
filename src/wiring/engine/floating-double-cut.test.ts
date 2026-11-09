import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {resolveDoubleCut} from './cutting';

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

describe('two cuts on an open-ended wire',()=>{
  it('automatically discards the detached middle and far tail',()=>{
    const result=resolveDoubleCut(wire,cuts,'tail');
    expect(result).toHaveLength(1);
    expect(result?.[0].start).toEqual(wire.start);
    expect(result?.[0].end.kind).toBe('open');
    expect(result?.[0].points.at(-1)![0]).toBeLessThan(x6);
  });
  it('leaves both anchored outer sections on a connected wire',()=>{
    const connected:PhysicalWire={...wire,end:{kind:'connected',anchor:{
      boardId:board.id,face:'top',hole:{column:8,row:5},
    }},points:[...wire.points,[x8,.06,z]]};
    const result=resolveDoubleCut(connected,cuts,'tail');
    expect(result).toHaveLength(2);
    expect(result?.every(piece=>piece.end.kind==='open')).toBe(true);
    expect(result?.[1].start).toEqual(connected.end.kind==='connected'
      ?connected.end.anchor:undefined);
  });
});
