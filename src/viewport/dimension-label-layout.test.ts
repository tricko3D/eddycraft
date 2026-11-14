import {describe,expect,it} from 'vitest';
import {layoutDimensionLabels} from './dimension-label-layout';

describe('placement dimension screen labels',()=>{
  it('separates the pin and both distances when a low camera angle projects them together',()=>{
    const labels=[{x:250,y:100,width:50,height:18},{x:250,y:102,width:190,height:18},{x:251,y:103,width:200,height:18}];
    const result=layoutDimensionLabels(labels,600,300);
    for(let i=0;i<result.length;i++) for(let j=0;j<i;j++) {
      expect(Math.abs(result[i].y-result[j].y)).toBeGreaterThanOrEqual(23);
    }
    expect(layoutDimensionLabels(labels,600,300)).toEqual(result);
  });
  it('keeps a group readable at the top edge of the viewport',()=>{
    const result=layoutDimensionLabels(Array.from({length:3},()=>({x:0,y:0,width:180,height:18})),400,200);
    for(const label of result) {
      expect(label.x-label.width/2).toBeGreaterThanOrEqual(5);
      expect(label.y-label.height/2).toBeGreaterThanOrEqual(5);
    }
    expect(new Set(result.map(label=>label.y)).size).toBe(3);
  });
});
