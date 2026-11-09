import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {displaceVertices} from '../wiring/engine/segments';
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
  useEditor.getState().setHoveredWireInsertion(wire.id,1,[x6,3,z]);
  expect(useEditor.getState().canStageHoveredWireVertex()).toBe(true);
  expect(useEditor.getState().stageHoveredWireVertex()).toBe(true);
  return {wire,before,inserted:useEditor.getState().document.wires[0],board,x6,z};
}

describe('S contextual wire vertex insertion',()=>{
  it('disables insertion near an endpoint and enables an interior hover',()=>{
    const wire=openRoute(),board=assemblyBoards(useEditor.getState().document)[0];
    const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
    const [x6]=boardHoleWorld(board,{column:6,row:5});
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
  it('clicking an inserted cube selects the actual interior vertex, not the open tip',()=>{
    const {wire,inserted}=addStraightVertex();
    useEditor.getState().selectWireVertex(wire.id,2);
    const state=useEditor.getState();
    expect(state.selectedWireVertexIndices).toEqual([2]);
    expect(state.activeWireId).toBeNull();
    expect(state.pendingWireVertex).toBeNull();
    expect(state.document.wires[0]).toEqual(inserted);
  });
  it('moves the inserted cube into a broad orthogonal offset and retains both endpoints',()=>{
    const {wire,inserted,board,x6,z}=addStraightVertex();
    useEditor.getState().selectWireVertex(wire.id,2);
    const delta:[number,number,number]=[0,0,board.definition.pitchMm];
    const shifted=displaceVertices(inserted,[2],delta);
    expect(shifted).not.toBeNull();
    const shiftedRun=shifted!.points.filter((point,index)=>{
      const next=shifted!.points[index+1];
      return next&&Math.abs(point[2]-(z+delta[2]))<.01&&
        Math.abs(next[2]-(z+delta[2]))<.01;
    });
    // Keep a broad elevated section, not a 1 mm tight jog.
    expect(shiftedRun).toHaveLength(2);
    const offsetLength=shiftedRun.reduce((sum,point)=>{
      const i=shifted!.points.indexOf(point);
      return sum+Math.abs(shifted!.points[i+1][0]-point[0]);
    },0);
    expect(offsetLength).toBeGreaterThan(board.definition.pitchMm);
    expect(useEditor.getState().commitWireSegmentDrag(shifted!,{
      indices:[],vertices:[2],delta,
    })).toBe(true);
    const result=useEditor.getState().document.wires[0];
    expect(result.points.at(-1)).toEqual(wire.points.at(-1));
    expect(result.points[0]).toEqual(wire.points[0]);
    expect(result.points.some(p=>Math.abs(p[0]-x6)<.01&&
      Math.abs(p[2]-(z+delta[2]))<.01)).toBe(true);
    // The chosen point stays editable on the offset plateau until Save.
    expect(redundantWireVertices(useEditor.getState().document)).toHaveLength(1);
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
