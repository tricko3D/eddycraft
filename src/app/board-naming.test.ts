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
 it('requires a valid board name on disk',()=>{
   const doc=createDocument();doc.boardInstances![0].name='';
   expect(isProjectDocument(doc)).toBe(false);
 });
});
