import {describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {Vec3} from '../../domain/geometry';
import type {PhysicalWire} from '../model/wire';
import {anchorForHole,anchorPoint,connectToHole,detachConnectedEnd,
  undersideUpDestination} from './connections';
import {validateConductorGeometry,validateBoardGeometry} from './collisions';
import {orthogonal,closestSegmentDistance} from './geometry';
import {signedElevationLevels} from './segments';

const project=createDocument();
const board=assemblyBoards(project)[0];
function origin(row=5,column=5){
  const anchor=anchorForHole(project,{row,column,boardId:board.id,side:'top'})!;
  const [x,,z]=boardHoleWorld(board,{row,column});
  const wire:PhysicalWire={
    id:'w-1',diameterMm:.54,start:anchor,end:{kind:'open'},
    points:[[x,.06,z],[x,2,z]],
  };
  return wire;
}
describe('V2 pure wire geometry and connections',()=>{
  it('makes a valid board-specific attachment without inferring a KiCad net',()=>{
    const source=origin();
    expect(source.start.boardId).toBe(board.id);
    expect(anchorPoint(project,source.start)).toEqual(source.points[0]);
    expect('netId' in source).toBe(false);
  });
  it('clicks a distant hole using an orthogonal one-bend preference',()=>{
    const wire=origin();
    const destination=anchorForHole(project,{row:7,column:8,side:'top'})!;
    const found=connectToHole(project,wire,destination,[],'x');
    expect(found.reason).toBeUndefined();
    expect(found.route?.end).toEqual({kind:'connected',anchor:destination});
    expect(found.route!.points.every((point,i,points)=>
      i===0||orthogonal(points[i-1],point))).toBe(true);
    expect(found.route!.points.at(-1)).toEqual(anchorPoint(project,destination));
    expect(validateBoardGeometry(project,found.route!)).toEqual([]);
    expect(detachConnectedEnd(found.route!).end).toEqual({kind:'open'});
    expect(wire.end.kind).toBe('open');
  });
  it('rejects a duplicate conductor occupying the same physical space',()=>{
    const wire=origin();
    const other={...wire,id:'w-2'};
    expect(validateConductorGeometry(wire,[other]).some(f=>f.code==='other-wire')).toBe(true);
  });
  it('allows an elevated conductor crossing with real diameter clearance',()=>{
    const wire=origin();
    const a:Vec3=[-5,2,0],b:Vec3=[5,2,0];
    const c:Vec3=[0,3.3,-5],d:Vec3=[0,3.3,5];
    expect(closestSegmentDistance(a,b,c,d)).toBeCloseTo(1.3);
    expect(validateConductorGeometry({...wire,points:[a,b]},[
      {...wire,id:'w2',points:[c,d]}])).toEqual([]);
    expect(validateConductorGeometry({...wire,points:[a,b]},[
      {...wire,id:'w2',points:[[0,2.1,-5],[0,2.1,5]]}])
        .some(f=>f.code==='other-wire')).toBe(true);
  });
  it('detects nonadjacent self-contact and diagonal sections',()=>{
    const wire=origin();
    const bad:Vec3[]=[[0,2,0],[5,2,0],[5,2,5],[0,2,5],[0,2,0]];
    expect(validateConductorGeometry({...wire,points:bad},[])
      .some(error=>error.code==='self-contact')).toBe(true);
    expect(validateConductorGeometry({...wire,points:[[0,2,0],[2,2,2]]},[])
      .some(error=>error.code==='diagonal')).toBe(true);
  });
  it('blocks crossing solid board anywhere except a drilled hole',()=>{
    const start:Vec3=[.61,2,.35],end:Vec3=[.61,-2,.35];
    expect(validateBoardGeometry(project,{...origin(),points:[start,end]})
      .some(error=>error.code==='substrate')).toBe(true);
  });
  it('caps an underside upward push at the nearest physical hole',()=>{
    const a=anchorForHole(project,{row:5,column:5,side:'bottom'})!;
    const [x,,z]=boardHoleWorld(board,a.hole);
    const y=-board.definition.thicknessMm-2;
    const wire:PhysicalWire={...origin(),start:a,points:[[x,y,z],[x,y+1,z]]};
    const reached=undersideUpDestination(project,wire,0);
    expect(reached).toEqual(a);
    expect(undersideUpDestination(project,wire,y-.1)).toBeNull();
  });
  it('expresses elevation as signed levels',()=>{
    expect(signedElevationLevels(1.32,.54)).toBe(2);
    expect(signedElevationLevels(-1.32,.54)).toBe(-2);
    expect(signedElevationLevels(0,.54)).toBe(0);
  });
});
