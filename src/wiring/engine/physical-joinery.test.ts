import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import {analyzeElectrical} from '../../domain/electrical';
import {validateWireProposal} from './collisions';
import type {PhysicalWire,WireAnchor} from '../model/wire';

describe('Physical perfboard joinery',()=>{
  it('connects a five-pad solder cross using four cardinal bridges',()=>{
    const project=createDocument();
    const board=assemblyBoards(project)[0];
    const anchor=(column:number,row:number):WireAnchor=>({
      boardId:board.id,hole:{column,row},face:'bottom',
    });
    const position=(a:WireAnchor):[number,number,number]=>{
      const [x,,z]=boardHoleWorld(board,a.hole);
      return [x,-board.definition.thicknessMm-.06,z];
    };
    const centre=anchor(5,5);
    const neighbours=[anchor(4,5),anchor(6,5),anchor(5,4),anchor(5,6)];
    for(const [i,neighbour] of neighbours.entries()){
      const wire:PhysicalWire={id:'bridge-'+i,diameterMm:.54,
        points:[position(neighbour),position(centre)],start:neighbour,
        end:{kind:'connected',anchor:centre},solderBridgeStart:neighbour};
      expect(validateWireProposal(project,wire,project.wires)).toEqual([]);
      project.wires.push(wire);
    }
    const groups=analyzeElectrical(project).groups;
    expect(new Set(project.wires.map(w=>groups['wire:'+w.id])).size).toBe(1);
    const extra:PhysicalWire={id:'fifth',diameterMm:.54,
      start:anchor(3,5),end:{kind:'connected',anchor:centre},
      points:[position(anchor(3,5)),position(centre)]};
    expect(validateWireProposal(project,extra,project.wires)
      .some(f=>f.code==='joint-capacity')).toBe(true);
  });
  it('rejects diagonally bridged pads',()=>{
    const project=createDocument();
    const board=assemblyBoards(project)[0];
    const a:WireAnchor={boardId:board.id,hole:{column:4,row:4},face:'bottom'};
    const b:WireAnchor={boardId:board.id,hole:{column:5,row:5},face:'bottom'};
    const point=(anchor:WireAnchor):[number,number,number]=>{
      const [x,,z]=boardHoleWorld(board,anchor.hole);
      return [x,-board.definition.thicknessMm-.06,z];
    };
    const wire:PhysicalWire={id:'diagonal',diameterMm:.54,
      start:a,end:{kind:'connected',anchor:b},solderBridgeStart:a,
      points:[point(a),point(b)]};
    expect(validateWireProposal(project,wire,[]).some(f=>
      f.code==='substrate'||f.code==='diagonal')).toBe(true);
  });
});
