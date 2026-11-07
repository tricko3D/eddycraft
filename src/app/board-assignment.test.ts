import {describe,it,expect,beforeEach} from 'vitest';
import {createDocument,assemblyBoards} from '../domain/document';
import {PERFBOARD_PRESETS} from '../domain/perfboard-library';
import {useEditor} from './store';

describe('component board ownership',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));
  it('persists the target board before placement and restores via undo',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'1',netCount:0,
      sheets:[],components:[{id:'part',reference:'J3',value:'Connector',footprint:'test:connector',
        libraryId:'',sheetPath:'/A',pins:{}}]};
    useEditor.getState().setDocument(doc);
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const secondary=assemblyBoards(useEditor.getState().document)[1];
    useEditor.getState().selectComponent('part');
    expect(useEditor.getState().assignComponentBoard('part',secondary.id)).toBe(true);
    expect(useEditor.getState().document.componentBoardAssignments?.part).toBe(secondary.id);
    useEditor.getState().undo();
    expect(useEditor.getState().document.componentBoardAssignments?.part).toBeUndefined();
  });
  it('refuses assigning a placed part to another board without unplacing',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'1',netCount:0,
      sheets:[],components:[{id:'part',reference:'J3',value:'Connector',footprint:'test:connector',
        libraryId:'',sheetPath:'/A',pins:{}}]};
    doc.placements=[{componentId:'part',anchorHole:{column:4,row:5},side:'top',
      rotationQuarterTurns:0}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const secondary=assemblyBoards(useEditor.getState().document)[1];
    expect(useEditor.getState().assignComponentBoard('part',secondary.id)).toBe(false);
    expect(useEditor.getState().document.placements?.[0].boardId).toBeUndefined();
  });
});
