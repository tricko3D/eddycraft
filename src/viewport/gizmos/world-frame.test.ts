import {describe,expect,it} from 'vitest';
import type {BoardInstance} from '../../domain/document';
import {worldGizmoLayout,groupGizmoLayout} from './world-frame';
import type {GizmoLayout} from '../component-gizmo-layout';
const layout:GizmoLayout={center:[1,2,3],base:[1,0,3],top:[1,5,3],radius:7};
const board=(rotationQuarterTurns:0|1|2|3):BoardInstance=>({
  id:'B',name:'Board 2',definition:{rows:15,columns:10,pitchMm:2.54,thicknessMm:1.6,
    holeRadiusMm:.5,padOuterRadiusMm:1,edgeTabs:false,label:'Test',id:'test'},
  positionMm:[20,40],rotationQuarterTurns,
});
describe('world-space gizmo contract',()=>{
  it('translates correctly onto a relocated board',()=>{
    const pose=worldGizmoLayout(board(0),layout);
    expect(pose.center).toEqual([21,2,43]);
    expect(pose.base).toEqual([21,0,43]);
  });
  it('orients around a 90° joined board without rotating the gizmo axes',()=>{
    const pose=worldGizmoLayout(board(1),layout);
    // The exact planar transform is owned by boardToWorldXZ.
    expect(pose.center[1]).toBe(2);
    expect(Math.hypot(pose.center[0]-20,pose.center[2]-40))
      .toBeCloseTo(Math.hypot(1,3));
  });
  it('keeps a fixed-size group control regardless of spread or count',()=>{
    for(const count of [2,3,12]){
      const items=Array.from({length:count},(_,i)=>({
        ...layout,center:[i*35,2,i*13] as [number,number,number],
      }));
      const result=groupGizmoLayout(items);
      expect(result?.radius).toBe(8);
      expect(result?.center[0]).toBeCloseTo((count-1)*35/2);
    }
  });
});
