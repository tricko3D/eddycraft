import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {isDocumentDirty,useEditor} from './store';

function setup(){
  const doc=createDocument(),board=assemblyBoards(doc)[0];
  const a=boardHoleWorld(board,{column:5,row:5});
  const b=boardHoleWorld(board,{column:8,row:5});
  doc.wires=[{
    id:'physical-wire',netId:null,diameterMm:.54,heading:[1,0],
    start:{kind:'boardHole',hole:{column:5,row:5}},end:{kind:'open'},
    points:[[a[0],.06,a[2]] as const,[a[0],3,a[2]] as const,
      [b[0],3,b[2]] as const,[b[0],.06,b[2]] as const],
  }];
  useEditor.getState().setDocument(doc);
  return {doc,board};
}
describe('Phase 5 editor integration and persisted solder joints',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));
  it('solders and unsolders a physical hole using one undoable project revision',()=>{
    const {board}=setup();
    const editor=useEditor.getState();
    expect(editor.addWireHoleTap('physical-wire',board.id,{column:8,row:5})).toBe(true);
    expect(useEditor.getState().document.junctions).toHaveLength(1);
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.junctions??[]).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.junctions).toHaveLength(1);
    useEditor.getState().removeJunction(useEditor.getState().document.junctions![0].id);
    expect(useEditor.getState().document.junctions).toHaveLength(0);
  });
  it('adds a bend and translates a selected non-anchor segment without losing history',()=>{
    setup();
    useEditor.getState().selectWire('physical-wire',1);
    const initial=useEditor.getState().document.wires[0].points;
    expect(useEditor.getState().insertSelectedWireBend()).toBe(true);
    expect(useEditor.getState().document.wires[0].points).toHaveLength(initial.length+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].points).toEqual(initial);
    useEditor.getState().selectWire('physical-wire',2);
    expect(useEditor.getState().editWireSegment('z',1)).toBe(true);
    expect(useEditor.getState().document.wires[0].points).not.toEqual(initial);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].points).toEqual(initial);
  });
  it('removes dependent physical joints when a conductor is deleted',()=>{
    const {board}=setup();
    expect(useEditor.getState().addWireHoleTap('physical-wire',board.id,
      {column:8,row:5})).toBe(true);
    useEditor.getState().deleteWire('physical-wire');
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().document.junctions).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    expect(useEditor.getState().document.junctions).toHaveLength(1);
  });
});
