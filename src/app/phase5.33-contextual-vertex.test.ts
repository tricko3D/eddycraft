import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {snappedWireVertex} from '../wiring/engine/segments';
import {redundantWireVertices} from '../wiring/engine/redundant-vertices';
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

function addStraightVertex(){
  const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
  const [x6,,z]=boardHoleWorld(board,{column:6,row:5});
  const before=useEditor.getState().document;
  useEditor.getState().toggleWireVertexMode();
  useEditor.getState().setHoveredWireInsertion(wire.id,1,[x6,3,z]);
  expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
  expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
  return {wire,before,inserted:useEditor.getState().document.wires[0],board,x6,z};
}

describe('Pencil wire vertex insertion',()=>{
  it('disables insertion near an endpoint and enables an interior hover',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
    const [x6]=boardHoleWorld(board,{column:6,row:5});
    useEditor.getState().toggleWireVertexMode();
    useEditor.getState().setHoveredWireInsertion(wire.id,1,[x5+.02,3,z]);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(false);
    useEditor.getState().setHoveredWireInsertion(wire.id,1,[x6,3,z]);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
  });
  it('commits a straight vertex that survives clicking empty space',()=>{
    const {wire,before,inserted,x6,z}=addStraightVertex();
    expect(useEditor.getState().document).not.toBe(before);
    expect(inserted.points).toHaveLength(wire.points.length+1);
    expect(inserted.points[2][0]).toBeCloseTo(x6);
    expect(inserted.points[2][2]).toBeCloseTo(z);
    expect(useEditor.getState().pendingWireVertex).toBeNull();
    expect(useEditor.getState().selectedWireVertexIndex).toBeNull();
    expect(useEditor.getState().selectedWireVertexIndices).toEqual([]);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([]);
    expect(useEditor.getState().activeWireId).toBeNull();
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(1);
    useEditor.getState().clearSelection();
    const after=useEditor.getState();
    expect(after.selectedWireId).toBeNull();
    expect(after.document.wires[0]).toEqual(inserted);
    expect(redundantWireVertices(after.document)).toHaveLength(1);
    expect(after.editSession?.kind).toBe('wire');
  });
  it('the Wire checkmark opens a merge review rather than silently exiting',()=>{
    const {inserted}=addStraightVertex();
    const before=useEditor.getState().document;
    useEditor.getState().acceptEditSession();
    const reviewing=useEditor.getState();
    expect(reviewing.saveMergeReview?.vertices).toHaveLength(1);
    expect(reviewing.editSession?.kind).toBe('wire');
    expect(reviewing.document).toBe(before);
    expect(reviewing.document.wires[0]).toEqual(inserted);
    expect(reviewing.history).toHaveLength(0);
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
    expect(after.document).toBe(document);
  });
  it('straight vertices are visible but cannot be selected or pulled',()=>{
    const {wire,inserted}=addStraightVertex();
    useEditor.getState().cancelWireVertexMode();
    const before=useEditor.getState();
    useEditor.getState().selectWireVertex(wire.id,2);
    const state=useEditor.getState();
    expect(state.selectedWireVertexIndices).toEqual(before.selectedWireVertexIndices);
    expect(state.selectedWireVertexIndex).toBe(before.selectedWireVertexIndex);
    expect(state.activeWireId).toBe(before.activeWireId);
    expect(state.document.wires[0]).toEqual(inserted);
  });
  it('Pencil snaps a hovered point to the drilled board pitch',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x6,,z]=boardHoleWorld(board,{column:6,row:5});
    const snapped=snappedWireVertex(useEditor.getState().document,wire,1,
      [x6+.15,3,z]);
    expect(snapped).not.toBeNull();
    expect(snapped![0]).toBeCloseTo(x6);
    expect(snapped![1]).toBeCloseTo(3);
    expect(snapped![2]).toBeCloseTo(z);
  });
  it('Pencil and Pliers are exclusive, first exit keeps the Wire session',()=>{
    openRoute();
    useEditor.getState().toggleWireVertexMode();
    expect(useEditor.getState().wireVertexMode).toBe(true);
    expect(useEditor.getState().wireCutMode).toBe(false);
    useEditor.getState().toggleWireCutMode();
    expect(useEditor.getState().wireVertexMode).toBe(false);
    expect(useEditor.getState().wireCutMode).toBe(true);
    useEditor.getState().cancelWireCut();
    expect(useEditor.getState().wireCutMode).toBe(false);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    useEditor.getState().toggleWireVertexMode();
    useEditor.getState().cancelWireVertexMode();
    expect(useEditor.getState().wireVertexMode).toBe(false);
    expect(useEditor.getState().editSession?.kind).toBe('wire');
  });
  it('canceling the checkmark review returns to Wire editing with both geometry and history intact',()=>{
    addStraightVertex();
    const before=useEditor.getState().document;
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().saveMergeReview?.vertices).toHaveLength(1);
    useEditor.getState().setSaveMergeReview(null);
    const after=useEditor.getState();
    expect(after.document).toBe(before);
    expect(after.editSession?.kind).toBe('wire');
    expect(after.history).toHaveLength(0);
    expect(redundantWireVertices(after.document)).toHaveLength(1);
    after.acceptEditSession();
    expect(useEditor.getState().saveMergeReview?.vertices).toHaveLength(1);
  });
  it('confirming merge accepts one atomic Wire edit without saving the project file',()=>{
    const {wire}=addStraightVertex();
    const savedSnapshot=useEditor.getState().savedSnapshot;
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().confirmWireEditMerge()).toBe(true);
    const after=useEditor.getState();
    expect(after.document.wires[0].points).toEqual(wire.points);
    expect(redundantWireVertices(after.document)).toHaveLength(0);
    expect(after.saveMergeReview).toBeNull();
    expect(after.editSession).toBeNull();
    expect(after.tool).toBe('select');
    expect(after.history).toHaveLength(1);
    expect(after.projectPath).toBeNull();
    expect(after.savedSnapshot).toBe(savedSnapshot);
    expect(after.notice).toContain('Merged 1 straight vertex');
    after.undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].points).toEqual(wire.points);
  });
  it('two unbent Pencil vertices trigger one review and merge both on checkmark confirmation',()=>{
    const {wire,board,z}=addStraightVertex();
    const [x7]=boardHoleWorld(board,{column:7,row:5});
    useEditor.getState().setHoveredWireInsertion(wire.id,2,[x7,3,z]);
    expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
    expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(2);
    const before=useEditor.getState().document;
    useEditor.getState().acceptEditSession();
    const reviewing=useEditor.getState();
    expect(reviewing.saveMergeReview?.vertices).toHaveLength(2);
    expect(reviewing.document).toBe(before);
    expect(reviewing.editSession?.kind).toBe('wire');
    expect(reviewing.confirmWireEditMerge()).toBe(true);
    const after=useEditor.getState();
    expect(after.document.wires[0].points).toEqual(wire.points);
    expect(after.document.wires[0].id).toBe(wire.id);
    expect(redundantWireVertices(after.document)).toHaveLength(0);
    expect(after.saveMergeReview).toBeNull();
    expect(after.editSession).toBeNull();
    expect(after.history).toHaveLength(1);
    expect(after.projectPath).toBeNull();
    expect(after.notice).toContain('Merged 2 straight vertices');
  });
  it('accepting an edit with no redundant vertices closes without a review',()=>{
    openRoute();
    useEditor.getState().acceptEditSession();
    const after=useEditor.getState();
    expect(after.editSession).toBeNull();
    expect(after.saveMergeReview).toBeNull();
    expect(after.history).toHaveLength(1);
  });
});
