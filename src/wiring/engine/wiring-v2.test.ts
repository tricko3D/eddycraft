import {describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {Vec3} from '../../domain/geometry';
import type {PhysicalWire} from '../model/wire';
import {anchorForHole,anchorPoint,connectToHole,joinOpenWireEnds,detachConnectedEnd,
  undersideUpDestination} from './connections';
import {validateConductorGeometry,validateBoardGeometry} from './collisions';
import {orthogonal,closestSegmentDistance} from './geometry';
import {signedElevationLevels} from './segments';
import {extrudeWire} from './routing';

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
  it('uses a validated elevated dogleg only after both one-bend routes are blocked',()=>{
    const source=origin(5,5);
    const target=anchorForHole(project,{row:8,column:8,side:'top'})!;
    const [x0,,z0]=boardHoleWorld(board,{row:5,column:5});
    const [x1,,z1]=boardHoleWorld(board,{row:8,column:8});
    const xm=(x0+x1)/2,zm=(z0+z1)/2;
    // One obstacle blocks the X-first L and another the Z-first L.
    // They remain away from either anchored end.
    const crossingX:PhysicalWire={...source,id:'blocking-x',
      points:[[xm,2,z0-1],[xm,2,z0+1]]};
    const crossingZ:PhysicalWire={...source,id:'blocking-z',
      points:[[x0-1,2,zm],[x0+1,2,zm]]};
    const proposal=connectToHole(project,source,target,[crossingX,crossingZ],'x');
    expect(proposal.route).not.toBeNull();
    const result=proposal.route!;
    expect(result.points.some(p=>p[1]>2)).toBe(true);
    expect(result.end).toEqual({kind:'connected',anchor:target});
    expect(validateConductorGeometry(result,[crossingX,crossingZ])).toEqual([]);
    expect(validateBoardGeometry(project,result)).toEqual([]);
    expect(result.points.every((p,i,all)=>i===0||orthogonal(all[i-1],p))).toBe(true);
  });
  it('connects the hole directly beneath a low open endpoint',()=>{
    const [x5,,z5]=boardHoleWorld(board,{row:5,column:5});
    const [x6]=boardHoleWorld(board,{row:5,column:6});
    const wire:PhysicalWire={...origin(),points:[
      [x5,.06,z5],[x5,3,z5],[x6,3,z5],[x6,.20,z5],
    ]};
    const hole=anchorForHole(project,{row:5,column:6,side:'top'})!;
    const found=connectToHole(project,wire,hole,[],'x');
    expect(found.reason).toBeUndefined();
    expect(found.route?.points.at(-1)).toEqual(anchorPoint(project,hole));
    expect(validateBoardGeometry(project,found.route!)).toEqual([]);
  });
  it('backtracks a low dangling lead to reach the adjacent board hole',()=>{
    const [x5,,z5]=boardHoleWorld(board,{row:5,column:5});
    const [x6]=boardHoleWorld(board,{row:5,column:6});
    const wire:PhysicalWire={...origin(),points:[
      [x5,.06,z5],[x5,3,z5],[x6,3,z5],[x6,.2,z5],
    ]};
    const destination=anchorForHole(project,{row:5,column:7,side:'top'})!;
    const found=connectToHole(project,wire,destination,[],'x');
    expect(found.route).not.toBeNull();
    expect(found.route?.end).toEqual({kind:'connected',anchor:destination});
    expect(found.route?.points).not.toContainEqual([x6,.2,z5]);
    expect(validateBoardGeometry(project,found.route!)).toEqual([]);
    expect(validateConductorGeometry(found.route!,[])).toEqual([]);
  });
  it('joins two open wire tips while retaining their two board anchors',()=>{
    const [x5,,z5]=boardHoleWorld(board,{row:5,column:5});
    const [x6]=boardHoleWorld(board,{row:5,column:6});
    const [x7]=boardHoleWorld(board,{row:5,column:7});
    const [x8]=boardHoleWorld(board,{row:5,column:8});
    const first:PhysicalWire={...origin(),points:[
      [x5,.06,z5],[x5,3,z5],[x6,3,z5],
    ]};
    const second:PhysicalWire={
      ...origin(5,8),id:'second',points:[
        [x8,.06,z5],[x8,3,z5],[x7,3,z5],
      ],
    };
    const joined=joinOpenWireEnds(project,first,second,[]);
    expect(joined.route).not.toBeNull();
    expect(joined.route?.start).toEqual(first.start);
    expect(joined.route?.end).toEqual({kind:'connected',anchor:second.start});
    expect(joined.route?.points.at(-1)).toEqual(second.points[0]);
    expect(validateBoardGeometry(project,joined.route!)).toEqual([]);
    expect(validateConductorGeometry(joined.route!,[])).toEqual([]);
  });
  it('refuses joining a wire to itself or a completed endpoint',()=>{
    const first=origin();
    expect(joinOpenWireEnds(project,first,first,[]).route).toBeNull();
    const completed:PhysicalWire={...origin(5,7),id:'second',
      end:{kind:'connected',anchor:first.start}};
    expect(joinOpenWireEnds(project,first,completed,[]).route).toBeNull();
  });
  it('never connects a wire to the opposite face through a drilled hole',()=>{
    const source=origin();
    const underside=anchorForHole(project,{row:5,column:5,side:'bottom'})!;
    expect(connectToHole(project,source,underside,[]).route).toBeNull();
    expect(connectToHole(project,source,underside,[]).reason)
      .toContain('one board face');
  });
  it('does not silently change wire gauge when joining two conductors',()=>{
    const first=origin(),second={...origin(5,8),id:'second',diameterMm:.75};
    expect(joinOpenWireEnds(project,first,second,[]).route).toBeNull();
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
  it('rejects a 180 degree retraced lead instead of treating it as a valid connection',()=>{
    const source=origin();
    const [x,,z]=source.points[0];
    const folded:PhysicalWire={...source,points:[
      [x,.06,z],[x,3,z],[x,.2,z],[x,1.5,z],
    ]};
    expect(validateConductorGeometry(folded,[])
      .some(error=>error.code==='self-contact')).toBe(true);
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

describe('drag-to-hole solder termination',()=>{
  it('terminates a top-face wire when dragging the tip down into a drilled hole',()=>{
    const source=origin(5,5);
    const [x,,z]=boardHoleWorld(board,{row:5,column:5});
    const [targetX]=boardHoleWorld(board,{row:5,column:8});
    const route:PhysicalWire={...source,points:[
      [x,.06,z],[x,3,z],[targetX,3,z],
    ]};
    const result=extrudeWire(project,route,[0,-1,0],7,[]);
    expect(result.error).toBeNull();
    expect(result.wire?.end).toEqual({kind:'connected',
      anchor:anchorForHole(project,{row:5,column:8,side:'top'})});
    expect(result.wire?.points.at(-1)).toEqual([
      targetX,.06,z,
    ]);
    expect(validateBoardGeometry(project,result.wire!)).toEqual([]);
  });
});
