import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {useEditor} from './store';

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
    expect(useEditor.getState().wireCutFirst).toBeNull();
    const pieces=useEditor.getState().document.wires;
    expect(pieces).toHaveLength(2);
    expect(pieces.every(item=>item.end.kind==='open')).toBe(true);
    expect(pieces.every(item=>item.start.boardId==='board-primary')).toBe(true);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().history).toHaveLength(1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });
  it('single cut on an open wire keeps only the anchored section, without a dialog',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const state=useEditor.getState(),wire=state.document.wires[0];
    const board=assemblyBoards(state.document)[0];
    const [x6,,z]=boardHoleWorld(board,hole(6,5));
    const [x8]=boardHoleWorld(board,hole(8,5));
    const extended={...wire,points:[wire.points[0],
      [wire.points[0][0],3,wire.points[0][2]],[x8,3,z]] as typeof wire.points};
    expect(state.commitWireDrag(extended)).toBe(true);
    state.toggleWireCutMode();
    state.addWireCutAt(wire.id,1,[x6,3,z],120,130);
    const result=useEditor.getState();
    expect(result.document.wires).toHaveLength(1);
    expect(result.document.wires[0].start).toEqual(wire.start);
    expect(result.document.wires[0].points.at(-1)![0]).toBeLessThan(x6);
    expect(result.wireCutFirst).toBeNull();
  });
  it('automatically removes the floating middle and far tail of an open wire',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const state=useEditor.getState();
    const wire=state.document.wires[0];
    // A longer open wire needs two valid grid intersections.
    const board=assemblyBoards(state.document)[0];
    const [x6,,z]=boardHoleWorld(board,hole(6,5));
    const [x7]=boardHoleWorld(board,hole(7,5));
    const [x8]=boardHoleWorld(board,hole(8,5));
    const extended={...wire,points:[wire.points[0],
      [wire.points[0][0],3,wire.points[0][2]],
      [x8,3,z]] as typeof wire.points};
    expect(useEditor.getState().commitWireDrag(extended)).toBe(true);
    const before=useEditor.getState().document.wires[0];
    useEditor.getState().toggleWireCutMode();
    useEditor.getState().addWireCutAt(before.id,1,[x6,3,z],120,130,true);
    useEditor.getState().addWireCutAt(before.id,1,[x7,3,z],130,130);
    const after=useEditor.getState();
    expect(after.wireCutFirst).toBeNull();
    expect(after.document.wires).toHaveLength(1);
    expect(after.document.wires[0].start).toEqual(before.start);
    expect(after.document.wires[0].end.kind).toBe('open');
  });
});
