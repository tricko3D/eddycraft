import {describe,expect,it} from 'vitest';
import {createDocument,type ProjectDocument} from './document';
import {type ElectricalGraph} from './electrical';
import {netsForBrowser} from './net-browser';

function fixture():ProjectDocument{
  const doc=createDocument();
  doc.kicad={sourcePath:'example',schematicPath:'example',cliVersion:'10',
    sheets:[],netCount:2,components:[
      {id:'a',reference:'J1',value:'',footprint:'',libraryId:'',sheetPath:'/',
        pins:{'1':'GND','2':'SIGNAL'}},
      {id:'b',reference:'J2',value:'',footprint:'',libraryId:'',sheetPath:'/',
        pins:{'1':'SIGNAL'}},
      {id:'c',reference:'J3',value:'',footprint:'',libraryId:'',sheetPath:'/',
        pins:{'1':'SIGNAL'}},
    ]};
  return doc;
}
function graph():ElectricalGraph{
  return {pins:[
    {id:'pad:a:0',componentId:'a',reference:'J1',padNumber:'1',
      netId:'GND',point:[0,0,0],boardId:'board-primary'},
    {id:'pad:a:1',componentId:'a',reference:'J1',padNumber:'2',
      netId:'SIGNAL',point:[0,0,1],boardId:'board-primary'},
    {id:'pad:b:0',componentId:'b',reference:'J2',padNumber:'1',
      netId:'SIGNAL',point:[3,0,1],boardId:'board-primary'},
  ],airwires:[{id:'a',netId:'SIGNAL',from:[0,0,1],to:[3,0,1],
    fromPinId:'pad:a:1',toPinId:'pad:b:0'}],
  faults:[],wireNets:{},groups:{},groupWires:{}};
}

describe('Phase 5 net browser',()=>{
  it('lists KiCad nets before placement rather than requiring resolved airwires',()=>{
    const nets=netsForBrowser(fixture());
    expect(nets.filter(net=>net.kind==='net').map(net=>net.id)).toEqual(['GND','SIGNAL']);
    expect(nets.filter(net=>net.kind==='net').flatMap(net=>net.unconnectedPins)).toHaveLength(4);
    expect(nets.find(net=>net.id==='SIGNAL')).toMatchObject({
      missingLinks:0,missingPins:3});
  });
  it('uses the physical graph for separate missing-link and unmapped-pin counts',()=>{
    const nets=netsForBrowser(fixture(),graph());
    expect(nets.find(net=>net.id==='SIGNAL')).toMatchObject({
      missingLinks:1,missingPins:1,pins:[
        {reference:'J1',number:'2',physical:true},
        {reference:'J2',number:'1',physical:true},
        {reference:'J3',number:'1',physical:false},
      ]});
    expect(nets.find(net=>net.id==='GND')).toMatchObject({
      missingLinks:0,missingPins:0});
  });
  it('excludes generated KiCad NC markers but retains genuine named one-pin nets',()=>{
    const doc=fixture();
    doc.kicad!.components[0].pins['3']='unconnected-(J1-Pin_3)';
    doc.kicad!.components[1].pins['2']='unconnected-(J2-Pin_2)';
    doc.kicad!.components[2].pins['7']='SINGLE_TEST';
    const names=netsForBrowser(doc).filter(net=>net.kind==='net').map(net=>net.id);
    expect(names).toEqual(['GND','SIGNAL','SINGLE_TEST']);
    expect(netsForBrowser(doc).find(net=>net.id==='SINGLE_TEST')?.pins)
      .toHaveLength(1);
  });
  it('nests resolved conductors under their net and leaves unknown conductors unassigned',()=>{
    const doc=fixture();
    const base=graph();
    doc.wires=[{
      id:'w-signal',diameterMm:.54,
      start:{boardId:'board-primary',face:'top',hole:{column:5,row:5}},end:{kind:'open'},
      points:[[0,.06,0],[0,2,0]],
    },{
      id:'w-free',diameterMm:.54,
      start:{boardId:'board-primary',face:'top',hole:{column:7,row:5}},end:{kind:'open'},
      points:[[0,.06,0],[0,2,0]],
    }];
    base.wireNets={'w-signal':'SIGNAL','w-free':null};
    base.groups={'wire:w-signal':'grp-signal','pad:a:1':'grp-signal',
      'wire:w-free':'grp-free'};
    const nets=netsForBrowser(doc,base);
    expect(nets.find(n=>n.id==='SIGNAL')?.wires[0]).toMatchObject({
      id:'w-signal',pins:[{reference:'J1',number:'2'}],
    });
    expect(nets.find(n=>n.kind==='unassigned')?.wires[0].id).toBe('w-free');
    expect(nets.find(n=>n.id==='SIGNAL')?.unconnectedPins.length).toBeGreaterThan(0);
  });
  it('has no empty or fabricated nets on a document without KiCad',()=>{
    expect(netsForBrowser(createDocument())).toEqual([]);
  });
});

describe('net hierarchy after connection status changes',()=>{
  it('keeps unresolved pins under their real net rather than inventing a separate net',()=>{
    const items=netsForBrowser(fixture(),graph());
    expect(items.some(item=>item.id==='__unconnected__')).toBe(false);
    const signal=items.find(item=>item.id==='SIGNAL')!;
    expect(signal.unconnectedPins.map(pin=>pin.reference)).toContain('J3');
    expect(signal.unconnectedPins.every(pin=>
      signal.pins.some(own=>own.componentId===pin.componentId&&
        own.number===pin.number))).toBe(true);
  });
});
