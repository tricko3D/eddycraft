import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition,isProjectDocument} from './document';
import {makeCustomBoard} from './perfboard-library';
import {replaceBoardDefinition} from './board-replacement';
import type {PhysicalWire} from '../wiring/model/wire';

function custom(columns:number,rows:number){
  return makeCustomBoard({columns,rows,pitchMm:2.54,thicknessMm:1.6,
    holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:false});
}
function wireAt(boardId:string,columns:number,rows:number,
  column:number,row:number,id:string):PhysicalWire{
  const x=(column-(columns-1)/2)*2.54;
  const z=(row-(rows-1)/2)*2.54;
  return {id,diameterMm:0.54,
    start:{boardId,face:'top',hole:{column,row}},
    end:{kind:'open'},points:[[x,0.06,z],[x,1.086,z]]};
}
describe('board definition replacement',()=>{
  it('keeps and readdresses physically unchanged wires when the grid grows',()=>{
    const doc=createDocument();
    const owner=assemblyBoards(doc)[0];
    const wire=wireAt(owner.id,owner.definition.columns,owner.definition.rows,5,6,'keep');
    doc.wires=[wire];
    const next=custom(owner.definition.columns+2,owner.definition.rows+2);
    const result=replaceBoardDefinition(doc,owner.id,next)!;
    expect(result.removedWires).toBe(0);
    expect(result.document.wires).toHaveLength(1);
    expect(result.document.wires[0].points).toEqual(wire.points);
    expect(result.document.wires[0].start.hole).toEqual({column:6,row:7});
    expect(isProjectDocument(result.document)).toBe(true);
  });
  it('removes wires whose contacts no longer exist and cleans their solder junctions',()=>{
    const doc=createDocument();
    const owner=assemblyBoards(doc)[0];
    doc.wires=[wireAt(owner.id,owner.definition.columns,owner.definition.rows,5,6,'lost')];
    doc.junctions=[{id:'j1',kind:'solderedHole',boardId:owner.id,
      hole:{column:5,row:6},wireIds:['lost']}];
    const result=replaceBoardDefinition(doc,owner.id,custom(4,4))!;
    expect(result.removedWires).toBe(1);
    expect(result.document.wires).toEqual([]);
    expect(result.document.junctions).toEqual([]);
    expect(doc.wires).toHaveLength(1);
    expect(isProjectDocument(result.document)).toBe(true);
  });
  it('leaves a locked component at its physical position outside the new board',()=>{
    const doc=createDocument();
    const before={column:5,row:6};
    const [x,,z]=holePosition(doc.board,before);
    doc.placements=[{componentId:'U1',anchorHole:before,side:'top',
      rotationQuarterTurns:0,locked:true}];
    const result=replaceBoardDefinition(doc,assemblyBoards(doc)[0].id,custom(4,4))!;
    expect(result.outsideComponents).toBe(1);
    expect(result.document.placements?.[0].freePositionMm).toEqual([x,z]);
    expect(result.document.placements?.[0].locked).toBe(true);
    expect(isProjectDocument(result.document)).toBe(true);
  });
  it('does not reflow or delete unrelated wires on a different physical board',()=>{
    const doc=createDocument();
    const secondary={id:'second',name:'Second',definition:custom(10,10),
      positionMm:[200,0] as [number,number],rotationQuarterTurns:0 as const};
    doc.boardInstances=[...assemblyBoards(doc),secondary];
    const wire=wireAt(secondary.id,10,10,3,3,'other-board');
    wire.points=wire.points.map(p=>[p[0]+200,p[1],p[2]] as [number,number,number]);
    doc.wires=[wire];
    const result=replaceBoardDefinition(doc,assemblyBoards(doc)[0].id,custom(4,4))!;
    expect(result.document.boardInstances?.[1].positionMm).toEqual(secondary.positionMm);
    expect(result.document.wires).toEqual([wire]);
    expect(result.removedWires).toBe(0);
  });
});