import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition} from '../document';
import fullTarget from './fixtures/target-assembly.json';
import {isProjectDocument} from '../document';
import {deriveBuildSource} from './source';
import {placementExtent} from '../placement-validation';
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

  it('chooses the corner pin nearest both outline-selected edges',()=>{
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

  it('uses the nearer pin on a tied row and measures to that same side',()=>{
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
      {axis:'x',dotSide:false,from:[-12,0.08,-18],to:[-8,0.08,-18],mm:4,pitches:1},
    ]);
  });

  it('measures U1 pin 20 to both nearby edges in the routed target',()=>{
    const project: unknown = fullTarget;
    if (!isProjectDocument(project)) throw new Error('Invalid routed target fixture');
    const part = deriveBuildSource(project).components.find(item=>item.component?.reference==='U1');
    if (!part?.board || !part.footprint) throw new Error('Missing U1 placement geometry');
    const outline = placementExtent(part.board.definition,part.placement,part.footprint);
    const pins = part.leads.map(lead=>({hole:lead.attachment.hole,padNumber:lead.padNumber}));
    const layout = placementDimensions(part.board,outline,false,pins);
    expect(layout.padNumber).toBe('20');
    expect(layout.axes.map(axis=>axis.pitches).sort((a,b)=>a!-b!)).toEqual([7,9]);
    const distances = layout.axes.map(axis=>axis.mm).sort((a,b)=>a-b);
    expect(distances[0]).toBeCloseTo(24.6);
    expect(distances[1]).toBeCloseTo(29.28);
    expect(layout.axes.every(axis=>axis.to===layout.target)).toBe(true);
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
