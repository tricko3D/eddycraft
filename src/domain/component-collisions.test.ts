import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,type ComponentPlacement,type PhysicalFootprint,
  type ProjectDocument} from './document';
import {componentCollisionPairs,collidingComponentIds} from './component-collisions';
import {createAdditionalBoard} from './board-assembly';
import {PERFBOARD_PRESETS} from './perfboard-library';

const footprint:PhysicalFootprint={
  id:'Test:Header2',anchorPad:'1',boundsMm:[-.8,-.8,3.34,.8],
  models:[],graphics:[],
  pads:[
    {number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],rotationDeg:0,
      sizeMm:[1.3,1.3],drillMm:[.8,.8],layers:['*.Cu']},
    {number:'2',kind:'thru_hole',shape:'circle',atMm:[2.54,0],rotationDeg:0,
      sizeMm:[1.3,1.3],drillMm:[.8,.8],layers:['*.Cu']},
  ],
};
function project():ProjectDocument {
  const doc=createDocument();
  doc.kicad={sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',
    cliVersion:'10',netCount:0,sheets:[],
    components:['U1','U2','U3'].map(id=>({
      id,reference:id,value:'Header',footprint:'Test:Header2',
      libraryId:'Test:Header2',sheetPath:'/',pins:{},
    })),
    footprints:{'Test:Header2':footprint},
  };
  return doc;
}
function placement(componentId:string,column:number,row=5,side:'top'|'bottom'='top'):
  ComponentPlacement {
  return {componentId,anchorHole:{column,row},rotationQuarterTurns:0,side};
}
describe('symmetric physical component collision candidates',()=>{
  it('highlights both participants on intersecting same-face footprints',()=>{
    const doc=project();
    doc.placements=[placement('U1',7),placement('U2',8)];
    expect(componentCollisionPairs(doc)).toEqual([{
      firstId:'U1',secondId:'U2',kind:'footprint-overlap',
    }]);
    expect(collidingComponentIds(doc)).toEqual(['U1','U2']);
  });
  it('does not highlight separate placed components or missing footprint geometry',()=>{
    const doc=project();
    doc.placements=[placement('U1',7),placement('U2',16)];
    expect(componentCollisionPairs(doc)).toEqual([]);
    doc.kicad!.footprints={};
    doc.placements=[placement('U1',7),placement('U2',7)];
    expect(collidingComponentIds(doc)).toEqual([]);
  });
  it('detects a shared drilled hole across opposite faces',()=>{
    const doc=project();
    doc.placements=[placement('U1',7),placement('U2',7,5,'bottom')];
    expect(componentCollisionPairs(doc)[0]?.kind).toBe('shared-drilled-hole');
    expect(collidingComponentIds(doc)).toEqual(['U1','U2']);
  });
  it('does not confuse local coordinates on two distinct boards',()=>{
    const doc=project();
    const first=assemblyBoards(doc)[0];
    const second=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    doc.boardInstances=[first,second];
    doc.placements=[
      {...placement('U1',7),boardId:first.id},
      {...placement('U2',7),boardId:second.id},
    ];
    expect(componentCollisionPairs(doc)).toEqual([]);
  });
  it('evaluates staged same-face overlapping parts, not arbitrary warnings',()=>{
    const doc=project();
    doc.placements=[
      {...placement('U1',7),freePositionMm:[85,85]},
      {...placement('U2',7),freePositionMm:[85.5,85]},
    ];
    expect(collidingComponentIds(doc)).toEqual(['U1','U2']);
  });
});
