import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {useEditor} from './store';

describe('Phase 7 V2 manual joinery transactions',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));

  it('paints and persists cardinal solder chains with undo and redo',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().toggleWireBridgeMode();
    const hole=(column:number,row:number)=>({column,row,side:'bottom' as const});
    useEditor.getState().startWire(hole(3,3));
    useEditor.getState().startWire(hole(4,3));
    let state=useEditor.getState();
    expect(state.document.wires).toHaveLength(1);
    expect(state.document.wires[0].solderBridgeStart?.hole).toEqual({column:3,row:3});
    useEditor.getState().startWire(hole(4,4));
    expect(useEditor.getState().document.wires).toHaveLength(2);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires).toHaveLength(2);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().document.wires).toHaveLength(2);
  });

  it('does not accept diagonal solder bridges or append illegal history',()=>{
    useEditor.getState().setTool('wire');
    useEditor.getState().toggleWireBridgeMode();
    const hole=(column:number,row:number)=>({column,row,side:'bottom' as const});
    useEditor.getState().startWire(hole(3,3));
    const before=useEditor.getState().document;
    useEditor.getState().startWire(hole(4,4));
    expect(useEditor.getState().document).toBe(before);
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });

  it('toggles bounded exposed intervals without changing the conductor geometry',()=>{
    const doc=createDocument();
    const board=assemblyBoards(doc)[0];
    const at=(column:number,row:number)=>boardHoleWorld(board,{column,row});
    const a=at(3,3),b=at(7,3);
    const surface=-board.definition.thicknessMm-.06,level=surface-.78;
    doc.wires=[{id:'wire-a',diameterMm:.54,
      start:{boardId:board.id,face:'bottom',hole:{column:3,row:3}},
      end:{kind:'connected',anchor:{
        boardId:board.id,face:'bottom',hole:{column:7,row:3}}},
      points:[[a[0],surface,a[2]],[a[0],level,a[2]],
        [b[0],level,b[2]],[b[0],surface,b[2]]],
    }];
    useEditor.getState().setDocument(doc);
    useEditor.getState().setTool('wire');
    useEditor.getState().toggleWireStripMode();
    const midpoint:[number,number,number]=[(a[0]+b[0])/2,level,a[2]];
    useEditor.getState().stripWireAt('wire-a',1,midpoint);
    const changed=useEditor.getState().document.wires[0];
    expect(changed.exposedIntervals).toEqual([{segmentIndex:1,startT:0,endT:1}]);
    expect(changed.points).toEqual(doc.wires[0].points);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].exposedIntervals).toBeUndefined();
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires[0].exposedIntervals).toHaveLength(1);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
  });
});


describe('Manual shared solder holes',()=>{
  it('adds four cardinal wires through the normal editor and refuses a fifth',()=>{
    useEditor.getState().setDocument(createDocument());
    useEditor.getState().setTool('wire');
    const hole=(column:number,row:number)=>({column,row,side:'bottom' as const});
    for(const [column,row] of [[3,5],[7,5],[5,3],[5,7]]){
      useEditor.getState().startWire(hole(5,5),true);
      expect(useEditor.getState().activeWireId).not.toBeNull();
      expect(useEditor.getState().connectActiveWire(hole(column,row))).toBe(true);
    }
    expect(useEditor.getState().document.wires).toHaveLength(4);
    useEditor.getState().startWire(hole(5,5),true);
    expect(useEditor.getState().document.wires).toHaveLength(4);
    expect(useEditor.getState().notice).toContain('four wires');
  });
});
