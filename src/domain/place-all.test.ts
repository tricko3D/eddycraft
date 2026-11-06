import {describe,expect,it} from 'vitest';
import {createDocument,type PhysicalFootprint} from './document';
import {planPlaceAll} from './place-all';

const footprint:PhysicalFootprint={id:'Test:DIP',pads:[
  {number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[.8,.8],layers:['*.Cu']},
  {number:'2',kind:'thru_hole',shape:'circle',atMm:[2.54,0],rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[.8,.8],layers:['*.Cu']},
],graphics:[],models:[],boundsMm:[-1,-1,3.54,1],anchorPad:'1'};
function project(){
  const doc=createDocument();
  doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'1',netCount:0,sheets:[],
    components:['U1','U2'].map(id=>({id,reference:id,value:'Test',footprint:'Test:DIP',libraryId:'',sheetPath:'',pins:{}})),
    footprints:{'Test:DIP':footprint}};
  return doc;
}
describe('Place All',()=>{
  it('does not move manual components and handles already placed parts',()=>{
    const doc=project();
    doc.placements=[{componentId:'U1',anchorHole:{column:1,row:1},rotationQuarterTurns:0,side:'top',locked:true}];
    const r=planPlaceAll(doc);
    expect(r.placements.find(p=>p.componentId==='U1')).toEqual(doc.placements[0]);
    expect(r.placed).toBe(1);
    expect(r.placements.find(p=>p.componentId==='U2')).toBeDefined();
    expect(doc.placements).toHaveLength(1);
  });
  it('does not fabricate placement when footprint is absent',()=>{
    const doc=project();doc.kicad!.footprints={};
    const r=planPlaceAll(doc);
    expect(r.placed).toBe(0);
    expect(r.unplaced).toHaveLength(2);
  });
});
