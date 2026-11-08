import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,type ProjectDocument,type WirePath} from './document';
import {boardHoleWorld} from './geometry/board-frames';
import {insertWireBend,removeWireBend,translateWireSegment,
  candidateWireJunctions,addSolderTap,wireJunctionsValid} from './wire-editing';

function testRoute():{project:ProjectDocument;wire:WirePath}{
  const project=createDocument();
  const board=assemblyBoards(project)[0];
  const [x,,z]=boardHoleWorld(board,{column:6,row:6});
  const wire:WirePath={
    id:'a',netId:null,diameterMm:.54,heading:[1,0],
    start:{kind:'boardHole',hole:{column:6,row:6}},end:{kind:'open'},
    points:[[x,.06,z],[x,3,z],[x+7.62,3,z],[x+7.62,4,z]],
  };
  project.wires=[wire];
  return {project,wire};
}
describe('Phase 5 document-derived wire editing',()=>{
  it('inserts and removes an arbitrary existing bend without changing the solder anchor',()=>{
    const {project,wire}=testRoute();
    const inserted=insertWireBend(project,wire,1)!;
    expect(inserted).not.toBeNull();
    expect(inserted.points).toHaveLength(5);
    expect(inserted.points[0]).toEqual(wire.points[0]);
    const removed=removeWireBend(project,inserted,2)!;
    expect(removed).not.toBeNull();
    expect(removed.points).toEqual(wire.points);
    expect(wire.points).toHaveLength(4);
  });
  it('moves a non-start segment and recomputes adjacent geometry without detaching anchors',()=>{
    const {project,wire}=testRoute();
    const changed=translateWireSegment(project,wire,2,[0,0,2.54]);
    expect(changed).not.toBeNull();
    expect(changed!.points[0]).toEqual(wire.points[0]);
    expect(changed!.points[1]).toEqual(wire.points[1]);
    expect(changed!.points[2][2]).toBeCloseTo(wire.points[2][2]+2.54);
    expect(changed!.points[3][2]).toBeCloseTo(wire.points[3][2]+2.54);
    expect(translateWireSegment(project,wire,0,[1,0,0])).toBeNull();
    expect(translateWireSegment(project,wire,2,[Infinity,0,0])).toBeNull();
  });
  it('finds candidate wire crossings but only joins them after solder is explicitly created',()=>{
    const {project,wire}=testRoute();
    const b:WirePath={
      ...wire,id:'b',
      start:{kind:'boardHole',hole:{column:7,row:6}},
      points:[[wire.points[0][0]+2.54,.06,wire.points[0][2]],
        [wire.points[0][0]+2.54,3,wire.points[0][2]],
        [wire.points[0][0]+2.54,3,wire.points[0][2]+2.54]],
      heading:[0,1],
    };
    project.wires=[wire,b];
    const crossing=candidateWireJunctions(project,'a')
      .find(j=>j.otherWireId==='b'&&j.pointMm[1]===3);
    expect(crossing).toBeDefined();
    const tap=addSolderTap(project,'a','b',crossing!.pointMm);
    expect(tap?.kind).toBe('solderedTap');
    project.junctions=[tap!];
    expect(wireJunctionsValid(project,wire)).toBe(true);
    const removed=removeWireBend(project,wire,2);
    expect(removed).not.toBeNull();
    expect(wireJunctionsValid(project,removed!)).toBe(false);
    expect(addSolderTap(project,'a','b',[999,3,999])).toBeNull();
  });
});
