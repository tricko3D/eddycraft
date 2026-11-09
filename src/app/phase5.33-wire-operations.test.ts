import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {useEditor} from './store';
import {canResolveDoubleCut} from '../wiring/engine/cutting';

const hole=(column:number,row:number,side:'top'|'bottom'='top')=>({column,row,side});

beforeEach(()=>useEditor.getState().setDocument(createDocument()));

describe('Phase 5.33 physical editor integration',()=>{
  it('connects real holes by one-bend route and accepts one undoable revision',()=>{
    const editor=useEditor.getState();
    editor.setTool('wire');
    editor.startWire(hole(5,5));
    const id=useEditor.getState().activeWireId;
    expect(id).toBeTruthy();
    expect(useEditor.getState().document.wires[0].start).toEqual({
      boardId:'board-primary',hole:{column:5,row:5},face:'top',
    });
    expect(useEditor.getState().connectActiveWire(hole(8,7))).toBe(true);
    const during=useEditor.getState();
    expect(during.activeWireId).toBeNull();
    expect(during.document.wires[0].end).toEqual({kind:'connected',anchor:{
      boardId:'board-primary',hole:{column:8,row:7},face:'top',
    }});
    expect(during.history).toHaveLength(0);
    expect(isProjectDocument(JSON.parse(JSON.stringify(during.document)))).toBe(true);
    during.acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].id).toBe(id);
  });
  it('reopens a completed wire without persisting a fake net assignment',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const id=useEditor.getState().activeWireId!;
    expect(useEditor.getState().connectActiveWire(hole(8,5))).toBe(true);
    expect(useEditor.getState().reopenWireEnd(id)).toBe(true);
    const wire=useEditor.getState().document.wires[0];
    expect(wire.end).toEqual({kind:'open'});
    expect('netId' in wire).toBe(false);
    expect(useEditor.getState().activeWireId).toBe(id);
  });
  it('cuts two grid points while preserving anchored open outer sections',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    expect(useEditor.getState().connectActiveWire(hole(8,5))).toBe(true);
    const state=useEditor.getState(),wire=state.document.wires[0];
    const board=assemblyBoards(state.document)[0];
    const y=wire.points[1][1];
    const [x1,,z]=boardHoleWorld(board,hole(6,5));
    const [x2]=boardHoleWorld(board,hole(7,5));
    state.toggleWireCutMode();
    state.addWireCutAt(wire.id,1,[x1,y,z],120,130,true);
    state.addWireCutAt(wire.id,1,[x2,y,z],130,130);
    expect(useEditor.getState().wireCutDecision).not.toBeNull();
    expect(useEditor.getState().resolveWireCut('delete-middle')).toBe(true);
    const pieces=useEditor.getState().document.wires;
    expect(pieces).toHaveLength(2);
    expect(pieces.every(item=>item.end.kind==='open')).toBe(true);
    expect(pieces.every(item=>item.start.boardId==='board-primary')).toBe(true);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });
  it('offers a connected middle cut only when both physical holes validate',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    expect(useEditor.getState().connectActiveWire(hole(8,5))).toBe(true);
    const project=useEditor.getState().document;
    const original=project.wires[0];
    const board=assemblyBoards(project)[0];
    const [x1,,z]=boardHoleWorld(board,hole(6,5));
    const [x2]=boardHoleWorld(board,hole(7,5));
    const at=original.points[1][1];
    const first={boardId:board.id,hole:{column:6,row:5},face:'top' as const};
    const second={boardId:board.id,hole:{column:7,row:5},face:'top' as const};
    const cut={first:1,second:1,firstPoint:[x1,at,z] as const,
      secondPoint:[x2,at,z] as const,
      anchors:[first,second] as [typeof first,typeof second]};
    expect(canResolveDoubleCut(project,original,cut,'delete-middle')).toBe(true);
    expect(canResolveDoubleCut(project,original,cut,'connect-middle')).toBe(true);
    expect(canResolveDoubleCut(project,original,{
      ...cut,anchors:[null,null],
    },'connect-middle')).toBe(false);
  });
  it('keeps an isolated middle wire explicitly connected and electrically unassigned',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    expect(useEditor.getState().connectActiveWire(hole(8,5))).toBe(true);
    const state=useEditor.getState(),wire=state.document.wires[0];
    const board=assemblyBoards(state.document)[0];
    const [x1,,z]=boardHoleWorld(board,hole(6,5));
    const [x2]=boardHoleWorld(board,hole(7,5));
    const y=wire.points[1][1];
    state.toggleWireCutMode();
    state.addWireCutAt(wire.id,1,[x1,y,z],120,130,true);
    state.addWireCutAt(wire.id,1,[x2,y,z],130,130);
    expect(useEditor.getState().resolveWireCut('connect-middle')).toBe(true);
    const pieces=useEditor.getState().document.wires;
    expect(pieces).toHaveLength(3);
    expect(pieces[2].end.kind).toBe('connected');
    expect(pieces[2].start.hole).toEqual({column:6,row:5});
    expect('netId' in pieces[2]).toBe(false);
  });
});
