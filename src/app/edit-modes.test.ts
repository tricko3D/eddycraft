import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards} from '../domain/document';
import {PERFBOARD_PRESETS} from '../domain/perfboard-library';
import {useEditor} from './store';

beforeEach(()=>useEditor.getState().setDocument(createDocument()));

describe('exclusive CAD edit modes with Accept / Discard',()=>{
  it('stays in Board Join after the first edge and refuses other modes',()=>{
    const e=useEditor.getState();
    e.addBoard(PERFBOARD_PRESETS[0]);
    const [a,b]=assemblyBoards(useEditor.getState().document);
    const before=useEditor.getState().document;
    useEditor.getState().selectBoard(a.id);
    useEditor.getState().clickBoardEdge(a.id,'east');
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    expect(useEditor.getState().pendingEdgeJoin?.boardId).toBe(a.id);
    useEditor.getState().setTool('wire');
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().selectBoard(b.id);
    expect(useEditor.getState().selectedBoardId).toBe(b.id);
    useEditor.getState().clickBoardEdge(b.id,'west');
    expect(assemblyBoards(useEditor.getState().document).some(x=>x.joinedTo)).toBe(true);
    useEditor.getState().discardEditSession();
    expect(useEditor.getState().document).toEqual(before);
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().pendingEdgeJoin).toBeNull();
    expect(useEditor.getState().boardSelectionActive).toBe(false);
  });
  it('Accept preserves board changes and exits mode without lingering join icons',()=>{
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const [a,b]=assemblyBoards(useEditor.getState().document);
    useEditor.getState().selectBoard(a.id);
    useEditor.getState().clickBoardEdge(a.id,'east');
    useEditor.getState().clickBoardEdge(b.id,'west');
    useEditor.getState().acceptEditSession();
    expect(assemblyBoards(useEditor.getState().document).some(x=>x.joinedTo)).toBe(true);
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().pendingEdgeJoin).toBeNull();
    expect(useEditor.getState().boardSelectionActive).toBe(false);
  });
  it('Discard reverts wires and Accept keeps them without remaining in Wire mode',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:5,row:5});
    expect(useEditor.getState().document.wires).toHaveLength(1);
    useEditor.getState().discardEditSession();
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:5,row:5});
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().editSession).toBeNull();
  });
  it('applies S-menu face flipping within Move so Discard reverts and Accept keeps it',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'t',schematicPath:'t',cliVersion:'10',sheets:[],netCount:0,
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    useEditor.getState().flipSelectedComponent();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    expect(useEditor.getState().editSession?.kind).toBe('move');
    useEditor.getState().discardEditSession();
    expect(useEditor.getState().document.placements?.[0].side).toBe('top');
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    useEditor.getState().flipSelectedComponent();
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    expect(useEditor.getState().editSession).toBeNull();
  });
  it('moves, rotates and flips a selection rigidly, then discards the whole session',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'t',schematicPath:'t',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B'].map(id=>({
        id,reference:id,value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{},
      }))};
    doc.placements=[
      {componentId:'A',anchorHole:{column:8,row:8},
        rotationQuarterTurns:0,side:'top'},
      {componentId:'B',anchorHole:{column:10,row:8},
        rotationQuarterTurns:0,side:'top'},
    ];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().toggleComponentSelection('B');
    // Selection is independent. Explicitly enter Move before manipulating.
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().tool).toBe('select');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().editSession?.kind).toBe('move');
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().beginGroupGesture('move')).toBe(true);
    useEditor.getState().updateGroupGesture({kind:'translate',
      dx:doc.board.pitchMm*2,dz:0});
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    expect(useEditor.getState().document.placements?.map(p=>p.anchorHole.column))
      .toEqual([10,12]);
    expect(useEditor.getState().flipSelectedGroup()).toBe(true);
    expect(useEditor.getState().document.placements?.every(p=>p.side==='bottom'))
      .toBe(true);
    expect(useEditor.getState().beginGroupGesture('rotate')).toBe(true);
    useEditor.getState().updateGroupGesture({kind:'rotate',quarterTurns:1});
    expect(useEditor.getState().commitPlacementGesture()).toBe(true);
    useEditor.getState().discardEditSession();
    expect(useEditor.getState().document).toEqual(doc);
    expect(useEditor.getState().selectedComponentIds).toEqual([]);
  });
});

