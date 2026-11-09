import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {snappedWireVertex} from '../wiring/engine/segments';
import {redundantWireVertices,mergeRedundantWireVertices}
  from '../wiring/engine/redundant-vertices';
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
  it('survives accepting the edit session until Save & Merge All',()=>{
    const {inserted}=addStraightVertex();
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().document.wires[0]).toEqual(inserted);
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(1);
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
  it('canceling a review preserves every straight vertex',()=>{
    addStraightVertex();
    const before=useEditor.getState().document;
    const candidates=redundantWireVertices(before);
    useEditor.getState().setSaveMergeReview({vertices:candidates,activeIndex:0});
    useEditor.getState().setSaveMergeReview(null);
    expect(useEditor.getState().document).toBe(before);
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(1);
  });
  it('the cleanup revision is undoable after an accepted wire session',()=>{
    addStraightVertex();
    useEditor.getState().acceptEditSession();
    const before=useEditor.getState().document;
    const merged=mergeRedundantWireVertices(before);
    expect(useEditor.getState().markSavedMerged(before,merged,
      '/tmp/review.protocad')).toBe(true);
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(0);
    useEditor.getState().undo();
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(1);
    useEditor.getState().redo();
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(0);
  });
  it('Save & Merge All updates the live document even during an active Wire edit',()=>{
    const {wire}=addStraightVertex();
    const before=useEditor.getState().document;
    expect(redundantWireVertices(before)).toHaveLength(1);
    const cleaned=mergeRedundantWireVertices(before);
    const review=redundantWireVertices(before);
    useEditor.getState().setSaveMergeReview({vertices:review,activeIndex:0,saving:true});
    expect(useEditor.getState().markSavedMerged(
      before,cleaned,'/tmp/save-review.protocad')).toBe(true);
    const saved=useEditor.getState();
    expect(saved.document.wires[0].points).toEqual(wire.points);
    expect(redundantWireVertices(saved.document)).toHaveLength(0);
    expect(saved.saveMergeReview).toBeNull();
    expect(saved.savedSnapshot).toBe(JSON.stringify(cleaned));
    saved.acceptEditSession();
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(0);
  });
  it('merges straight vertices on Save without changing true bends',()=>{
    const {wire,inserted}=addStraightVertex();
    const beforeSave=useEditor.getState().document;
    const merged=mergeRedundantWireVertices(beforeSave);
    expect(merged.wires[0].points).toEqual(wire.points);
    expect(inserted.points.length).toBeGreaterThan(merged.wires[0].points.length);
    useEditor.getState().setSaveMergeReview({
      vertices:redundantWireVertices(beforeSave),activeIndex:0,
    });
    expect(useEditor.getState().document).toBe(beforeSave);
    expect(useEditor.getState().markSavedMerged(beforeSave,merged,'/tmp/test.protocad'))
      .toBe(true);
    const state=useEditor.getState();
    expect(state.saveMergeReview).toBeNull();
    expect(state.document.wires[0].points).toEqual(wire.points);
    expect(state.savedSnapshot).toBe(JSON.stringify(merged));
    expect(state.projectPath).toBe('/tmp/test.protocad');
  });
});
