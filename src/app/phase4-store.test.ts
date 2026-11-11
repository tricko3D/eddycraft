import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument,holePosition} from '../domain/document';
import {PERFBOARD_PRESETS,makeCustomBoard} from '../domain/perfboard-library';
import {isDocumentDirty,useEditor} from './store';
import {assemblyBoards} from '../domain/document';
import {createAdditionalBoard} from '../domain/board-assembly';
import {boardToWorldXZ,componentPlacementAtWorldXZ} from '../domain/component-board-transfer';

describe('Phase 4 board changes and automatic placement',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));
  it('preserves physical board selection through undo/redo until that board is removed',()=>{
    const doc=createDocument();
    useEditor.getState().setDocument(doc);
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const second=assemblyBoards(useEditor.getState().document)[1];
    useEditor.getState().selectBoard(second.id);
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    // Browser selection enters Board edit. Explicitly accept its unchanged
    // session before running global commands, which are locked during editing.
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().selectedBoardId).toBe(second.id);
    useEditor.getState().renameProject('Version 2');
    useEditor.getState().undo(); // Undo rename, retain the existing board selection.
    expect(useEditor.getState().document.name).toBe(doc.name);
    expect(useEditor.getState().selectedBoardId).toBe(second.id);
    useEditor.getState().redo();
    expect(useEditor.getState().document.name).toBe('Version 2');
    expect(useEditor.getState().selectedBoardId).toBe(second.id);
    useEditor.getState().undo(); // Undo rename.
    useEditor.getState().undo(); // Undo Add Board, no session remains active.
    expect(useEditor.getState().selectedBoardId).toBe(assemblyBoards(doc)[0].id);
  });

  it('allows board type changes while the selected board is in Board edit mode',()=>{
    const editor=useEditor.getState();
    editor.selectBoard();
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    const target=PERFBOARD_PRESETS[1];
    expect(useEditor.getState().setBoardType(assemblyBoards(editor.document)[0].id,target))
      .toBe(true);
    expect(useEditor.getState().document.board).toEqual(target);
    useEditor.getState().acceptEditSession();
    useEditor.getState().undo();
    expect(useEditor.getState().document.board.id).toBe('perfboard-10x15');
  });
  it('changes board in one undoable edit and saves its edge-tab setting',()=>{
    const target={...PERFBOARD_PRESETS[1],edgeTabs:true};
    expect(useEditor.getState().changeBoard(target)).toBe(true);
    expect(useEditor.getState().document.board).toEqual(target);
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.board.id).toBe('perfboard-10x15');
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().redo();
    expect(useEditor.getState().document.board.edgeTabs).toBe(true);
  });
  it('shrinks a wired board and removes invalid wires in one undoable edit',()=>{
    const editor=useEditor.getState();
    editor.setTool('wire');
    editor.startWire({column:5,row:5});
    editor.finishWire();
    const original=useEditor.getState().document;
    expect(original.wires).toHaveLength(1);
    const target=makeCustomBoard({columns:4,rows:4,pitchMm:2.54,thicknessMm:1.6,
      holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:false});
    expect(useEditor.getState().changeBoard(target)).toBe(true);
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().notice).toContain('1 invalid wire removed');
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(original);
    expect(useEditor.getState().document.wires[0].start.hole).toEqual({column:5,row:5});
  });
  it('retains physically staged coordinates when shrinking over a placement',()=>{
    const editor=useEditor.getState();
    const doc=createDocument();
    doc.kicad={sourcePath:'a',schematicPath:'b',cliVersion:'1',sheets:[],netCount:0,
      components:[{id:'a',reference:'J1',value:'Header',footprint:'X:Y',libraryId:'',sheetPath:'',pins:{}}]};
    doc.placements=[{componentId:'a',anchorHole:{column:20,row:11},rotationQuarterTurns:0,side:'top',locked:true}];
    editor.setDocument(doc);
    const original=holePosition(doc.board,doc.placements[0].anchorHole);
    const target=makeCustomBoard({columns:5,rows:5,pitchMm:2.54,thicknessMm:1.6,
      holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:true});
    expect(useEditor.getState().changeBoard(target)).toBe(true);
    const moved=useEditor.getState().document.placements![0];
    expect(moved.freePositionMm).toEqual([original[0],original[2]]);
    expect(moved.locked).toBe(true);
  });
  it('records no history entry if Place All makes no change',()=>{
    const before=useEditor.getState().history.length;
    useEditor.getState().placeAll();
    expect(useEditor.getState().history.length).toBe(before);
  });
  it('keeps wires and makes a full re-place operation undoable',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',sheets:[],netCount:0,
      components:[{id:'C',reference:'C',value:'R',footprint:'Missing:R',
        libraryId:'Missing:R',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'C',anchorHole:{column:3,row:4},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().placeAll(undefined,true);
    expect(useEditor.getState().document.wires).toEqual(doc.wires);
    expect(useEditor.getState().document.placements).toEqual([]);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual(doc.placements);
    expect(useEditor.getState().autoPlacementIssues).toEqual([]);
  });
  it('selects every imported component and clears transient selection on undo',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B'].map(id=>({id,reference:id,value:'C',footprint:'Missing:C',
        libraryId:'Missing:C',sheetPath:'/',pins:{}}))};
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectAllComponents();
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    expect(useEditor.getState().selectedComponentId).toBeNull();
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A']);
  });

  it('toggles Ctrl/Cmd component selections and Space can deselect a board',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B','C'].map(id=>({id,reference:id,value:'Part',
        footprint:'Test:Part',libraryId:'Test:Part',sheetPath:'/',pins:{}}))};
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().toggleComponentSelection('B');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    expect(useEditor.getState().selectedComponentId).toBeNull();
    useEditor.getState().toggleComponentSelection('A');
    expect(useEditor.getState().selectedComponentIds).toEqual(['B']);
    expect(useEditor.getState().selectedComponentId).toBe('B');
    useEditor.getState().toggleComponentSelection('B');
    expect(useEditor.getState().selectedComponentIds).toEqual([]);
    useEditor.getState().selectBoard();
    const boardId=useEditor.getState().selectedBoardId;
    expect(useEditor.getState().boardSelectionActive).toBe(true);
    useEditor.getState().deselectBoard();
    expect(useEditor.getState().boardSelectionActive).toBe(false);
    expect(useEditor.getState().selectedBoardId).toBe(boardId);
  });
  it('places a selected subset without changing other component records',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B'].map(id=>({id,reference:id,value:'Part',
        footprint:'Test:Header',libraryId:'Test:Header',sheetPath:'/',pins:{}})),
      footprints:{'Test:Header':{id:'Test:Header',graphics:[],models:[],
        boundsMm:[-1,-1,1,1],anchorPad:'1',
        pads:[{number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
          rotationDeg:0,sizeMm:[1.4,1.4],drillMm:[.8,.8],layers:['*.Cu']}]}},
    };
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectAllComponents();
    const before=useEditor.getState().history.length;
    expect(useEditor.getState().placeComponents(['A'])).toBe(1);
    expect(useEditor.getState().document.placements?.map(p=>p.componentId)).toEqual(['A']);
    expect(useEditor.getState().history.length).toBe(before+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual([]);
  });
  it('bulk-unplaces only unlocked members of Ctrl/Cmd+A, in one undoable change',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B','C'].map(id=>({id,reference:id,value:'Part',
        footprint:'Test:Part',libraryId:'Test:Part',sheetPath:'/',pins:{}}))};
    doc.placements=[
      {componentId:'A',anchorHole:{column:3,row:3},side:'top',rotationQuarterTurns:0},
      {componentId:'B',anchorHole:{column:5,row:3},side:'top',rotationQuarterTurns:0,locked:true},
      {componentId:'C',anchorHole:{column:7,row:3},side:'top',rotationQuarterTurns:0},
    ];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectAllComponents();
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B','C']);
    const before=useEditor.getState().history.length;
    expect(useEditor.getState().unplaceComponents(['A','B','C'])).toBe(2);
    expect(useEditor.getState().document.placements?.map(p=>p.componentId)).toEqual(['B']);
    expect(useEditor.getState().history).toHaveLength(before+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual(doc.placements);
    expect(useEditor.getState().unplaceComponents(['B'])).toBe(0);
  });

  it('commits a cross-board move and its board assignment together, then undoes both',()=>{
    const doc=createDocument();
    const originalBoard=assemblyBoards(doc)[0];
    const secondary=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    doc.boardInstances=[originalBoard,secondary];
    doc.kicad={sourcePath:'a',schematicPath:'a',cliVersion:'10',sheets:[],netCount:0,
      components:[{id:'U1',reference:'U1',value:'Part',footprint:'Test:Single',
        libraryId:'Test:Single',sheetPath:'/',pins:{}}],
      footprints:{'Test:Single':{id:'Test:Single',anchorPad:'1',graphics:[],models:[],
        boundsMm:[-.6,-.6,.6,.6],pads:[{
          number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
          rotationDeg:0,sizeMm:[1.2,1.2],drillMm:[.7,.7],layers:['*.Cu'],
        }]}},
    };
    const original={componentId:'U1',boardId:originalBoard.id,
      anchorHole:{column:4,row:5},rotationQuarterTurns:0 as const,
      side:'top' as const};
    doc.placements=[original];
    doc.componentBoardAssignments={'U1':originalBoard.id};
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('U1');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('U1','move')).toBe(true);
    const [wx,wz]=boardToWorldXZ(secondary,0,0);
    const next=componentPlacementAtWorldXZ(doc,original,wx,wz);
    expect(next?.boardId).toBe(secondary.id);
    useEditor.getState().updatePlacementGesture(next);
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    const saved=useEditor.getState().document;
    expect(saved.placements?.[0].boardId).toBe(secondary.id);
    expect(saved.componentBoardAssignments?.U1).toBe(secondary.id);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0]).toEqual(original);
    expect(useEditor.getState().document.componentBoardAssignments?.U1).toBe(originalBoard.id);
  });

  it('resizes a board without moving other wired substrates',()=>{
    const doc=createDocument();
    const secondary=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    doc.boardInstances=[assemblyBoards(doc)[0],secondary];
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:4,row:5,boardId:secondary.id});
    expect(useEditor.getState().document.wires[0].start.boardId).toBe(secondary.id);
    useEditor.getState().finishWire();
    const baseline=useEditor.getState().document;
    expect(useEditor.getState().rotateBoard(secondary.id)).toBe(false);
    expect(useEditor.getState().rotateBoard(baseline.boardInstances![0].id)).toBe(false);
    expect(useEditor.getState().changeBoard(PERFBOARD_PRESETS[1])).toBe(true);
    const next=useEditor.getState().document;
    expect(next.boardInstances![1].positionMm).toEqual(secondary.positionMm);
    expect(next.wires).toEqual(baseline.wires);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(baseline);
    expect(useEditor.getState().setBoardType(secondary.id,PERFBOARD_PRESETS[1])).toBe(true);
    expect(useEditor.getState().document.boardInstances![1].definition).toEqual(PERFBOARD_PRESETS[1]);
  });
  it('never joins a wired secondary board by shifting its saved wire anchor',()=>{
    const doc=createDocument();
    const secondary=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    doc.boardInstances=[assemblyBoards(doc)[0],secondary];
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:4,row:5,boardId:secondary.id});
    useEditor.getState().finishWire();
    const prior=useEditor.getState().document;
    useEditor.getState().clickBoardEdge(doc.boardInstances![0].id,'east');
    useEditor.getState().clickBoardEdge(secondary.id,'west');
    expect(useEditor.getState().document).toBe(prior);
    expect(assemblyBoards(useEditor.getState().document)[1].joinedTo).toBeUndefined();
    expect(useEditor.getState().notice).toContain('soldered wiring');
    useEditor.getState().discardEditSession();
  });

});