describe('edit-session completion and history safety',()=>{
  it('treats a standalone group flip as one command without entering a phantom Move mode',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:['A','B'].map(id=>({
        id,reference:id,value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{},
      }))};
    doc.placements=['A','B'].map((id,i)=>({
      componentId:id,anchorHole:{column:6+i*2,row:6},
      rotationQuarterTurns:0 as const,side:'top' as const,
    }));
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().toggleComponentSelection('B');
    expect(useEditor.getState().flipSelectedGroup()).toBe(true);
    expect(useEditor.getState().document.placements?.every(p=>p.side==='bottom')).toBe(true);
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().editSession).toBeNull();
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual(doc.placements);
  });

  it('accepts Move before confirmed Unplace, while leaving an explicit undo trail',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().editSession?.kind).toBe('move');
    expect(useEditor.getState().unplaceComponents(['A'])).toBe(1);
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().document.placements).toEqual([]);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements).toEqual(doc.placements);
  });

  it('does not exit Move mode for an unplace request with no removable component',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:['A','B'].map(id=>({id,reference:id,value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}))};
    doc.placements=[
      {componentId:'A',anchorHole:{column:6,row:6},side:'top',rotationQuarterTurns:0},
      {componentId:'B',anchorHole:{column:8,row:6},side:'top',rotationQuarterTurns:0,locked:true},
    ];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    const checkpoint=useEditor.getState().editSession;
    const history=useEditor.getState().history.length;
    expect(useEditor.getState().unplaceComponents(['B'])).toBe(0);
    expect(useEditor.getState().editSession).toBe(checkpoint);
    expect(useEditor.getState().history).toHaveLength(history);
    expect(useEditor.getState().tool).toBe('move');
    useEditor.getState().discardEditSession();
  });

  it('never changes history during a component gesture or wire-handle drag',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().renameProject('After');
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().beginPlacementGesture('A','move')).toBe(true);
    const before=useEditor.getState().history.length;
    useEditor.getState().undo();
    expect(useEditor.getState().history).toHaveLength(before);
    expect(useEditor.getState().document.name).toBe('After');
    expect(useEditor.getState().placementGesture).not.toBeNull();
    useEditor.getState().cancelPlacementGesture();
    useEditor.getState().acceptEditSession();
    useEditor.getState().setTool('wire');
    useEditor.getState().setWireHandleDragging(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.name).toBe('After');
    expect(useEditor.getState().wireHandleDragging).toBe(true);
    useEditor.getState().setWireHandleDragging(false);
    useEditor.getState().acceptEditSession();
  });
});

describe('strict mode invariants for structural and lock changes',()=>{
  it('rejects locking a component during Move rather than stranding a select tool with Move session',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:0,sheets:[],
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    const baseline=useEditor.getState().document;
    useEditor.getState().setSelectedPlacementLocked(true);
    expect(useEditor.getState().document).toBe(baseline);
    expect(useEditor.getState().editSession?.kind).toBe('move');
    expect(useEditor.getState().tool).toBe('move');
    useEditor.getState().acceptEditSession();
    useEditor.getState().selectComponent('A');
    useEditor.getState().setSelectedPlacementLocked(true);
    expect(useEditor.getState().document.placements?.[0].locked).toBe(true);
  });
  it('does not let board commands or renames alter a live pointer gesture',()=>{
    const doc=createDocument();
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    const baseline=useEditor.getState().document;
    useEditor.getState().renameProject('Wrong name');
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    expect(useEditor.getState().document).toBe(baseline);
    expect(useEditor.getState().document.name).toBe(doc.name);
    useEditor.getState().acceptEditSession();
  });
});

describe('Wire mode uses the selected target',()=>{
 it('accepts a selected wire and opens a real editing session immediately',()=>{
  useEditor.getState().setTool('wire');
  useEditor.getState().startWire({column:5,row:5});
  const id=useEditor.getState().activeWireId!;
  useEditor.getState().acceptEditSession();
  useEditor.getState().selectWire(id);
  expect(useEditor.getState().editSession).toBeNull();
  useEditor.getState().setTool('wire');
  expect(useEditor.getState().activeWireId).toBe(id);
  expect(useEditor.getState().editSession?.kind).toBe('wire');
  useEditor.getState().discardEditSession();
  expect(useEditor.getState().tool).toBe('select');
 });
 it('turns a selected hole into a new wire when W is activated',()=>{
  useEditor.getState().startWire({column:5,row:5});
  expect(useEditor.getState().document.wires).toHaveLength(0);
  useEditor.getState().setTool('wire');
  expect(useEditor.getState().editSession?.kind).toBe('wire');
  expect(useEditor.getState().document.wires).toHaveLength(1);
  useEditor.getState().discardEditSession();
  expect(useEditor.getState().document.wires).toHaveLength(0);
 });
});


