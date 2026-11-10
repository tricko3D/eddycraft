import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument,holePosition} from '../domain/document';
import {isDocumentDirty,useEditor} from './store';

function documentWithTargets(){
  const doc=createDocument();
  doc.kicad={
    sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',
    cliVersion:'10',sheets:[],netCount:0,
    components:['A','B','C'].map(id=>({
      id,reference:id,value:'Device',footprint:'Test:Device',
      libraryId:'Device:Test',sheetPath:'/',pins:{},
    })),
  };
  doc.placements=[
    {componentId:'A',anchorHole:{column:4,row:4},
      rotationQuarterTurns:0 as const,side:'top' as const},
    {componentId:'B',anchorHole:{column:12,row:4},
      rotationQuarterTurns:0 as const,side:'top' as const},
  ];
  return doc;
}

describe('Move-first targeting and contextual component edits',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));
  it('arms Move with no selection without opening an edit transaction',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().setTool('move');
    expect(useEditor.getState().pendingMoveTarget).toBe(true);
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().editSession).toBeNull();
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A']);
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().editSession?.kind).toBe('move');
    const history=useEditor.getState().history.length;
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().history.length).toBe(history);
  });
  it('toolbar Move is pick-first even when another component was selected',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().selectComponent('A');
    useEditor.getState().armMoveTarget();
    expect(useEditor.getState().pendingMoveTarget).toBe(true);
    expect(useEditor.getState().tool).toBe('select');
    expect(useEditor.getState().editSession).toBeNull();
    useEditor.getState().selectComponent('B');
    expect(useEditor.getState().selectedComponentIds).toEqual(['B']);
    expect(useEditor.getState().editSession?.kind).toBe('move');
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
  });
  it('W enters Move on the existing selection without waiting for a second click',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().selectComponent('A');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
    expect(useEditor.getState().editSession?.kind).toBe('move');
  });
  it('pressing the pick-first Move button a second time cancels arming',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().armMoveTarget();
    expect(useEditor.getState().pendingMoveTarget).toBe(true);
    useEditor.getState().armMoveTarget();
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
    expect(useEditor.getState().editSession).toBeNull();
  });
  it('keeps a preselected group intact when selecting a member after arming Move',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().setTool('move');
    useEditor.getState().toggleComponentSelection('A');
    useEditor.getState().toggleComponentSelection('B');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    expect(useEditor.getState().editSession).toBeNull();
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    expect(useEditor.getState().editSession?.kind).toBe('move');
    expect(useEditor.getState().beginGroupGesture('move')).toBe(true);
    useEditor.getState().cancelPlacementGesture();
    useEditor.getState().selectComponent('B');
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    useEditor.getState().acceptEditSession();
    expect(useEditor.getState().editSession).toBeNull();
  });
  it('never partially moves a group containing locked or unplaced members',()=>{
    const doc=documentWithTargets();
    doc.placements![1].locked=true;
    useEditor.getState().setDocument(doc);
    useEditor.getState().toggleComponentSelection('A');
    useEditor.getState().toggleComponentSelection('B');
    useEditor.getState().setTool('move');
    expect(useEditor.getState().pendingMoveTarget).toBe(true);
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().selectedComponentIds).toEqual(['A','B']);
    useEditor.getState().selectComponent('C');
    expect(useEditor.getState().editSession).toBeNull();
    expect(useEditor.getState().pendingMoveTarget).toBe(true);
    useEditor.getState().selectComponent('A');
    expect(useEditor.getState().tool).toBe('move');
    expect(useEditor.getState().editSession?.kind).toBe('move');
  });
  it('clears pending Move on cancellation or project loading',()=>{
    useEditor.getState().setDocument(documentWithTargets());
    useEditor.getState().setTool('move');
    useEditor.getState().finishWire();
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
    useEditor.getState().setTool('move');
    useEditor.getState().setDocument(createDocument());
    expect(useEditor.getState().pendingMoveTarget).toBe(false);
    expect(useEditor.getState().editSession).toBeNull();
  });
  it('enters existing wire editing without creating a second wire',()=>{
    const doc=documentWithTargets();
    const [x,,z]=holePosition(doc.board,{column:2,row:2});
    doc.wires=[{id:'wire-1',diameterMm:.54,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:2}},
      end:{kind:'open'},points:[[x,.06,z],[x,3,z]]}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectWire('wire-1');
    useEditor.getState().setTool('wire');
    expect(useEditor.getState().editSession?.kind).toBe('wire');
    expect(useEditor.getState().activeWireId).toBe('wire-1');
    expect(useEditor.getState().document.wires).toHaveLength(1);
  });
});
