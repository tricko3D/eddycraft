import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import {validatePhysicalProposal} from './routing';
import {projectSingleWireCut,snapSingleWireCut,resolveSingleCut} from './single-cut';

const project=createDocument();
const board=assemblyBoards(project)[0];
const [ax,,az]=boardHoleWorld(board,{column:5,row:5});
const [bx,,bz]=boardHoleWorld(board,{column:9,row:5});
const connected:PhysicalWire={
  id:'original',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'connected',anchor:{
    boardId:board.id,face:'top',hole:{column:9,row:5},
  }},
  points:[[ax,.06,az],[ax,2.2,az],[bx,2.2,bz],[bx,.06,bz]],
};

describe('single-plane wire cutting',()=>{
  it('cuts once anywhere between holes, leaving two independently anchored ends',()=>{
    const click:[number,number,number]=[(ax+bx)/2,2.2+.2,az];
    const cut=projectSingleWireCut(connected,1,click);
    expect(cut?.point[0]).toBeCloseTo((ax+bx)/2);
    expect(cut?.point[1]).toBeCloseTo(2.2);
    expect(cut?.point[2]).toBeCloseTo(az);
    const parts=resolveSingleCut(connected,cut!,'tail-new')!;
    expect(parts).toHaveLength(2);
    expect(parts[0].id).toBe(connected.id);
    expect(parts[0].start).toEqual(connected.start);
    expect(parts[1].start).toEqual(connected.end.kind==='connected'
      ?connected.end.anchor:undefined);
    expect(parts.every(p=>p.end.kind==='open')).toBe(true);
    expect(parts[1].points[0]).toEqual(connected.points.at(-1));
    expect(validatePhysicalProposal(project,parts[0],[parts[1]])).toBeNull();
    expect(validatePhysicalProposal(project,parts[1],[parts[0]])).toBeNull();
  });
  it('snaps the cut plane to the closest board-grid interval',()=>{
    const fromHole=bx-board.definition.pitchMm;
    const snapped=snapSingleWireCut(project,connected,1,[
      fromHole+.18,2.2,az,
    ]);
    expect(snapped).not.toBeNull();
    expect(snapped!.point[0]).toBeCloseTo(fromHole);
    expect(snapped!.point[1]).toBeCloseTo(2.2);
    expect(resolveSingleCut(connected,snapped!,'new-end')).toHaveLength(2);
  });
  it('snaps along a vertical lead instead of moving freely',()=>{
    const lower=snapSingleWireCut(project,connected,0,[ax,1.18,az]);
    const higher=snapSingleWireCut(project,connected,0,[ax,1.25,az]);
    expect(lower).not.toBeNull();
    expect(higher).not.toBeNull();
    expect(lower!.point[1]).toBeCloseTo(higher!.point[1]);
  });
  it('also splits a vertical lead, with the cut plane perpendicular to that lead',()=>{
    const cut=projectSingleWireCut(connected,0,[ax+.2,1.25,az])!;
    expect(cut.point[0]).toBeCloseTo(ax);
    expect(cut.point[1]).toBeCloseTo(1.25);
    expect(cut.point[2]).toBeCloseTo(az);
    const parts=resolveSingleCut(connected,cut,'second')!;
    expect(parts).toHaveLength(2);
    expect(parts[0].points.at(-1)![1]).toBeLessThan(1.25);
    expect(parts[1].points.at(-1)![1]).toBeGreaterThan(1.25);
  });
  it('keeps only the anchored section when cutting an unfinished wire',()=>{
    const open:PhysicalWire={...connected,end:{kind:'open'}};
    const cut=projectSingleWireCut(open,1,[(ax+bx)/2,2.2,az])!;
    const pieces=resolveSingleCut(open,cut,'floating-offcut')!;
    expect(pieces).toHaveLength(1);
    expect(pieces[0].start).toEqual(open.start);
    expect(pieces[0].end).toEqual({kind:'open'});
  });
  it('rejects a kerf too close to a vertex or a different wire identity',()=>{
    expect(projectSingleWireCut(connected,1,[ax+.01,2.2,az])).toBeNull();
    const cut=projectSingleWireCut(connected,1,[(ax+bx)/2,2.2,az])!;
    expect(resolveSingleCut(connected,{...cut,wireId:'someone-else'},'a')).toBeNull();
    expect(resolveSingleCut(connected,cut,connected.id)).toBeNull();
  });
});
