import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import type {PhysicalWire} from '../wiring/model/wire';
import {useEditor} from './store';

beforeEach(()=>useEditor.getState().setDocument(createDocument()));

function twoWires():[PhysicalWire,PhysicalWire] {
  const project=createDocument(),board=assemblyBoards(project)[0];
  const [x5,,z]=boardHoleWorld(board,{column:5,row:5});
  const [x6]=boardHoleWorld(board,{column:6,row:5});
  const [x7]=boardHoleWorld(board,{column:7,row:5});
  const [x8]=boardHoleWorld(board,{column:8,row:5});
  const first:PhysicalWire={
    id:'w-first',diameterMm:.54,
    start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
    end:{kind:'open'},
    points:[[x5,.06,z],[x5,3,z],[x6,3,z]],
  };
  const second:PhysicalWire={
    id:'w-second',diameterMm:.54,
    start:{boardId:board.id,face:'top',hole:{column:8,row:5}},
    end:{kind:'open'},
    points:[[x8,.06,z],[x8,3,z],[x7,3,z]],
  };
  useEditor.getState().setDocument({...project,wires:[first,second]});
  return [first,second];
}
describe('join two open wires by clicking the second end',()=>{
  it('converts them to a single valid wire with both original board anchors',()=>{
    const [first,second]=twoWires();
    useEditor.getState().setTool('wire');
    useEditor.getState().selectWireVertex(first.id,first.points.length-1);
    expect(useEditor.getState().activeWireId).toBe(first.id);
    expect(useEditor.getState().joinOpenWireEnds(first.id,second.id)).toBe(true);
    const state=useEditor.getState();
    expect(state.document.wires).toHaveLength(1);
    expect(state.document.wires[0].id).toBe(first.id);
    expect(state.document.wires[0].start).toEqual(first.start);
    expect(state.document.wires[0].end)
      .toEqual({kind:'connected',anchor:second.start});
    expect(state.activeWireId).toBeNull();
    expect(isProjectDocument(state.document)).toBe(true);
    state.acceptEditSession();
    state.undo();
    expect(useEditor.getState().document.wires).toHaveLength(2);
  });
  it('rejects joining to itself or a missing target without mutating geometry',()=>{
    const [first]=twoWires();
    useEditor.getState().setTool('wire');
    useEditor.getState().selectWireVertex(first.id,first.points.length-1);
    const doc=useEditor.getState().document;
    expect(useEditor.getState().joinOpenWireEnds(first.id,first.id)).toBe(false);
    expect(useEditor.getState().joinOpenWireEnds(first.id,'nope')).toBe(false);
    expect(useEditor.getState().document).toBe(doc);
  });
});
