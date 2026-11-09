import {describe,expect,it} from 'vitest';
import {keepOverlapOpen,distanceFromPopup} from './overlap-proximity';

describe('ephemeral overlap picker pointer boundary',()=>{
  const origin={x:180,y:120};
  const popup={left:192,top:132,right:420,bottom:250};

  it('allows travel from the initial click into the popup without dismissal',()=>{
    expect(keepOverlapOpen({x:180,y:120},origin,popup)).toBe(true);
    expect(keepOverlapOpen({x:187,y:126},origin,popup)).toBe(true);
    expect(keepOverlapOpen({x:210,y:150},origin,popup)).toBe(true);
    expect(keepOverlapOpen({x:412,y:240},origin,popup)).toBe(true);
  });
  it('tolerates small movements away from an item but closes when far away',()=>{
    expect(keepOverlapOpen({x:445,y:258},origin,popup)).toBe(true);
    expect(keepOverlapOpen({x:515,y:180},origin,popup)).toBe(false);
    expect(keepOverlapOpen({x:300,y:365},origin,popup)).toBe(false);
    expect(keepOverlapOpen({x:4,y:3},origin,popup)).toBe(false);
  });
  it('measures true diagonal distance, not a giant rectangular dismissal box',()=>{
    expect(distanceFromPopup({x:450,y:280},popup)).toBeCloseTo(Math.hypot(30,30));
    expect(keepOverlapOpen({x:493,y:323},origin,popup)).toBe(false);
  });
  it('supports a popup clamped to the other side of the click near a screen edge',()=>{
    const edgePopup={left:580,right:790,top:400,bottom:525};
    const edgeOrigin={x:795,y:522};
    expect(keepOverlapOpen({x:785,y:515},edgeOrigin,edgePopup)).toBe(true);
    expect(keepOverlapOpen({x:620,y:450},edgeOrigin,edgePopup)).toBe(true);
    expect(keepOverlapOpen({x:425,y:375},edgeOrigin,edgePopup)).toBe(false);
  });
});
