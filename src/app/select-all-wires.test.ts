import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {useEditor} from './store';

beforeEach(()=>{
  const doc=createDocument();
  doc.wires=['a','b','c'].map((id,index)=>({
    id,diameterMm:.8,
    start:{boardId:'board-primary',hole:{column:index,row:3},face:'bottom' as const},
    end:{kind:'open' as const},
    points:[[index*2.54,-1.66,0],[index*2.54,-2.66,0]] as [number,number,number][],
  }));
  useEditor.getState().setDocument(doc);
});

describe('select all physical wires',()=>{
  it('selects all wires without changing document or creating an edit session',()=>{
    const original=useEditor.getState().document;
    useEditor.getState().selectAllWires();
    const state=useEditor.getState();
    expect(state.selectedWireIds).toEqual(['a','b','c']);
    expect(state.selectedWireId).toBeNull();
    expect(state.editSession).toBeNull();
    expect(state.document).toBe(original);
    expect(state.tool).toBe('select');
  });

  it('deletes the selected group atomically with one Undo checkpoint',()=>{
    const original=useEditor.getState().document;
    useEditor.getState().selectAllWires();
    useEditor.getState().deleteSelectedWires();
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().history).toHaveLength(1);
    expect(useEditor.getState().selectedWireIds).toEqual([]);
    useEditor.getState().undo();
    expect(useEditor.getState().document).toBe(original);
    expect(useEditor.getState().document.wires).toHaveLength(3);
  });

  it('replaces multi-selection with a single-wire selection and clears on deselect',()=>{
    useEditor.getState().selectAllWires();
    useEditor.getState().selectWire('b');
    expect(useEditor.getState().selectedWireIds).toEqual(['b']);
    expect(useEditor.getState().selectedWireId).toBe('b');
    useEditor.getState().clearSelection();
    expect(useEditor.getState().selectedWireIds).toEqual([]);
  });

  it('does not interrupt an active wiring transaction',()=>{
    useEditor.getState().setTool('wire');
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    useEditor.getState().selectAllWires();
    expect(useEditor.getState().selectedWireIds).toEqual([]);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    expect(useEditor.getState().notice).toMatch(/Accept or discard/);
  });
});
