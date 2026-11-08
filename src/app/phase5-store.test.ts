import {beforeEach,describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,isProjectDocument} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {isDocumentDirty,useEditor} from './store';

function setup(){
  const doc=createDocument(),board=assemblyBoards(doc)[0];
  const a=boardHoleWorld(board,{column:5,row:5});
  const b=boardHoleWorld(board,{column:8,row:5});
  doc.wires=[{
    id:'physical-wire',netId:null,diameterMm:.54,heading:[1,0],
    start:{kind:'boardHole',hole:{column:5,row:5}},end:{kind:'open'},
    points:[[a[0],.06,a[2]] as const,[a[0],3,a[2]] as const,
      [b[0],3,b[2]] as const,[b[0],.06,b[2]] as const],
  }];
  useEditor.getState().setDocument(doc);
  return {doc,board};
}
describe('Phase 5 editor integration and persisted solder joints',()=>{
  beforeEach(()=>useEditor.getState().setDocument(createDocument()));
  it('solders and unsolders a physical hole using one undoable project revision',()=>{
    const {board}=setup();
    const editor=useEditor.getState();
    expect(editor.addWireHoleTap('physical-wire',board.id,{column:8,row:5})).toBe(true);
    expect(useEditor.getState().document.junctions).toHaveLength(1);
    expect(isDocumentDirty(useEditor.getState())).toBe(true);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    useEditor.getState().undo();
    expect(useEditor.getState().document.junctions??[]).toHaveLength(0);
    useEditor.getState().redo();
    expect(useEditor.getState().document.junctions).toHaveLength(1);
    useEditor.getState().removeJunction(useEditor.getState().document.junctions![0].id);
    expect(useEditor.getState().document.junctions).toHaveLength(0);
  });
  it('adds a bend and translates a selected non-anchor segment without losing history',()=>{
    setup();
    useEditor.getState().selectWire('physical-wire',1);
    const initial=useEditor.getState().document.wires[0].points;
    expect(useEditor.getState().insertSelectedWireBend()).toBe(true);
    expect(useEditor.getState().document.wires[0].points).toHaveLength(initial.length+1);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].points).toEqual(initial);
    useEditor.getState().selectWire('physical-wire',2);
    expect(useEditor.getState().editWireSegment('z',1)).toBe(true);
    expect(useEditor.getState().document.wires[0].points).not.toEqual(initial);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires[0].points).toEqual(initial);
  });
  it('selects a KiCad net without modifying the project and clears it on other selections',()=>{
    const {doc}=setup();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',
      sheets:[],netCount:1,components:[{
        id:'pin-a',reference:'J1',value:'',footprint:'none',
        libraryId:'Test',sheetPath:'/',pins:{'1':'SIGNAL'},
      }]};
    useEditor.getState().setDocument(doc);
    useEditor.getState().selectNet('SIGNAL');
    expect(useEditor.getState().selectedNetId).toBe('SIGNAL');
    expect(useEditor.getState().selectedWireId).toBeNull();
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().selectWire('physical-wire');
    expect(useEditor.getState().selectedNetId).toBeNull();
    useEditor.getState().selectNet('SIGNAL');
    useEditor.getState().selectComponent('pin-a');
    expect(useEditor.getState().selectedNetId).toBeNull();
    useEditor.getState().selectNet('not-a-net');
    expect(useEditor.getState().selectedNetId).toBeNull();
    useEditor.getState().selectNet('SIGNAL');
    useEditor.getState().setDocument(createDocument());
    expect(useEditor.getState().selectedNetId).toBeNull();
  });
  it('persists custom net colours through undo/redo without editing the imported KiCad source',()=>{
    const {doc}=setup();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',
      sheets:[],netCount:1,components:[{
        id:'pin-a',reference:'J1',value:'',footprint:'T:One',
        libraryId:'Test',sheetPath:'/',pins:{'1':'SIGNAL','2':'unconnected-(J1-Pin_2)'},
      }]};
    useEditor.getState().setDocument(doc);
    expect(useEditor.getState().setNetColor('SIGNAL','#FFAA00')).toBe(true);
    expect(useEditor.getState().document.netColors?.SIGNAL).toBe('#ffaa00');
    expect(useEditor.getState().document.kicad).toEqual(doc.kicad);
    expect(isProjectDocument(JSON.parse(JSON.stringify(useEditor.getState().document)))).toBe(true);
    expect(useEditor.getState().setNetColor('unconnected-(J1-Pin_2)','#123456')).toBe(false);
    expect(useEditor.getState().setNetColor('SIGNAL','red')).toBe(false);
    useEditor.getState().undo();
    expect(useEditor.getState().document.netColors?.SIGNAL).toBeUndefined();
    useEditor.getState().redo();
    expect(useEditor.getState().document.netColors?.SIGNAL).toBe('#ffaa00');
    expect(useEditor.getState().setNetColor('SIGNAL',null)).toBe(true);
    expect(useEditor.getState().document.netColors).toBeUndefined();
  });
  it('locates a placed pad transiently and renews the locator on repeated clicks',()=>{
    const {doc}=setup();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',
      sheets:[],netCount:1,footprints:{'T:One':{
        id:'T:One',anchorPad:'1',boundsMm:[-.6,-.6,.6,.6],
        graphics:[],models:[],pads:[{number:'1',kind:'thru_hole',
          shape:'circle',atMm:[0,0],rotationDeg:0,sizeMm:[1,1],
          drillMm:[.7,.7],layers:['*.Cu']}],
      }},components:[{id:'pin-a',reference:'J1',value:'',
        footprint:'T:One',libraryId:'Test',sheetPath:'/',
        pins:{'1':'SIGNAL','2':'unconnected-(J1-Pin_2)'}}]};
    doc.placements=[{componentId:'pin-a',
      anchorHole:{column:5,row:5},side:'top',rotationQuarterTurns:0}];
    useEditor.getState().setDocument(doc);
    useEditor.getState().locatePin('pin-a','1');
    expect(useEditor.getState().selectedComponentId).toBe('pin-a');
    expect(useEditor.getState().pinLocator).toMatchObject({
      componentId:'pin-a',padNumber:'1',revision:1});
    expect(isDocumentDirty(useEditor.getState())).toBe(false);
    useEditor.getState().locatePin('pin-a','1');
    expect(useEditor.getState().pinLocator?.revision).toBe(2);
    useEditor.getState().locatePin('pin-a','2');
    expect(useEditor.getState().pinLocator?.revision).toBe(2);
    useEditor.getState().setDocument(createDocument());
    expect(useEditor.getState().pinLocator).toBeNull();
  });
  it('removes dependent physical joints when a conductor is deleted',()=>{
    const {board}=setup();
    expect(useEditor.getState().addWireHoleTap('physical-wire',board.id,
      {column:8,row:5})).toBe(true);
    useEditor.getState().deleteWire('physical-wire');
    expect(useEditor.getState().document.wires).toHaveLength(0);
    expect(useEditor.getState().document.junctions).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    expect(useEditor.getState().document.junctions).toHaveLength(1);
  });
});
