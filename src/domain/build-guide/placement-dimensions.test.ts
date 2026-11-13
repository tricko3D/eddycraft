import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition} from '../document';
import {placementDimensions} from './placement-dimensions';

describe('placement dimensions',()=>{
  const initial=assemblyBoards(createDocument())[0];
  const board={...initial,definition:{...initial.definition,columns:11,rows:21,pitchMm:2,
    outlineWidthMm:24,outlineDepthMm:48}};

  it('measures the shortest perpendicular distance to the actual board edge',()=>{
    const hole={column:9,row:10};
    const [x,,z]=holePosition(board.definition,hole);
    const top=placementDimensions(board,hole);
    expect(top.target).toEqual([x,0.08,z]);
    expect(top.axes[0]).toMatchObject({axis:'x',dotSide:false,from:[12,0.08,z],mm:4,pitches:1});
    expect(top.axes[1]).toMatchObject({axis:'z',dotSide:true,from:[x,0.08,-24],mm:24,pitches:10});
  });

  it('measures the component outline when the anchor is on the opposite end of the part',()=>{
    const anchor={column:7,row:10};
    const outline={left:-5,right:5,top:-21,bottom:1};
    const layout=placementDimensions(board,outline);
    expect(placementDimensions(board,anchor).axes[0].axis).toBe('x');
    expect(layout.target).toBeUndefined();
    expect(layout.axes[0]).toMatchObject({axis:'z',from:[0,0.08,-24],to:[0,0.08,-21],mm:3});
    expect(layout.axes[1]).toMatchObject({axis:'x',dotSide:true,from:[-12,0.08,-10],to:[-5,0.08,-10],mm:7});
    expect(layout.axes.every(axis=>axis.pitches===undefined)).toBe(true);
  });

  it('chooses the corner pin nearest the outline-selected edge and the dot-side edge',()=>{
    const outline={left:-5,right:5,top:-21,bottom:1};
    const pins=[
      {hole:{column:7,row:10},padNumber:'1'},
      {hole:{column:7,row:1},padNumber:'4'},
      {hole:{column:3,row:1},padNumber:'5'},
      {hole:{column:3,row:10},padNumber:'8'},
    ];
    const layout=placementDimensions(board,outline,false,pins);
    expect(layout.padNumber).toBe('5');
    expect(layout.target).toEqual([-4,0.08,-18]);
    expect(layout.axes).toMatchObject([
      {axis:'z',from:[-4,0.08,-24],to:layout.target,mm:6,pitches:1},
      {axis:'x',from:[-12,0.08,-18],to:layout.target,mm:8,pitches:3},
    ]);
  });

  it('uses the nearer pin on a tied row while keeping the opposite dot-side arrow',()=>{
    const outline={left:-9,right:3,top:-22,bottom:1};
    const pins=[
      {hole:{column:6,row:1},padNumber:'19'},
      {hole:{column:1,row:1},padNumber:'20'},
    ];
    const rotated={...board,rotationQuarterTurns:2 as const};
    const layout=placementDimensions(rotated,outline,false,pins);
    expect(layout.padNumber).toBe('20');
    expect(layout.axes).toMatchObject([
      {axis:'z',from:[-8,0.08,-24],to:[-8,0.08,-18],mm:6,pitches:1},
      {axis:'x',dotSide:true,from:[12,0.08,-18],to:[-8,0.08,-18],mm:20,pitches:9},
    ]);
  });

  it('keeps the second measurement perpendicular and dot-facing after board rotation',()=>{
    const rotated={...board,rotationQuarterTurns:2 as const};
    const layout=placementDimensions(rotated,{column:5,row:0},true);
    const y=-board.definition.thicknessMm-0.08;
    expect(layout.axes[0]).toMatchObject({axis:'z',dotSide:false,from:[0,y,-24],mm:4,pitches:0});
    expect(layout.axes[1]).toMatchObject({axis:'x',dotSide:true,from:[12,y,-20],mm:12,pitches:5});
  });

  it('prefers a dot-facing edge when distances are tied',()=>{
    const layout=placementDimensions(board,{column:5,row:10});
    expect(layout.axes[0]).toMatchObject({axis:'x',dotSide:true,side:-1,mm:12});
  });
});
