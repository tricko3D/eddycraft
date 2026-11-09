import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {previewInsertedVertex,displaceVertices} from '../wiring/engine/segments';
import {useEditor} from './store';

beforeEach(()=>useEditor.getState().setDocument(createDocument()));

function openRoute(){
  const editor=useEditor.getState(),board=assemblyBoards(editor.document)[0];
  editor.setTool('wire');
  editor.startWire({column:5,row:5});
  const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
  const [x8]=boardHoleWorld(board,{column:8,row:5});
  const current=useEditor.getState().document.wires[0];
  expect(useEditor.getState().commitWireDrag({...current,points:[
    [x5,.06,z],[x5,3,z],[x8,3,z],
  ]})).toBe(true);
  return useEditor.getState().document.wires[0];
}

describe('S contextual wire vertex insertion',()=>{
  it('disables insertion near a segment endpoint and enables an interior hover',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
    const [x6]=boardHoleWorld(board,{column:6,row:5});
    const editor=useEditor.getState();
    editor.setHoveredWireInsertion(wire.id,1,[x5+.02,3,z]);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(false);
    editor.setHoveredWireInsertion(wire.id,1,[x6,3,z]);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
  });
  it('shows a transient cube without saving an unmodified collinear vertex',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x6,,z]=boardHoleWorld(board,{column:6,row:5});
    const editor=useEditor.getState();
    editor.setHoveredWireInsertion(wire.id,1,[x6,3,z]);
    const untouched=useEditor.getState().document;
    editor.setShortcutOpen(true);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
    expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
    const pending=useEditor.getState().pendingWireVertex!;
    expect(pending.point[0]).toBeCloseTo(x6);
    expect(pending.point[1]).toBeCloseTo(3);
    expect(pending.point[2]).toBeCloseTo(z);
    expect(useEditor.getState().selectedWireVertexIndex).toBe(2);
    expect(useEditor.getState().document).toBe(untouched);
    useEditor.getState().clearSelection();
    expect(useEditor.getState().pendingWireVertex).toBeNull();
    expect(useEditor.getState().selectedWireId).toBeNull();
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    expect(useEditor.getState().document).toBe(untouched);
  });
  it('keeps the original extrusion tip selected when clicking empty space',()=>{
    const wire=openRoute();
    const editor=useEditor.getState();
    expect(editor.activeWireId).toBe(wire.id);
    expect(editor.selectedWireVertexIndex).toBe(wire.points.length-1);
    const document=editor.document;
    editor.clearSelection();
    const after=useEditor.getState();
    expect(after.activeWireId).toBe(wire.id);
    expect(after.selectedWireVertexIndex).toBe(wire.points.length-1);
    expect(after.editSession?.kind).toBe('wire');
    expect(after.document).toBe(document);
  });
  it('clicking the staged cube keeps it selected instead of activating the original wire tip',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x6,,z]=boardHoleWorld(board,{column:6,row:5});
    useEditor.getState().setHoveredWireInsertion(wire.id,1,[x6,3,z]);
    expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
    const before=useEditor.getState();
    expect(before.pendingWireVertex?.segmentIndex).toBe(1);
    // The staged vertex is index 2 in the preview, but index 2 is the
    // original wire's open endpoint. Clicking must not select that endpoint.
    before.selectWireVertex(wire.id,2);
    const after=useEditor.getState();
    expect(after.pendingWireVertex).toEqual(before.pendingWireVertex);
    expect(after.selectedWireVertexIndices).toEqual([2]);
    expect(after.selectedWireSegmentIndices).toEqual([]);
    expect(after.selectedWireSegmentIndex).toBeNull();
    expect(after.activeWireId).toBeNull();
    expect(after.document).toBe(before.document);
  });
  it('commits a new bend only after moving the staged vertex',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x6,,z]=boardHoleWorld(board,{column:6,row:5});
    useEditor.getState().setHoveredWireInsertion(wire.id,1,[x6,3,z]);
    expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
    const pending=useEditor.getState().pendingWireVertex!;
    // Reproduce clicking the actual cube before grabbing its move arrows.
    useEditor.getState().selectWireVertex(wire.id,pending.segmentIndex+1);
    expect(useEditor.getState().pendingWireVertex).toEqual(pending);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([]);
    const virtual=previewInsertedVertex(wire,pending.segmentIndex,pending.point)!;
    const delta:[number,number,number]=[0,0,board.definition.pitchMm];
    const shifted=displaceVertices(virtual,[2],delta);
    expect(shifted).not.toBeNull();
    // Only a small local jog may move off the original straight run.
    // The long conductor on both sides of the inserted point stays fixed.
    const shiftedRun=shifted!.points.filter((point,index)=>{
      const next=shifted!.points[index+1];
      return next&&Math.abs(point[2]-(pending.point[2]+delta[2]))<.01&&
        Math.abs(next[2]-(pending.point[2]+delta[2]))<.01;
    });
    expect(shiftedRun).toHaveLength(1);
    const localRunIndex=shifted!.points.indexOf(shiftedRun[0]);
    expect(Math.abs(shifted!.points[localRunIndex+1][0]-shiftedRun[0][0]))
      .toBeLessThan(2);
    expect(useEditor.getState().commitWireSegmentDrag(shifted!,{
      indices:[],vertices:[2],delta,
    })).toBe(true);
    const after=useEditor.getState();
    expect(after.pendingWireVertex).toBeNull();
    expect(after.document.wires[0].points.length).toBeGreaterThan(wire.points.length);
    expect(after.document.wires[0].start).toEqual(wire.start);
    // Moving one inserted vertex must not translate the original entire
    // horizontal run: the old elbow and the open tip stay where they were.
    expect(after.document.wires[0].points[0]).toEqual(wire.points[0]);
    expect(after.document.wires[0].points.at(-1)).toEqual(wire.points.at(-1));
    expect(after.document.wires[0].points.some(p=>
      p.every((value,i)=>Math.abs(value-wire.points[1][i])<.01))).toBe(true);
    expect(after.document.wires[0].points.some(p=>
      Math.abs(p[0]-pending.point[0])<.01 &&
      Math.abs(p[1]-pending.point[1])<.01 &&
      Math.abs(p[2]-(pending.point[2]+delta[2]))<.01)).toBe(true);
  });
});
