import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {useEditor} from './store';
import {contextualWCommand} from './contextual-w';
import {selectionTarget} from '../editor/selection';

describe('Phase 5.33 selection / editor separation',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));

  it('selects a drilled hole without creating or changing project geometry',()=>{
    const original=useEditor.getState().document;
    const hole={column:3,row:4,side:'bottom' as const};
    useEditor.getState().selectHole(hole);
    const state=useEditor.getState();
    expect(state.document).toBe(original);
    expect(state.history).toHaveLength(0);
    expect(state.selectedHole).toEqual(hole);
    expect(contextualWCommand(selectionTarget(state))).toBe('start-wire');
    state.setTool('wire');
    expect(useEditor.getState().document.wires).toHaveLength(1);
    expect(useEditor.getState().document.wires[0].points[0][1]).toBeLessThan(0);
  });

  it('does not interpret selecting a wire segment as active extrusion',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({column:2,row:2});
    const id=useEditor.getState().activeWireId!;
    useEditor.getState().finishCurrentWire();
    const before=useEditor.getState().document;
    const historyLength=useEditor.getState().history.length;
    useEditor.getState().selectWire(id,0);
    expect(useEditor.getState().selectedWireId).toBe(id);
    expect(useEditor.getState().selectedWireSegmentIndex).toBe(0);
    expect(useEditor.getState().activeWireId).toBeNull();
    expect(useEditor.getState().document).toBe(before);
    expect(useEditor.getState().history).toHaveLength(historyLength);
  });

  it('still permits explicit board selection through the Assembly Browser',()=>{
    const original=useEditor.getState().document;
    useEditor.getState().selectBoard();
    expect(useEditor.getState().boardSelectionActive).toBe(true);
    expect(useEditor.getState().document).toBe(original);
  });
});
