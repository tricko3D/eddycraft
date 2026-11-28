import {describe,expect,it} from 'vitest';
import {LineGeometry} from 'three/examples/jsm/lines/LineGeometry.js';
import {footprintOutlineSegmentPoints} from './footprint-outline-segments';

/** Segment endpoints the former per-outline `Line2` drew for one polyline. */
function polylineSegments(points:[number,number,number][]):number[] {
  const geometry=new LineGeometry();
  geometry.setPositions(points.flat());
  const start=geometry.attributes.instanceStart,end=geometry.attributes.instanceEnd;
  const out:number[]=[];
  for(let i=0;i<start.count;i++)
    out.push(start.getX(i),start.getY(i),start.getZ(i),end.getX(i),end.getY(i),end.getZ(i));
  return out;
}

describe('merged footprint outline segments',()=>{
  const outlines=[
    {points:[[0,0],[2,0],[2,1],[0,1],[0,0]] as [number,number][],widthMm:.12},
    {points:[[5,5],[6,7]] as [number,number][],widthMm:.15},
  ];

  it('draws exactly the segments the separate polyline lines drew',()=>{
    const y=-1.6;
    const merged=footprintOutlineSegmentPoints(outlines,y).flat();
    const legacy=outlines.flatMap(outline=>
      polylineSegments(outline.points.map(([x,z])=>[x,y,z])));
    expect(merged.length).toBe(legacy.length);
    merged.forEach((value,i)=>expect(value).toBeCloseTo(legacy[i],5));
  });

  it('never bridges two separate outlines with a connecting segment',()=>{
    const pairs=footprintOutlineSegmentPoints(outlines,0);
    expect(pairs).toHaveLength(2*(4+1));
    expect(pairs[7]).toEqual([0,0,0]);
    expect(pairs[8]).toEqual([5,0,5]);
  });

  it('ignores single-point outlines, which produced no segment before either',()=>{
    expect(footprintOutlineSegmentPoints([{points:[[1,1]],widthMm:.1}],0)).toEqual([]);
  });
});
