import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,type WirePath} from './document';
import {preservesWiredBoards,wiredBoardIds} from './wire-board-invariants';

const wire=(boardId?:string):WirePath=>({
  id:'wire',netId:null,diameterMm:0.54,heading:[1,0],
  start:{kind:'boardHole',...(boardId?{boardId}:{}),
    hole:{column:10,row:10}},end:{kind:'open'},
  points:[[0,0.06,0],[0,1.08,0]],
});
describe('soldered board coordinate invariants',()=>{
  it('treats legacy anchors and legacy joints as primary-owned',()=>{
    const doc=createDocument();
    doc.wires=[{...wire(),throughHoles:[{
      id:'joint',kind:'solderedThroughHole',hole:{column:10,row:10},side:'bottom',
    }]}];
    expect([...wiredBoardIds(doc)]).toEqual([assemblyBoards(doc)[0].id]);
  });
  it('blocks translating or rotating an anchored secondary board',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second={...first,id:'secondary',name:'Other',
      positionMm:[200,0] as [number,number]};
    doc.boardInstances=[first,second];
    doc.wires=[wire(second.id)];
    expect(preservesWiredBoards(doc,[first,second])).toBe(true);
    expect(preservesWiredBoards(doc,[first,{...second,positionMm:[220,0]}])).toBe(false);
    expect(preservesWiredBoards(doc,[first,{...second,rotationQuarterTurns:1}])).toBe(false);
    expect(preservesWiredBoards(doc,[first,{...second,
      definition:{...second.definition,columns:second.definition.columns+1}}])).toBe(false);
    expect(preservesWiredBoards(doc,[{...first,positionMm:[20,0]},second])).toBe(true);
  });
  it('tracks through-hole anchors even when the wire started elsewhere',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second={...first,id:'secondary',name:'Other',
      positionMm:[200,0] as [number,number]};
    doc.boardInstances=[first,second];
    doc.wires=[{...wire(),throughHoles:[{id:'joint',kind:'solderedThroughHole',
      boardId:second.id,hole:{column:10,row:10},side:'bottom'}]}];
    expect([...wiredBoardIds(doc)]).toEqual([first.id,second.id]);
    expect(preservesWiredBoards(doc,[first,{...second,positionMm:[230,0]}])).toBe(false);
  });
});
