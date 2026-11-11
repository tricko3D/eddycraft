import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {useEditor} from './store';
import {electricalForProject} from '../domain/electrical';

const hole=(column:number,row:number)=>({column,row});
beforeEach(()=>useEditor.getState().setDocument(createDocument()));

function twoEndedWire(){
  useEditor.getState().setTool('wire');
  useEditor.getState().startWire(hole(5,5));
  expect(useEditor.getState().connectActiveWire(hole(8,5))).toBe(true);
  return useEditor.getState().document.wires[0];
}

describe('vertex and edge CAD selection',()=>{
  it('automatically shows extrusion on a new active wire and tracks its last point',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const before=useEditor.getState();
    expect(before.activeWireId).toBe(before.document.wires[0].id);
    expect(before.selectedWireVertexIndex)
      .toBe(before.document.wires[0].points.length-1);
    expect(before.selectedWireVertexIndices).toEqual([
      before.document.wires[0].points.length-1,
    ]);
    expect(before.extendActiveWire('up',1)).toBe(true);
    const after=useEditor.getState();
    expect(after.selectedWireVertexIndex)
      .toBe(after.document.wires[0].points.length-1);
    expect(after.activeWireId).toBe(before.activeWireId);
  });
  it('restores default extrusion when Pliers is turned off',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    useEditor.getState().toggleWireCutMode();
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().toggleWireCutMode();
    const state=useEditor.getState();
    expect(state.activeWireId).toBe(state.document.wires[0].id);
    expect(state.selectedWireVertexIndex).toBe(state.document.wires[0].points.length-1);
  });
  it('selects an open endpoint as extrusion, and an interior vertex as movement',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const wire=useEditor.getState().document.wires[0];
    useEditor.getState().selectWireVertex(wire.id,1);
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([1]);
    expect(useEditor.getState().activeWireId).toBe(wire.id);
    useEditor.getState().selectWireVertex(wire.id,0);
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([0]);
    expect(useEditor.getState().activeWireId).toBeNull();
  });
  it('Ctrl-adds edges and vertices while Shift selects a complete wire',()=>{
    const wire=twoEndedWire();
    useEditor.getState().selectWire(wire.id,1);
    useEditor.getState().selectWireVertex(wire.id,2,true);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([1]);
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([2]);
    useEditor.getState().selectWireVertex(wire.id,1,true);
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([1,2]);
    useEditor.getState().selectWire(wire.id,undefined,false,true);
    expect(useEditor.getState().selectedWholeWire).toBe(true);
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([]);
  });
});

describe('W on a hole with existing wire',()=>{
  it('offers disconnect, then activates the exact newly opened endpoint',()=>{
    const wire=twoEndedWire();
    const count=useEditor.getState().document.wires.length;
    useEditor.getState().requestWireAtHole(hole(8,5));
    expect(useEditor.getState().pendingDisconnectHole).not.toBeNull();
    expect(useEditor.getState().document.wires).toHaveLength(count);
    expect(useEditor.getState().disconnectWireAtHole(wire.id)).toBe(true);
    const state=useEditor.getState();
    expect(state.document.wires).toHaveLength(count);
    expect(state.document.wires[0].end.kind).toBe('open');
    expect(state.activeWireId).toBe(wire.id);
    expect(state.selectedWireVertexIndex).toBe(state.document.wires[0].points.length-1);
    expect(state.pendingDisconnectHole).toBeNull();
  });
  it('reverses a two-ended wire when disconnecting its starting anchor',()=>{
    const wire=twoEndedWire();
    useEditor.getState().requestWireAtHole(hole(5,5));
    expect(useEditor.getState().disconnectWireAtHole(wire.id)).toBe(true);
    const changed=useEditor.getState().document.wires[0];
    expect(changed.start.hole).toEqual({column:8,row:5});
    expect(changed.end.kind).toBe('open');
    expect(changed.points[0]).toEqual(wire.points.at(-1));
    expect(changed.points.at(-1)).toEqual(wire.points[1]);
    expect(changed.points.length).toBe(wire.points.length-1);
  });
  it('does not offer disconnect when a hole contains only an unfinished wire',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire(hole(5,5));
    const wire=useEditor.getState().document.wires[0];
    useEditor.getState().requestWireAtHole({...hole(5,5),side:'top'});
    const state=useEditor.getState();
    expect(state.document.wires).toHaveLength(1);
    expect(state.pendingDisconnectHole).toBeNull();
    expect(state.disconnectWireAtHole(wire.id)).toBe(false);
  });

});

describe('finished wire entry and hole-based branching',()=>{
  it('opens a finished selected wire through W with an interior segment gizmo target',()=>{
    const wire=twoEndedWire();
    useEditor.getState().acceptEditSession();
    useEditor.getState().selectWire(wire.id);
    useEditor.getState().setTool('wire');
    const state=useEditor.getState();
    expect(state.editSession?.kind).toBe('wire');
    expect(state.selectedWireId).toBe(wire.id);
    expect(state.selectedWireSegmentIndex).toBeGreaterThanOrEqual(1);
    expect(state.selectedWireSegmentIndices).toContain(state.selectedWireSegmentIndex);
  });
  it('offers a choice at an occupied hole and starts immediately on its unused face',()=>{
    const original=twoEndedWire();
    useEditor.getState().requestWireAtHole({...hole(5,5),side:'top'});
    expect(useEditor.getState().pendingDisconnectHole).not.toBeNull();
    useEditor.getState().startWire({...hole(5,5),side:'top'});
    expect(useEditor.getState().document.wires).toHaveLength(1);
    useEditor.getState().startWire({...hole(5,5),side:'bottom'});
    const state=useEditor.getState();
    expect(state.document.wires).toHaveLength(2);
    const underside=state.document.wires[1];
    expect(underside.start.face).toBe('bottom');
    expect(underside.start.hole).toEqual(original.start.hole);
    expect(electricalForProject(state.document).groups['wire:'+underside.id])
      .toBe(electricalForProject(state.document).groups['wire:'+original.id]);
    useEditor.getState().finishCurrentWire();
    useEditor.getState().startWire({...hole(5,5),side:'bottom'});
    expect(useEditor.getState().document.wires).toHaveLength(2);
    expect(useEditor.getState().pendingDisconnectHole).toBeNull();
  });
  it('finishes another top wire at an occupied hole from a distinct approach',()=>{
    twoEndedWire();
    useEditor.getState().startWire({...hole(5,7),side:'top'});
    expect(useEditor.getState().connectActiveWire({...hole(5,5),side:'top'})).toBe(true);
    expect(useEditor.getState().document.wires.at(-1)?.end.kind).toBe('connected');
  });
  it('offers an endpoint disconnect target inside an active wire edit',()=>{
    const wire=twoEndedWire();
    useEditor.getState().selectWireVertex(wire.id,wire.points.length-1);
    const state=useEditor.getState();
    expect(state.pendingDisconnectHole).toMatchObject({
      column:8,row:5,side:'top',
    });
  });
});

