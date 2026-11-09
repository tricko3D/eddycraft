import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {displaceVertices} from './segments';
import {validatePhysicalProposal} from './routing';

const project=createDocument();
const board=assemblyBoards(project)[0];
const [ax,,az]=boardHoleWorld(board,{column:5,row:5});
const [bx,,bz]=boardHoleWorld(board,{column:8,row:5});
const wire:PhysicalWire={
  id:'corner',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'connected',anchor:{
    boardId:board.id,face:'top',hole:{column:8,row:5},
  }},
  points:[[ax,.06,az],[ax,3,az],[bx,3,bz],[bx,.06,bz]],
};

describe('physical bend vertex editing',()=>{
  it('moves a corner sideways while preserving both anchored endpoints',()=>{
    const moved=displaceVertices(wire,[1],[0,0,board.definition.pitchMm]);
    expect(moved).not.toBeNull();
    expect(moved!.points[0]).toEqual(wire.points[0]);
    expect(moved!.points.at(-1)).toEqual(wire.points.at(-1));
    expect(moved!.points.some(p=>Math.abs(p[2]-az-board.definition.pitchMm)<.01))
      .toBe(true);
    expect(validatePhysicalProposal(project,moved!,[])).toBeNull();
  });
  it('moves two selected vertices as one and inserts only boundary elbows',()=>{
    const moved=displaceVertices(wire,[1,2],[0,0,board.definition.pitchMm]);
    expect(moved).not.toBeNull();
    expect(moved!.points.length).toBeGreaterThan(wire.points.length);
    expect(validatePhysicalProposal(project,moved!,[])).toBeNull();
  });
  it('moves a corner vertically without moving its soldered hole',()=>{
    const moved=displaceVertices(wire,[1],[0,.66,0]);
    expect(moved).not.toBeNull();
    expect(moved!.points[0]).toEqual(wire.points[0]);
    expect(moved!.points.at(-1)).toEqual(wire.points.at(-1));
    expect(validatePhysicalProposal(project,moved!,[])).toBeNull();
  });
  it('refuses anchored endpoint motion',()=>{
    expect(displaceVertices(wire,[0],[0,.66,0])).toBeNull();
    expect(displaceVertices(wire,[wire.points.length-1],[0,.66,0]))
      .toBeNull();
  });
});
