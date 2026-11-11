import {beforeEach,it,expect} from 'vitest';
import {useEditor} from './store';
import {createDocument} from '../domain/document';
beforeEach(()=>{
 const doc=createDocument();doc.wires=['a','b','c'].map(id=>({id,diameterMm:.54,
 start:{boardId:'board-primary',hole:{column:3,row:3},face:'bottom'},
 end:{kind:'open'},points:[[0,-1.66,0],[0,-2.5,0]]}));
 useEditor.getState().setDocument(doc);
});
it('keeps the delete tool armed for repeated clicks and supports undo',()=>{
 useEditor.getState().toggleWireDeleteMode();
 useEditor.getState().deleteWire('a');useEditor.getState().deleteWire('b');
 expect(useEditor.getState().document.wires.map(w=>w.id)).toEqual(['c']);
 expect(useEditor.getState().wireDeleteMode).toBe(true);
 useEditor.getState().undo();expect(useEditor.getState().document.wires).toHaveLength(2);
 useEditor.getState().toggleWireStripMode();expect(useEditor.getState().wireDeleteMode).toBe(false);
});
it('clears all wiring in one undoable document change',()=>{
 const before=useEditor.getState().document;
 expect(useEditor.getState().clearAllWires()).toBe(true);
 expect(useEditor.getState().document.wires).toHaveLength(0);
 useEditor.getState().undo();expect(useEditor.getState().document).toEqual(before);
});
