import {describe,expect,it} from 'vitest';
import {DEFAULT_BOARD,type ComponentPlacement,type KiCadComponent,type PhysicalFootprint} from './document';
import {componentFrame} from './physical-placement';
import {buildBacksideFootprintLegend,footprintLegendLocalY} from './backside-footprint';

const component:KiCadComponent={
  id:'driver',reference:'U2',value:'TMC2209_L',
  footprint:'Custom:TMC2209',libraryId:'Driver:TMC2209',
  sheetPath:'/',pins:{
    '1':'/L_EN',
    '2':'GND',
    '3':'+3.3V',
    '4':'unconnected-(U2-SPREAD-Pad4)',
    '5':'/L_STEP',
  },
};
const footprint:PhysicalFootprint={
  id:'Custom:TMC2209',anchorPad:'1',models:[],
  boundsMm:[-4,-5,4,5],
  pads:[
    {number:'1',kind:'thru_hole',shape:'circle',atMm:[-3,-3],
      rotationDeg:0,sizeMm:[1.8,1.8],drillMm:[0.9,0.9],layers:['*.Cu']},
    {number:'2',kind:'thru_hole',shape:'circle',atMm:[3,-3],
      rotationDeg:0,sizeMm:[1.8,1.8],drillMm:[0.9,0.9],layers:['*.Cu']},
    {number:'3',kind:'thru_hole',shape:'circle',atMm:[-3,0],
      rotationDeg:0,sizeMm:[1.8,1.8],drillMm:[0.9,0.9],layers:['*.Cu']},
    {number:'4',kind:'thru_hole',shape:'circle',atMm:[3,0],
      rotationDeg:0,sizeMm:[1.8,1.8],drillMm:[0.9,0.9],layers:['*.Cu']},
    {number:'5',kind:'thru_hole',shape:'circle',atMm:[-3,3],
      rotationDeg:0,sizeMm:[1.8,1.8],drillMm:[0.9,0.9],layers:['*.Cu']},
  ],
  graphics:[
    {kind:'rect',layer:'F.Fab',pointsMm:[[-4,-5],[4,5]],strokeMm:0.1},
    {kind:'line',layer:'F.SilkS',pointsMm:[[-3.2,-4.6],[3.2,-4.6]],strokeMm:0.13},
  ],
};

