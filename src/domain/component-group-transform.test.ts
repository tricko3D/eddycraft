import {describe,expect,it} from 'vitest';
import {createDocument,holePosition,type ComponentPlacement} from './document';
import {placementWorldXZ,groupCenterXZ,transformComponentGroup} from './component-group-transform';

function setup(){
  const project=createDocument();
  const first:ComponentPlacement={componentId:'A',anchorHole:{column:8,row:8},
    side:'top',rotationQuarterTurns:0};
  const second:ComponentPlacement={componentId:'B',anchorHole:{column:10,row:8},
    side:'top',rotationQuarterTurns:0};
  return {project,originals:[first,second]};
}

describe('rigid group transforms',()=>{
  it('translates parts together, retaining relative separation and snapping both to holes',()=>{
    const {project,originals}=setup();
    const before=originals.map(p=>placementWorldXZ(project,p));
    const candidates=transformComponentGroup(project,originals,
      {kind:'translate',dx:project.board.pitchMm*2,dz:0});
    const after=candidates.map(p=>placementWorldXZ(project,p));
    expect(after[1][0]-after[0][0]).toBeCloseTo(before[1][0]-before[0][0]);
    expect(after[1][1]-after[0][1]).toBeCloseTo(before[1][1]-before[0][1]);
    expect(candidates.every(p=>p.freePositionMm===undefined)).toBe(true);
    expect(candidates.map(p=>p.anchorHole.column)).toEqual([10,12]);
  });
  it('rotates the rigid group about its common centroid, including individual orientations',()=>{
    const {project,originals}=setup();
    const center=groupCenterXZ(project,originals);
    const rotated=transformComponentGroup(project,originals,
      {kind:'rotate',quarterTurns:1});
    expect(groupCenterXZ(project,rotated)[0]).toBeCloseTo(center[0]);
    expect(groupCenterXZ(project,rotated)[1]).toBeCloseTo(center[1]);
    expect(rotated.every(p=>p.rotationQuarterTurns===1)).toBe(true);
    const a=placementWorldXZ(project,rotated[0]),b=placementWorldXZ(project,rotated[1]);
    expect(a[0]).toBeCloseTo(b[0]);
    expect(Math.abs(a[1]-b[1])).toBeCloseTo(2*project.board.pitchMm);
  });
  it('flips each part without changing group spacing or board ownership',()=>{
    const {project,originals}=setup();
    const flipped=transformComponentGroup(project,originals,{kind:'flip'});
    expect(flipped.every(p=>p.side==='bottom')).toBe(true);
    flipped.forEach((p,i)=>{
      expect(placementWorldXZ(project,p)).toEqual(placementWorldXZ(project,originals[i]));
      expect(p.boardId).toBeDefined();
    });
  });
  it('snaps the group as soon as any member is over a board without re-spacing off-board members',()=>{
    const {project,originals}=setup();
    // Shift both right until the second one is outside, first still near
    // a valid drilled hole. They must remain a rigid pair.
    const [lastX,,lastZ]=holePosition(project.board,{
      column:project.board.columns-2,row:8,
    });
    const [firstX,firstZ]=placementWorldXZ(project,originals[0]);
    const moved=transformComponentGroup(project,originals,
      {kind:'translate',dx:lastX-firstX,dz:lastZ-firstZ});
    const oldDist=Math.hypot(...[originals[1],originals[0]].map(()=>0));
    const p=moved.map(x=>placementWorldXZ(project,x));
    const q=originals.map(x=>placementWorldXZ(project,x));
    expect(Math.hypot(p[1][0]-p[0][0],p[1][1]-p[0][1]))
      .toBeCloseTo(Math.hypot(q[1][0]-q[0][0],q[1][1]-q[0][1]));
    expect(moved[0].freePositionMm).toBeUndefined();
    expect(moved[1].freePositionMm).toBeDefined();
    expect(oldDist).toBe(0);
  });
});
