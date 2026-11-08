import {describe,expect,it} from 'vitest';
import {alignJoinedBoard,createAdditionalBoard} from './board-assembly';
import {PERFBOARD_PRESETS} from './perfboard-library';
import {createDocument, isProjectDocument, type BoardDefinition, type WirePath} from './document';
import {boardHoleWorld} from './geometry/board-frames';
import {dragWireRoute,isPhysicalWireEdit,routeThroughHoles} from './route-drag';
import {solderedBoardSites} from './solder';

function scene() {
  const project=createDocument();
  const def:BoardDefinition={...project.board,columns:5,rows:5,id:'test-small',
    outlineWidthMm:undefined,outlineDepthMm:undefined};
  project.board=def;
  project.boardInstances=[
    {id:'board-primary',name:'Main',definition:def,positionMm:[0,0],rotationQuarterTurns:0},
    {id:'board-2',name:'Secondary',definition:def,positionMm:[30.48,0],rotationQuarterTurns:1},
  ];
  return project;
}
function originWire():WirePath {
  return {id:'wire-1',netId:null,diameterMm:0.54,heading:[1,0],
    start:{kind:'boardHole',boardId:'board-primary',hole:{column:2,row:2}},
    end:{kind:'open'},points:[[0,0.06,0],[0,1.08,0]]};
}
describe('assembly-world wire ownership',()=>{
  it('transforms rotated board hole coordinates and validates board ownership',()=>{
    const p=scene();
    const secondary=p.boardInstances![1];
    expect(boardHoleWorld(secondary,{column:3,row:2})).toEqual([30.48,0,-2.54]);
    const wire={...originWire(),start:{kind:'boardHole' as const,boardId:'board-2',hole:{column:3,row:2}}};
    p.wires=[wire];
    expect(isProjectDocument(p)).toBe(true);
    p.wires=[{...wire,start:{...wire.start,boardId:'does-not-exist'}}];
    expect(isProjectDocument(p)).toBe(false);
  });
  it('routes over both boards then makes a soldered transition on the other board',()=>{
    const p=scene();
    const initial=originWire();
    const across=dragWireRoute(initial,[1,0,0],12,p);
    expect(across?.points.at(-1)).toEqual([30.48,1.08,0]);
    const through=across&&dragWireRoute(across,[0,-1,0],6,p);
    expect(through?.throughHoles).toEqual([{
      id:'wire-1:through:board-2:2:2:bottom',kind:'solderedThroughHole',
      boardId:'board-2',hole:{column:2,row:2},side:'bottom',
    }]);
    expect(through&&solderedBoardSites(p,through).map(site=>site.board.id))
      .toEqual(['board-primary','board-2']);
    expect(through&&routeThroughHoles(through,p)).toHaveLength(1);
  });
  it('validates the immutable wire start and physical route before commit',()=>{
    const p=scene();
    const initial=originWire();
    const candidate=dragWireRoute(initial,[1,0,0],12,p);
    expect(candidate&&isPhysicalWireEdit(initial,candidate,p)).toBe(true);
    expect(isPhysicalWireEdit(initial,initial,p)).toBe(false);
    expect(isPhysicalWireEdit(initial,{...initial,
      start:{...initial.start,boardId:'board-2'},
      points:[[0,0.06,0],[0,1.62,0]]},p)).toBe(false);
    expect(isPhysicalWireEdit(initial,{...initial,netId:'different',
      points:[[0,0.06,0],[0,1.62,0]]},p)).toBe(false);
    expect(isPhysicalWireEdit(initial,{...initial,points:[
      [0,0.06,0],[0,1.08,0],[30.48,1.08,1.27],[30.48,-2.16,1.27],
    ]},p)).toBe(false);
    expect(isPhysicalWireEdit(initial,{...initial,points:[
      [0,0.06,0],[NaN,1.08,0],
    ]},p)).toBe(false);
  });
  it('compensates the solder-finger margin between joined board hole grids',()=>{
    const p=createDocument();
    const first=p.boardInstances![0];
    const second=createAdditionalBoard(p,{...PERFBOARD_PRESETS[1],edgeTabs:true});
    p.boardInstances=alignJoinedBoard([first,second],first.id,'east',second.id,'west')!;
    const sourceHole={column:first.definition.columns-1,
      row:Math.floor((first.definition.rows-1)/2)};
    const destHole={column:0,row:Math.floor((second.definition.rows-1)/2)};
    const [sx,,sz]=boardHoleWorld(p.boardInstances[0],sourceHole);
    const [dx,,dz]=boardHoleWorld(p.boardInstances[1],destHole);
    expect(sz).toBeCloseTo(dz);
    const wire:WirePath={...originWire(),
      start:{kind:'boardHole',hole:sourceHole},
      points:[[sx,0.06,sz],[sx,1.08,sz]]};
    const steps=Math.round((dx-sx)/first.definition.pitchMm);
    const across=dragWireRoute(wire,[1,0,0],steps,p);
    expect(across?.points.at(-1)?.[0]).toBeCloseTo(dx,5);
    expect(across?.points.at(-1)?.[2]).toBeCloseTo(dz,5);
    // A partial route ending on the copper finger margin must still align
    // with the other board when extended one further pitch.
    const partial=dragWireRoute(wire,[1,0,0],steps-1,p);
    const next=partial&&dragWireRoute(partial,[1,0,0],1,p);
    expect(next?.points.at(-1)?.[0]).toBeCloseTo(dx,5);
    expect(next?.points.at(-1)?.[2]).toBeCloseTo(dz,5);
    const through=across&&dragWireRoute(across,[0,-1,0],6,p);
    expect(through?.throughHoles?.[0]?.boardId).toBe(second.id);
    expect(through?.throughHoles?.[0]?.hole).toEqual(destHole);
  });
  it('does not permit crossing a rotated board away from a drilled hole',()=>{
    const p=scene();
    const offsetWire:WirePath={...originWire(),
      points:[[0,0.06,0],[30.48,1.08,1.27]]};
    expect(dragWireRoute(offsetWire,[0,-1,0],6,p)).toBeNull();
  });
});