describe('opposite-face footprint silkscreen',()=>{
  it('uses real KiCad silkscreen strokes ahead of fabrication/courtyard outlines',()=>{
    const guide=buildBacksideFootprintLegend(footprint,component);
    expect(guide.sourceLayer).toBe('F.SilkS');
    expect(guide.outlines).toHaveLength(1);
    expect(guide.outlines[0].points).toEqual([[-3.2,-4.6],[3.2,-4.6]]);
    expect(guide.pads).toHaveLength(5);
    expect(guide.pads[0]).toMatchObject({x:-3,z:-3,rx:0.9,rz:0.9});
  });
  it('renders pad numbers, reference, value and actual connected KiCad pin labels',()=>{
    const labels=buildBacksideFootprintLegend(footprint,component).labels;
    expect(labels.filter(p=>p.role==='number').map(p=>p.text))
      .toEqual(['1','2','3','4','5']);
    expect(labels.some(p=>p.role==='reference'&&p.text==='U2')).toBe(true);
    expect(labels.some(p=>p.role==='value'&&p.text==='TMC2209_L')).toBe(true);
    expect(labels.filter(p=>p.role==='net').map(p=>p.text))
      .toEqual(['/L_EN','GND','+3.3V','/L_STEP']);
    expect(labels.some(p=>p.text.includes('unconnected'))).toBe(false);
    // Labels beside pads, never printed inside a hole or solder mound.
    const pad1Number=labels.find(p=>p.role==='number'&&p.text==='1')!;
    expect(pad1Number.x).toBeLessThan(footprint.pads[0].atMm[0]);
    expect(pad1Number.align).toBe('right');
    const pad2Number=labels.find(p=>p.role==='number'&&p.text==='2')!;
    expect(pad2Number.x).toBeGreaterThan(footprint.pads[1].atMm[0]);
    expect(pad2Number.align).toBe('left');
  });
  it('keeps footprint pin numbers and net labels readable at ordinary board zoom',()=>{
    const guide=buildBacksideFootprintLegend(footprint,component);
    const pinNumbers=guide.labels.filter(label=>label.role==='number');
    const netLabels=guide.labels.filter(label=>label.role==='net');
    expect(pinNumbers.length).toBeGreaterThan(0);
    expect(netLabels.length).toBeGreaterThan(0);
    expect(pinNumbers.every(label=>label.fontMm>=1)).toBe(true);
    expect(netLabels.every(label=>label.fontMm>=1)).toBe(true);
  });
  it('reserves enough texture bounds for net labels extending beyond body',()=>{
    const legend=buildBacksideFootprintLegend(footprint,component);
    expect(legend.bounds[0]).toBeLessThan(footprint.boundsMm[0]);
    expect(legend.bounds[2]).toBeGreaterThan(footprint.boundsMm[2]);
    expect(legend.bounds[1]).toBeLessThan(footprint.boundsMm[1]);
    expect(legend.bounds[3]).toBeGreaterThan(footprint.boundsMm[3]);
  });
  it('falls back to fabrication outline or actual footprint bounds if silk is absent',()=>{
    const fab=buildBacksideFootprintLegend({
      ...footprint,graphics:footprint.graphics.filter(g=>g.layer==='F.Fab'),
    },component);
    expect(fab.sourceLayer).toBe('F.Fab');
    expect(fab.outlines[0].points).toEqual([
      [-4,-5],[4,-5],[4,5],[-4,5],[-4,-5],
    ]);
    const missing=buildBacksideFootprintLegend({...footprint,graphics:[]},component);
    expect(missing.sourceLayer).toBe('bounds');
    expect(missing.outlines).toHaveLength(1);
    expect(missing.outlines[0].points[0]).toEqual([-4,-5]);
  });
  it('respects empty netlists, avoids inventing labels, and preserves KiCad input objects',()=>{
    const original=JSON.stringify(footprint);
    const empty={...component,pins:{},value:''};
    const legend=buildBacksideFootprintLegend(footprint,empty);
    expect(legend.labels.filter(p=>p.role==='net')).toHaveLength(0);
    expect(legend.labels.filter(p=>p.role==='value')).toHaveLength(0);
    expect(legend.labels.filter(p=>p.role==='number')).toHaveLength(5);
    expect(JSON.stringify(footprint)).toBe(original);
  });
  it('projects footprint component and solder sides correctly for top/bottom mounts',()=>{
    const thickness=DEFAULT_BOARD.thicknessMm;
    for(const side of ['top','bottom'] as const) for(const quarter of [0,1,2,3] as const) {
      const placement:ComponentPlacement={
        componentId:'driver',anchorHole:{column:10,row:6},
        rotationQuarterTurns:quarter,side,
      };
      const frame=componentFrame(DEFAULT_BOARD,placement,footprint);
      const componentY=frame.position[1]+frame.normal*
        footprintLegendLocalY(thickness,'component');
      const solderY=frame.position[1]+frame.normal*
        footprintLegendLocalY(thickness,'solder');
      if(side==='top') {
        expect(componentY).toBeCloseTo(0.075);
        expect(solderY).toBeCloseTo(-thickness-0.075);
      } else {
        expect(componentY).toBeCloseTo(-thickness-0.075);
        expect(solderY).toBeCloseTo(0.075);
      }
      expect(componentY).not.toBeCloseTo(solderY);
      expect(frame.rotationY).toBeCloseTo(quarter*Math.PI/2);
      expect(footprint.pads[0].atMm).toEqual([-3,-3]);
    }
  });
  it('supports silk arcs and circles without assuming all artwork is a rectangle',()=>{
    const arcs:PhysicalFootprint={
      ...footprint,graphics:[
        {kind:'arc',layer:'F.SilkS',pointsMm:[[0,-3],[3,0],[0,3]],strokeMm:0.16},
        {kind:'circle',layer:'F.SilkS',pointsMm:[[0,0],[2,0]],strokeMm:0.13},
      ],
    };
    const guide=buildBacksideFootprintLegend(arcs,component);
    expect(guide.outlines).toHaveLength(2);
    expect(guide.outlines[0].points.length).toBeGreaterThan(8);
    expect(guide.outlines[1].points.length).toBe(65);
  });
});
