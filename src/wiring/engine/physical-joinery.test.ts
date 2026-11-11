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


describe('Pad-plane bridge clearance',()=>{
  it('allows an ordinary first-level wire above a bridge while rejecting contact at the pad plane',()=>{
    const project=createDocument(),board=assemblyBoards(project)[0];
    const start:WireAnchor={boardId:board.id,face:'bottom',hole:{column:5,row:5}};
    const end:WireAnchor={...start,hole:{column:6,row:5}};
    const [x,,z]=boardHoleWorld(board,start.hole);
    const y=-board.definition.thicknessMm-.06;
    const bridge:PhysicalWire={id:'bridge',diameterMm:.54,start,end:{kind:'connected',anchor:end},
      solderBridgeStart:start,points:[[x,y,z],[x+board.definition.pitchMm,y,z]]};
    const crossing:PhysicalWire={id:'crossing',diameterMm:.54,
      start:{...start,hole:{column:10,row:10}},end:{kind:'open'},
      points:[[x+1,y-.39,z-2],[x+1,y-.39,z+2]]};
    expect(validateWireProposal(project,bridge,[crossing])).toEqual([]);
    expect(validateWireProposal(project,crossing,[bridge]).filter(e=>e.code==='other-wire')).toEqual([]);
    const touching={...crossing,points:crossing.points.map(p=>[p[0],y,p[2]] as [number,number,number])};
    expect(validateWireProposal(project,bridge,[touching]).some(e=>e.code==='other-wire')).toBe(true);
  });
});

describe('User supplied manual correction',()=>{
  it('uses a pad bridge to leave both neighbouring cables in their generated positions',async()=>{
    const {default:fixture}=await import('../../../benchmarks/botty-fisher/manual-bridge-case.json');
    const project={...createDocument(),board:fixture.board,
      boardInstances:fixture.boardInstances,wires:fixture.neighbours} as unknown as ReturnType<typeof createDocument>;
    const manual=fixture.manualWire as unknown as PhysicalWire;
    const start=manual.start;
    const next={...start,hole:{...start.hole,column:start.hole.column+1}};
    const a=manual.points[0],b:[number,number,number]=[a[0]+project.board.pitchMm,a[1],a[2]];
    const bridge:PhysicalWire={id:'underpass',diameterMm:.54,start,
      end:{kind:'connected',anchor:next},solderBridgeStart:start,points:[a,b]};
    const wire:PhysicalWire={...manual,start:next,
      points:[b,[b[0],manual.points[1][1],b[2]],...manual.points.slice(3)]};
    expect(validateWireProposal(project,bridge,project.wires)).toEqual([]);
    expect(validateWireProposal(project,wire,[...project.wires,bridge])).toEqual([]);
    expect(project.wires).toEqual(fixture.neighbours);
  });
});