describe('nested Undo/Redo within edit sessions',()=>{
  it('undoes an extrusion without deleting the previously accepted and saved wire',()=>{
    const editor=useEditor.getState();
    editor.setTool('wire');
    editor.startWire({column:5,row:5});
    editor.acceptEditSession();
    const original=useEditor.getState().document;
    const wire=original.wires[0];
    expect(wire).toBeDefined();
    useEditor.getState().markSaved(original,'fixture.protocad');
    useEditor.getState().selectWire(wire.id);
    useEditor.getState().setTool('wire');
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    const last=wire.points.at(-1)!;
    const extended={...wire,points:[...wire.points,
      [last[0]+original.board.pitchMm,last[1],last[2]] as [number,number,number]]};
    expect(useEditor.getState().commitWireDrag(extended)).toBe(true);
    expect(useEditor.getState().history).toHaveLength(1);
    expect(useEditor.getState().editSession?.undoHistory).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toEqual([wire]);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    expect(useEditor.getState().savedSnapshot).toBe(JSON.stringify(original));
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].points).toEqual(extended.points);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(2);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toEqual([wire]);
  });

  it('never crosses the global boundary when local history is exhausted',()=>{
    useEditor.getState().renameProject('Accepted project');
    const before=useEditor.getState().document;
    useEditor.getState().setTool('wire');
    useEditor.getState().undo();
    useEditor.getState().redo();
    expect(useEditor.getState().document).toBe(before);
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().discardEditSession();
    useEditor.getState().undo();
    expect(useEditor.getState().document.name).not.toBe('Accepted project');
  });

  it('undoes Move operations locally, then accepts the entire move as one global change',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'t',schematicPath:'t',cliVersion:'10',sheets:[],netCount:0,
      components:[{id:'A',reference:'A',value:'Part',footprint:'Test:Part',
        libraryId:'Test:Part',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'A',anchorHole:{column:6,row:6},
      rotationQuarterTurns:0,side:'top'}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    useEditor.getState().flipSelectedComponent();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    expect(useEditor.getState().history).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('top');
    useEditor.getState().redo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('bottom');
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.placements?.[0].side).toBe('top');
  });
});

describe('Board editing is a local transaction',()=>{
  it('starts from Browser selection, undoes a join locally, then commits one global edit',()=>{
    const editor=useEditor.getState();
    editor.addBoard(PERFBOARD_PRESETS[0]);
    const [a,b]=assemblyBoards(useEditor.getState().document);
    const before=useEditor.getState().document;
    const globalCount=useEditor.getState().history.length;
    useEditor.getState().selectBoard(a.id);
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    useEditor.getState().clickBoardEdge(a.id,'east');
    useEditor.getState().selectBoard(b.id);
    useEditor.getState().clickBoardEdge(b.id,'west');
    expect(useEditor.getState().document).not.toBe(before);
    expect(useEditor.getState().history).toHaveLength(globalCount);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(before);
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    useEditor.getState().redo();
    expect(assemblyBoards(useEditor.getState().document).some(board=>board.joinedTo))
      .toBe(true);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(globalCount+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(before);
  });
});

describe('Secondary board deletion',()=>{
  it('deletes the selected secondary board and restores it through Undo',()=>{
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const boards=assemblyBoards(useEditor.getState().document);
    const second=boards[1];
    expect(useEditor.getState().selectedBoardId).toBe(second.id);
    expect(useEditor.getState().removeBoard(second.id)).toBe(true);
    expect(assemblyBoards(useEditor.getState().document)).toHaveLength(1);
    useEditor.getState().undo();
    expect(assemblyBoards(useEditor.getState().document)).toHaveLength(2);
    expect(useEditor.getState().removeBoard(boards[0].id)).toBe(false);
  });
  it('keeps board removal within an edit session until Accept',()=>{
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const second=assemblyBoards(useEditor.getState().document)[1];
    const before=useEditor.getState().document;
    useEditor.getState().selectBoard(second.id);
    const count=useEditor.getState().history.length;
    expect(useEditor.getState().removeBoard(second.id)).toBe(true);
    expect(useEditor.getState().editSession?.kind).toBe('board-join');
    expect(useEditor.getState().history).toHaveLength(count);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(before);
    useEditor.getState().redo();
    expect(assemblyBoards(useEditor.getState().document)).toHaveLength(1);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(count+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toEqual(before);
  });
});

describe('camera framing requests are independent of Undo history',()=>{
  it('frames explicit board addition but never deletion, Undo or Redo',()=>{
    const initial=useEditor.getState().assemblyFrameRevision;
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const afterAdd=useEditor.getState().assemblyFrameRevision;
    expect(afterAdd).toBe(initial+1);
    const second=assemblyBoards(useEditor.getState().document)[1];
    expect(useEditor.getState().removeBoard(second.id)).toBe(true);
    expect(useEditor.getState().assemblyFrameRevision).toBe(afterAdd);
    useEditor.getState().undo();
    expect(assemblyBoards(useEditor.getState().document)).toHaveLength(2);
    expect(useEditor.getState().assemblyFrameRevision).toBe(afterAdd);
    useEditor.getState().redo();
    expect(assemblyBoards(useEditor.getState().document)).toHaveLength(1);
    expect(useEditor.getState().assemblyFrameRevision).toBe(afterAdd);
  });

  it('frames an explicit board rotation, but not local edit history changes',()=>{
    useEditor.getState().addBoard(PERFBOARD_PRESETS[0]);
    const second=assemblyBoards(useEditor.getState().document)[1];
    const beforeRotation=useEditor.getState().assemblyFrameRevision;
    expect(useEditor.getState().rotateBoard(second.id)).toBe(true);
    const afterRotation=useEditor.getState().assemblyFrameRevision;
    expect(afterRotation).toBe(beforeRotation+1);
    useEditor.getState().selectBoard(second.id);
    expect(useEditor.getState().removeBoard(second.id)).toBe(true);
    useEditor.getState().undo();
    useEditor.getState().redo();
    expect(useEditor.getState().assemblyFrameRevision).toBe(afterRotation);
  });
});
