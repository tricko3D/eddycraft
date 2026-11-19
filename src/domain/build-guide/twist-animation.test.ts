import {describe,expect,it} from 'vitest';
import type {PhysicalWire} from '../../wiring/model/wire';
import {twistFocusPoints,TWIST_PREVIEW_OFFSET_Y_MM} from './twist-animation';

const left:PhysicalWire={
  id:'left',diameterMm:.54,
  start:{boardId:'board-primary',face:'bottom',hole:{column:2,row:3}},
  end:{kind:'connected',anchor:{boardId:'board-primary',face:'bottom',hole:{column:7,row:3}}},
  points:[[0,-1.66,0],[0,-3.66,0],[15,-3.66,0],[15,-1.66,0]],
};
const right:PhysicalWire={
  id:'right',diameterMm:.54,
  start:{boardId:'board-primary',face:'bottom',hole:{column:5,row:3}},
  end:{kind:'connected',anchor:left.start},
  points:[[0,-1.66,15],[0,-3.66,15],[0,-3.66,0],[0,-1.66,0]],
};

describe('twist bundle close-up framing',()=>{
  it('includes prepared insulated runs at both ends of the shared joint',()=>{
    const points=twistFocusPoints([left,right],left.start);
    expect(points).toHaveLength(6);
    expect(points[0]).toEqual([0,-1.66+TWIST_PREVIEW_OFFSET_Y_MM,0]);
    expect(points[2]).toEqual([10,-3.66+TWIST_PREVIEW_OFFSET_Y_MM,0]);
    expect(points[3]).toEqual([0,-1.66+TWIST_PREVIEW_OFFSET_Y_MM,0]);
    expect(points[5]).toEqual([0,-3.66+TWIST_PREVIEW_OFFSET_Y_MM,10]);
  });
  it('excludes wires at unrelated joints or board faces',()=>{
    const other:PhysicalWire={...left,id:'other',start:{...left.start,face:'top'},end:{kind:'open'}};
    expect(twistFocusPoints([other],left.start)).toEqual([]);
  });
});
