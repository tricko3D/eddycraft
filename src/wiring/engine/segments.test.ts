import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {validateWireProposal} from './collisions';
import {displaceSegment} from './segments';

const project=createDocument();
const board=assemblyBoards(project)[0];
const startHole={column:5,row:5};
const endHole={column:8,row:5};
const [x0,,z0]=boardHoleWorld(board,startHole);
const [x1,,z1]=boardHoleWorld(board,endHole);
const height=2;
const pitch=board.definition.pitchMm;
const straight:PhysicalWire={
  id:'straight',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:startHole},
  end:{kind:'connected',anchor:{boardId:board.id,face:'top',hole:endHole}},
  points:[[x0,.06,z0],[x0,height,z0],[x1,height,z1],[x1,.06,z1]],
};

describe('straight wire segment perpendicular drag',()=>{
  for(const direction of [-1,1]){
    it(`creates elevated side elbows for a ${direction<0?'left':'right'} drag without moving pads`,()=>{
      const moved=displaceSegment(straight,1,[0,0,direction*pitch],[]);
      expect(moved).not.toBeNull();
      expect(moved!.points).toEqual([
        straight.points[0],
        straight.points[1],
        [x0,height,z0+direction*pitch],
        [x1,height,z1+direction*pitch],
        straight.points[2],
        straight.points[3],
      ]);
      expect(moved!.start).toEqual(straight.start);
      expect(moved!.end).toEqual(straight.end);
      expect(validateWireProposal(project,moved!,[])).toEqual([]);
    });
  }
  it('can restore a displaced straight section without leaving redundant elbows',()=>{
    const moved=displaceSegment(straight,1,[0,0,pitch],[])!;
    const restored=displaceSegment(moved,2,[0,0,-pitch],[]);
    expect(restored?.points).toEqual(straight.points);
    expect(validateWireProposal(project,restored!,[])).toEqual([]);
  });
  it('moves the final segment when its tip is open, without inventing a fixed trailing elbow',()=>{
    const open:PhysicalWire={...straight,end:{kind:'open'}};
    const moved=displaceSegment(open,2,[0,0,pitch],[]);
    expect(moved).not.toBeNull();
    expect(moved!.points).toEqual([
      straight.points[0],
      straight.points[1],
      straight.points[2],
      [x1,height,z1+pitch],
      [x1,.06,z1+pitch],
    ]);
    expect(moved!.start).toEqual(open.start);
    expect(moved!.end).toEqual({kind:'open'});
    expect(validateWireProposal(project,moved!,[])).toEqual([]);
  });
  it('keeps the final segment immovable when its endpoint is connected',()=>{
    expect(displaceSegment(straight,2,[0,0,pitch],[])).toBeNull();
  });
  it('still raises a straight run by extending its two vertical leads',()=>{
    const raised=displaceSegment(straight,1,[0,.66,0],[]);
    expect(raised?.points).toEqual([
      straight.points[0],[x0,height+.66,z0],
      [x1,height+.66,z1],straight.points[3],
    ]);
    expect(validateWireProposal(project,raised!,[])).toEqual([]);
  });
});
