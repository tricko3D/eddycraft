import {describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards,type PhysicalFootprint} from './document';
import {createAdditionalBoard} from './board-assembly';
import {PERFBOARD_PRESETS,makeCustomBoard} from './perfboard-library';
import {isStagedOffBoard} from './placement-validation';
import {planPlaceAll,planPlaceAllSteps} from './place-all';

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
  it('time-slices the same deterministic placement plan and reports real progress',()=>{
    const doc=project();
    const expected=planPlaceAll(doc);
    const iterator=planPlaceAllSteps(doc);
    const progress:{completed:number;total:number;reference:string}[]=[];
    let step=iterator.next();
    while(!step.done){
      progress.push(step.value);
      step=iterator.next();
    }
    expect(step.value).toEqual(expected);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.at(-1)).toMatchObject({completed:2,total:2});
    expect(doc.placements).toEqual([]);
  });

  it('does not move manual components and handles already placed parts',()=>{
    const doc=project();
    doc.placements=[{componentId:'U1',anchorHole:{column:1,row:1},rotationQuarterTurns:0,side:'top',locked:true}];
    const r=planPlaceAll(doc);
    expect(r.placements.find(p=>p.componentId==='U1')).toEqual(doc.placements[0]);
    expect(r.placed).toBe(1);
    expect(r.placements.find(p=>p.componentId==='U2')).toBeDefined();
    expect(doc.placements).toHaveLength(1);
  });
  it('respects explicit sheet assignments, board IDs and mounting sides',()=>{
    const doc=project();
    doc.kicad!.components[0].sheetPath='/power';
    doc.kicad!.components[1].sheetPath='/logic';
    const second=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    const primary=assemblyBoards(doc)[0];
    doc.boardInstances=[primary,second];
    const result=planPlaceAll(doc,{
      U1:{boardId:second.id,side:'bottom'},
      U2:{boardId:primary.id,side:'top'},
    });
    expect(result.placed).toBe(2);
    expect(result.placements.find(p=>p.componentId==='U1')).toEqual(
      expect.objectContaining({boardId:second.id,side:'bottom'}));
    expect(result.placements.find(p=>p.componentId==='U2')).toEqual(
      expect.objectContaining({boardId:primary.id,side:'top'}));
  });
  it('places only explicitly selected components and still respects existing unselected parts',()=>{
    const doc=project();
    const chosen=planPlaceAll(doc,{}, {}, ['U2']);
    expect(chosen.placed).toBe(1);
    expect(chosen.placements.map(p=>p.componentId)).toEqual(['U2']);
    doc.placements=[{componentId:'U1',anchorHole:{column:11,row:9},
      rotationQuarterTurns:0,side:'top'}];
    const next=planPlaceAll(doc,{}, {}, ['U2']);
    expect(next.placed).toBe(1);
    expect(next.placements).toHaveLength(2);
    expect(next.placements.find(p=>p.componentId==='U1')).toEqual(doc.placements[0]);
    expect(next.placements.find(p=>p.componentId==='U2')).toBeDefined();
  });
  it('does not fabricate placement when footprint is absent',()=>{
    const doc=project();doc.kicad!.footprints={};
    const r=planPlaceAll(doc);
    expect(r.placed).toBe(0);
    expect(r.unplaced).toHaveLength(2);
  });
  it('lines up overflow components beside the board rather than discarding them',()=>{
    const doc=project();
    const tiny=makeCustomBoard({columns:2,rows:2,pitchMm:2.54,
      thicknessMm:1.6,holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:false});
    doc.board=tiny;
    doc.boardInstances=[{...assemblyBoards(doc)[0],definition:tiny}];
    doc.kicad!.components=['U1','U2','U3','U4'].map(id=>({
      id,reference:id,value:'Header',footprint:'Test:DIP',
      libraryId:'Test:DIP',sheetPath:'/',pins:{},
    }));
    const result=planPlaceAll(doc);
    expect(result.placed).toBe(4);
    expect(result.staged).toBeGreaterThan(0);
    const overflow=result.placements.filter(p=>p.stagedByPlaceAll);
    expect(overflow).toHaveLength(result.staged);
    const positions=overflow.map(p=>p.freePositionMm![0]);
    expect(positions).toEqual([...positions].sort((a,b)=>a-b));
    for(const p of overflow)expect(isStagedOffBoard(tiny,p)).toBe(true);
    expect(doc.placements).toEqual([]);
  });

});
