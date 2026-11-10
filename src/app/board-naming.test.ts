import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards,isProjectDocument} from '../domain/document';
import {PERFBOARD_PRESETS} from '../domain/perfboard-library';
import {useEditor} from './store';
beforeEach(()=>useEditor.getState().setDocument(createDocument()));
describe('assembly and board identities',()=>{
 it('starts with named 10x15 physical board',()=>{
   const doc=createDocument();
   expect(assemblyBoards(doc)[0].name).toBe('Board 1');
   expect(assemblyBoards(doc)[0].definition.id).toBe('perfboard-10x15');
   expect(isProjectDocument(doc)).toBe(true);
 });
 it('renames a board without changing the assembly or catalog preset',()=>{
   useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
   const id=assemblyBoards(useEditor.getState().document)[1].id;
   useEditor.getState().renameBoard(id,'Motor drivers');
   const doc=useEditor.getState().document;
   expect(assemblyBoards(doc)[1].name).toBe('Motor drivers');
   expect(assemblyBoards(doc)[1].definition.id).toBe('perfboard-5x7');
   expect(doc.name).toBe('Untitled assembly');
   useEditor.getState().undo();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Board 2');
 });
 it('renames while Board editing and restores the name with local Undo and Discard',()=>{
   useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
   const board=assemblyBoards(useEditor.getState().document)[1];
   const globalHistory=useEditor.getState().history.length;
   useEditor.getState().selectBoard(board.id);
   expect(useEditor.getState().editSession?.kind).toBe('board-join');
   useEditor.getState().renameBoard(board.id,'Drivers');
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Drivers');
   expect(useEditor.getState().history).toHaveLength(globalHistory);
   expect(useEditor.getState().editSession?.undoHistory).toHaveLength(1);
   useEditor.getState().undo();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Board 2');
   useEditor.getState().redo();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Drivers');
   useEditor.getState().discardEditSession();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Board 2');
   expect(useEditor.getState().history).toHaveLength(globalHistory);
 });
 it('accepts renamed board as one global history checkpoint',()=>{
   useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
   const id=assemblyBoards(useEditor.getState().document)[1].id;
   const globalHistory=useEditor.getState().history.length;
   useEditor.getState().selectBoard(id);
   useEditor.getState().renameBoard(id,'Motor drivers');
   useEditor.getState().acceptEditSession();
   expect(useEditor.getState().editSession).toBeNull();
   expect(useEditor.getState().history).toHaveLength(globalHistory+1);
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Motor drivers');
   useEditor.getState().undo();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Board 2');
   useEditor.getState().redo();
   expect(assemblyBoards(useEditor.getState().document)[1].name).toBe('Motor drivers');
 });
 it('requires a valid board name on disk',()=>{
   const doc=createDocument();doc.boardInstances![0].name='';
   expect(isProjectDocument(doc)).toBe(false);
 });
});
