import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {useEditor} from './store';
import {cadCandidates,type CadIntersection} from '../cad-interaction/selection-resolver';

const hole=(column:number,row:number)=>({column,row});
beforeEach(()=>useEditor.getState().setDocument(createDocument()));

function connected(){
  useEditor.getState().setTool('wire');
  useEditor.getState().startWire(hole(5,5));
  expect(useEditor.getState().connectActiveWire(hole(9,5))).toBe(true);
  return useEditor.getState().document.wires[0];
}

describe('Phase 5.33 cutting and multi-segment selection',()=>{
  it('cuts a connected wire with one click, one document revision, and no second prompt',()=>{
    const wire=connected();
    const [x0,,z]=boardHoleWorld(assemblyBoards(useEditor.getState().document)[0],
      hole(5,5));
    const [x1]=boardHoleWorld(assemblyBoards(useEditor.getState().document)[0],
      hole(9,5));
    const midpoint=(x0+x1)/2;
    useEditor.getState().toggleWireCutMode();
    useEditor.getState().addWireCutAt(wire.id,1,[midpoint,wire.points[1][1],z],10,10);
    const after=useEditor.getState();
    expect(after.document.wires).toHaveLength(2);
    expect(after.wireCutDecision).toBeNull();
    expect(after.wireCutFirst).toBeNull();
    expect(after.document.wires.every(w=>w.end.kind==='open')).toBe(true);
    expect(after.history).toHaveLength(0);
    after.acceptEditSession();
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });
  it('supports shift-additive segments and double-click-like whole selection',()=>{
    const wire=connected();
    useEditor.getState().selectWire(wire.id,1);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([1]);
    useEditor.getState().selectWire(wire.id,2,true);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([1,2]);
    useEditor.getState().selectWire(wire.id,1,true);
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual([2]);
    useEditor.getState().selectWire(wire.id,undefined,false,true);
    expect(useEditor.getState().selectedWholeWire).toBe(true);
    expect(useEditor.getState().selectedWireSegmentIndex).toBeNull();
    expect(useEditor.getState().selectedWireSegmentIndices).toEqual(
      Array.from({length:wire.points.length-1},(_,i)=>i));
  });
  it('prioritizes actual wire geometry over drilled holes in Wire mode',()=>{
    const base=(pick:unknown,distance:number,instanceId?:number):CadIntersection=>({
      distance,object:{userData:{cadPick:pick}},instanceId,
    });
    const hits=[
      base({kind:'hole',boardId:'board-primary',columns:10,face:'top'},1.15,54),
      base({kind:'wire',id:'wire1',segmentIndex:2},1.05),
      base({kind:'component',id:'U1'},3.5),
    ];
    expect(cadCandidates(hits)[0].kind).toBe('wire');
    expect(cadCandidates(hits,true,'wire1')[0]).toEqual({
      kind:'wire',id:'wire1',segmentIndex:2,
    });
  });
});
