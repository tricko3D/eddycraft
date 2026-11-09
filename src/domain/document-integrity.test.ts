import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument,type WirePath} from './document';

const makeWire=(id:string):WirePath=>({
  id,diameterMm:.54,points:[[0,0.06,0],[0,1.08,0]],
  start:{boardId:'board-primary',hole:{column:17,row:27},face:'top'},end:{kind:'open'},
});
describe('persisted assembly integrity',()=>{
  it('survives serialization with unique board and wire IDs',()=>{
    const doc=createDocument();
    doc.wires=[makeWire('wire-1'),makeWire('wire-2')];
    expect(isProjectDocument(JSON.parse(JSON.stringify(doc)))).toBe(true);
    doc.wires[1].id=doc.wires[0].id;
    expect(isProjectDocument(doc)).toBe(false);
  });
  it('rejects missing and circular board parent references',()=>{
    const doc=createDocument();
    const primary=assemblyBoards(doc)[0];
    const secondary={...primary,id:'secondary',name:'Second',
      positionMm:[200,0] as [number,number]};
    doc.boardInstances=[primary,secondary];
    expect(isProjectDocument(doc)).toBe(true);
    doc.boardInstances[1]={...secondary,joinedTo:{
      boardId:'missing',ownEdge:'west',otherEdge:'east'}};
    expect(isProjectDocument(doc)).toBe(false);
    doc.boardInstances[1]={...secondary,joinedTo:{
      boardId:primary.id,ownEdge:'west',otherEdge:'east'}};
    expect(isProjectDocument(doc)).toBe(true);
    doc.boardInstances[0]={...primary,joinedTo:{
      boardId:secondary.id,ownEdge:'east',otherEdge:'west'}};
    expect(isProjectDocument(doc)).toBe(false);
  });
});
