import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {displaceSegmentGroup} from './segments';
import {validatePhysicalProposal} from './routing';

const project=createDocument();
const board=assemblyBoards(project)[0];
const [x0,,z0]=boardHoleWorld(board,{column:5,row:5});
const [xm]=boardHoleWorld(board,{column:7,row:5});
const [x1,,z1]=boardHoleWorld(board,{column:9,row:6});
const pitch=board.definition.pitchMm;
const wire:PhysicalWire={
  id:'group',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'connected',anchor:{
    boardId:board.id,face:'top',hole:{column:9,row:6},
  }},
  points:[
    [x0,.06,z0],[x0,3,z0],[xm,3,z0],
    [xm,3,z1],[x1,3,z1],[x1,.06,z1],
  ],
};
describe('group wire segments',()=>{
  it('moves adjacent sections as one shape while the two soldered ends stay anchored',()=>{
    const output=displaceSegmentGroup(wire,[1,2,3],[0,.66,0],[])!;
    expect(output).not.toBeNull();
    expect(output.points[0]).toEqual(wire.points[0]);
    expect(output.points.at(-1)).toEqual(wire.points.at(-1));
    expect(output.points[1][1]).toBeCloseTo(3.66);
    expect(output.points.at(-2)![1]).toBeCloseTo(3.66);
    expect(validatePhysicalProposal(project,output,[])).toBeNull();
  });
  it('reconstructs side elbows for a grouped sideways translation',()=>{
    const output=displaceSegmentGroup(wire,[1,2,3],[0,0,pitch],[])!;
    expect(output).not.toBeNull();
    expect(output.points.length).toBeGreaterThan(wire.points.length);
    expect(output.points[0]).toEqual(wire.points[0]);
    expect(output.points.at(-1)).toEqual(wire.points.at(-1));
    expect(validatePhysicalProposal(project,output,[])).toBeNull();
  });
  it('never drags the anchored starting or ending lead',()=>{
    expect(displaceSegmentGroup(wire,[0,1],[0,.66,0],[])).toBeNull();
    expect(displaceSegmentGroup(wire,[2,4],[0,.66,0],[])).toBeNull();
  });
});
