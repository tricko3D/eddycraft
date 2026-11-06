import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD, createDocument, holePosition,
  type ComponentPlacement, type PhysicalFootprint } from './document';
import { componentLeadAttachments, MAX_LEAD_BEND_MM } from './component-leads';
import { drilledHoles, validatePlacement } from './placement-validation';

const board=DEFAULT_BOARD;
const placement:ComponentPlacement={
  componentId:'cap',anchorHole:{column:9,row:6},
  rotationQuarterTurns:0,side:'top',
};
const capacitor:PhysicalFootprint={
  id:'Capacitor:Radial3.5',anchorPad:'1',boundsMm:[-1,-2,4.5,2],
  graphics:[],models:[],
  pads:[
    {number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
      rotationDeg:0,sizeMm:[1.6,1.6],drillMm:[0.8,0.8],layers:['*.Cu']},
    {number:'2',kind:'thru_hole',shape:'circle',atMm:[3.5,0],
      rotationDeg:0,sizeMm:[1.6,1.6],drillMm:[0.8,0.8],layers:['*.Cu']},
  ],
};
function documentFor(pads=capacitor.pads) {
  const project=createDocument();
  project.kicad={
    sourcePath:'cap.kicad_pro',schematicPath:'cap.kicad_sch',
    cliVersion:'10',sheets:[],netCount:0,
    components:[{id:'cap',reference:'C1',value:'100uF',
      footprint:capacitor.id,libraryId:'Device:C',sheetPath:'/',pins:{}}],
    footprints:{[capacitor.id]:{...capacitor,pads}},
  };
  return project;
}
describe('visible component lead and solder hole assignments',()=>{
  it('maps a 3.5 mm capacitor pitch to adjacent 2.54 mm holes using a short bend',()=>{
    const sites=componentLeadAttachments(board,placement,capacitor);
    expect(sites).toHaveLength(2);
    expect(sites[0].hole).toEqual({column:9,row:6});
    expect(sites[0].bent).toBe(false);
    expect(sites[1].hole).toEqual({column:10,row:6});
    expect(sites[1].offsetMm).toBeCloseTo(0.96);
    expect(sites[1].bent).toBe(true);
    const [holeX,,holeZ]=holePosition(board,{column:10,row:6});
    expect(sites[1].holeWorld).toEqual([holeX,0,holeZ]);
    expect(drilledHoles(board,placement,capacitor)).toEqual([
      {column:9,row:6},{column:10,row:6},
    ]);
    const result=validatePlacement(documentFor(),placement);
    expect(result.canPlace).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/Pad 2 needs a 0\.96 mm bent lead/);
  });
  it('maps the same bent capacitor pins correctly after rotation or underside mounting',()=>{
    for(const turn of [0,1,2,3] as const) {
      for(const side of ['top','bottom'] as const) {
        const sites=componentLeadAttachments(board,
          {...placement,rotationQuarterTurns:turn,side},capacitor);
        expect(sites).toHaveLength(2);
        expect(sites[1].offsetMm).toBeCloseTo(0.96);
        expect(sites[1].padWorld[1]).toBeCloseTo(side==='top'?0:-board.thicknessMm);
        expect(sites[1].bent).toBe(true);
      }
    }
  });
  it('never fabricates solder for unattached off-board parts',()=>{
    const staged:ComponentPlacement={
      ...placement,freePositionMm:[100,-60],
    };
    expect(componentLeadAttachments(board,staged,capacitor)).toEqual([]);
    expect(drilledHoles(board,staged,capacitor)).toEqual([]);
  });
  it('excludes surface-mount and non-plated mechanical holes',()=>{
    const footprint:PhysicalFootprint={
      ...capacitor,
      pads:[
        {...capacitor.pads[0],kind:'np_thru_hole'},
        {...capacitor.pads[1],drillMm:null,kind:'smd'},
      ],
    };
    expect(componentLeadAttachments(board,placement,footprint)).toEqual([]);
  });
  it('does not visually solder pins that need excessive bending or a hole too small',()=>{
    expect(MAX_LEAD_BEND_MM).toBeLessThan(board.pitchMm/2);
    const tooFar:PhysicalFootprint={
      ...capacitor,
      pads:[capacitor.pads[0],{...capacitor.pads[1],
        atMm:[3.8,0] as [number,number]}],
    };
    const sites=componentLeadAttachments(board,placement,tooFar);
    expect(sites).toHaveLength(1);
    const tooLarge:PhysicalFootprint={
      ...capacitor,pads:[{...capacitor.pads[0],
        drillMm:[1.7,1.7] as [number,number]}],
    };
    expect(componentLeadAttachments(board,placement,tooLarge)).toEqual([]);
    expect(validatePlacement(documentFor(tooFar.pads),placement).warnings.join(' '))
      .toMatch(/Pad 2 does not align to a hole/);
  });
  it('does not invent a second hole when two physical pads overlap the same hole',()=>{
    const duplicate:PhysicalFootprint={
      ...capacitor,pads:[
        capacitor.pads[0],
        {...capacitor.pads[1],atMm:[0.15,0] as [number,number]},
      ],
    };
    const mapped=componentLeadAttachments(board,placement,duplicate);
    expect(mapped).toHaveLength(2); // validation can identify the overlap.
    expect(mapped[0].hole).toEqual(mapped[1].hole);
    expect(validatePlacement(documentFor(duplicate.pads),placement).warnings.join(' '))
      .toMatch(/Two pads occupy board hole/);
  });
});
