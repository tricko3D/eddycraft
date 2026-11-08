import {describe,expect,it} from 'vitest';
import {analyzeElectrical,electricalNetColor,validElectricalJunction,wireEndIsSoldered} from './electrical';
import {assemblyBoards,createDocument,holePosition,isProjectDocument,
  type ProjectDocument,type WirePath} from './document';
import {boardHoleWorld} from './geometry/board-frames';

function fixture():ProjectDocument{
  const doc=createDocument();
  const footprint={
    id:'Test:Single',anchorPad:'1',boundsMm:[-.8,-.8,.8,.8] as [number,number,number,number],
    graphics:[],models:[],pads:[{number:'1',kind:'thru_hole',shape:'circle',
      atMm:[0,0] as [number,number],rotationDeg:0,
      sizeMm:[1,1] as [number,number],drillMm:[.7,.7] as [number,number],
      layers:['*.Cu']}],
  };
  doc.kicad={
    sourcePath:'test',schematicPath:'test',cliVersion:'10',sheets:[],netCount:2,
    components:[
      {id:'pin-a',reference:'J1',value:'A',footprint:footprint.id,
        libraryId:'Test',sheetPath:'/',pins:{'1':'SIGNAL'}},
      {id:'pin-b',reference:'J2',value:'B',footprint:footprint.id,
        libraryId:'Test',sheetPath:'/',pins:{'1':'SIGNAL'}},
      {id:'pin-c',reference:'J3',value:'C',footprint:footprint.id,
        libraryId:'Test',sheetPath:'/',pins:{'1':'GND'}},
    ],footprints:{[footprint.id]:footprint},
  };
  doc.placements=['pin-a','pin-b','pin-c'].map((componentId,index)=>({
    componentId,anchorHole:{column:5+index*3,row:5},
    rotationQuarterTurns:0 as const,side:'top' as const,
  }));
  return doc;
}
function wire(doc:ProjectDocument,id:string,startColumn:number,endColumn:number,
  row=5):WirePath{
  const board=assemblyBoards(doc)[0];
  const a=boardHoleWorld(board,{column:startColumn,row});
  const b=boardHoleWorld(board,{column:endColumn,row});
  return {
    id,netId:null,diameterMm:0.54,
    heading:[1,0],start:{kind:'boardHole',hole:{column:startColumn,row}},end:{kind:'open'},
    points:[[a[0],.06,a[2]],[a[0],1.08,a[2]],
      [b[0],1.08,b[2]],[b[0],.06,b[2]]],
  };
}
describe('Phase 5 physical net graph',()=>{
  it('reports a missing SIGNAL connection and keeps unrelated GND separate',()=>{
    const doc=fixture(),graph=analyzeElectrical(doc);
    expect(graph.airwires).toHaveLength(1);
    expect(graph.airwires[0].netId).toBe('SIGNAL');
    expect(graph.faults.some(f=>f.code==='open-net')).toBe(true);
    expect(graph.faults.some(f=>f.code==='short')).toBe(false);
  });
  it('does not treat a wire that passes through a pin as soldered to that pin',()=>{
    const doc=fixture();
    doc.wires=[wire(doc,'w1',5,8)];
    expect(wireEndIsSoldered(doc,'w1')).toBe(false);
    const graph=analyzeElectrical(doc);
    expect(graph.wireNets.w1).toBe('SIGNAL');
    expect(graph.airwires).toHaveLength(1);
    expect(graph.groups['wire:w1']).not.toBe(graph.groups['pad:pin-b:0']);
  });
  it('connects a wire only after an explicit valid soldered hole contact',()=>{
    const doc=fixture();
    doc.wires=[wire(doc,'w1',5,8)];
    const joint={id:'solder-b',kind:'solderedHole' as const,
      wireIds:['w1'] as [string],boardId:assemblyBoards(doc)[0].id,
      hole:{column:8,row:5}};
    expect(validElectricalJunction(doc,joint)).toBe(true);
    doc.junctions=[joint];
    expect(wireEndIsSoldered(doc,'w1')).toBe(true);
    const graph=analyzeElectrical(doc);
    expect(graph.airwires).toHaveLength(0);
    expect(graph.groups['pad:pin-a:0']).toBe(graph.groups['pad:pin-b:0']);
    expect(graph.wireNets.w1).toBe('SIGNAL');
    expect(isProjectDocument(JSON.parse(JSON.stringify(doc)))).toBe(true);
  });
  it('rejects stale stored through-hole metadata unless the actual route penetrates the board',()=>{
    const doc=fixture();
    const incomplete=wire(doc,'w1',5,8);
    incomplete.throughHoles=[{id:'stale',kind:'solderedThroughHole',
      boardId:assemblyBoards(doc)[0].id,
      hole:{column:8,row:5},side:'bottom'}];
    doc.wires=[incomplete];
    let graph=analyzeElectrical(doc);
    expect(graph.faults.some(f=>f.code==='invalid-junction')).toBe(true);
    expect(graph.airwires).toHaveLength(1);
    expect(graph.groups['pad:pin-a:0']).not.toBe(graph.groups['pad:pin-b:0']);
    const bottom=-doc.board.thicknessMm-.54;
    const real={...incomplete,points:[
      ...incomplete.points.slice(0,-1),
      [incomplete.points[3][0],bottom,incomplete.points[3][2]] as [number,number,number],
    ]};
    doc.wires=[real];
    graph=analyzeElectrical(doc);
    expect(graph.faults.some(f=>f.code==='invalid-junction')).toBe(false);
    expect(graph.airwires).toHaveLength(0);
  });
  it('flags a short when a GND pin is soldered into SIGNAL wiring',()=>{
    const doc=fixture();
    doc.wires=[wire(doc,'w1',5,11)];
    doc.junctions=[{id:'solder-c',kind:'solderedHole',wireIds:['w1'],
      boardId:assemblyBoards(doc)[0].id,hole:{column:11,row:5}}];
    const graph=analyzeElectrical(doc);
    expect(graph.faults.filter(f=>f.code==='short')).toHaveLength(1);
    expect(graph.wireNets.w1).toBeNull();
  });
  it('never joins crossing wires without an explicit physical solder tap',()=>{
    const doc=fixture();
    const a=wire(doc,'w1',5,8);
    const crossZ=holePosition(doc.board,{column:6,row:5})[0];
    const middleZ=holePosition(doc.board,{column:5,row:5})[2];
    const crossing:WirePath={
      ...a,id:'w2',start:{kind:'boardHole',hole:{column:6,row:4}},
      points:[[crossZ,.06,middleZ-2.54],[crossZ,1.08,middleZ-2.54],
        [crossZ,1.08,middleZ+2.54]],heading:[0,1],
    };
    doc.wires=[a,crossing];
    let graph=analyzeElectrical(doc);
    expect(graph.groups['wire:w1']).not.toBe(graph.groups['wire:w2']);
    const joint={id:'tap',kind:'solderedTap' as const,
      wireIds:['w1','w2'],
      pointMm:[crossZ,1.08,middleZ] as [number,number,number]};
    expect(validElectricalJunction(doc,joint)).toBe(true);
    doc.junctions=[joint];
    graph=analyzeElectrical(doc);
    expect(graph.groups['wire:w1']).toBe(graph.groups['wire:w2']);
    doc.junctions=[{...joint,pointMm:[900,900,900]}];
    graph=analyzeElectrical(doc);
    expect(graph.faults.some(f=>f.code==='invalid-junction')).toBe(true);
    expect(graph.groups['wire:w1']).not.toBe(graph.groups['wire:w2']);
  });
  it('preserves ownership across translated, joined board instances',()=>{
    const doc=fixture();
    const first=assemblyBoards(doc)[0];
    const second={...first,id:'board-2',name:'Joined',
      positionMm:[100,0] as [number,number],
      rotationQuarterTurns:1 as const,
      joinedTo:{boardId:first.id,ownEdge:'west' as const,otherEdge:'east' as const}};
    doc.boardInstances=[first,second];
    doc.placements![1]={...doc.placements![1],boardId:second.id};
    const a=boardHoleWorld(first,{column:5,row:5});
    const b=boardHoleWorld(second,{column:8,row:5});
    doc.wires=[{
      id:'w-cross',netId:null,heading:[1,0],
      start:{kind:'boardHole',boardId:first.id,hole:{column:5,row:5}},
      end:{kind:'open'},points:[[a[0],.06,a[2]],[a[0],1.08,a[2]],
        [b[0],1.08,b[2]],[b[0],.06,b[2]]],
    }];
    doc.junctions=[{id:'dest',kind:'solderedHole',
      wireIds:['w-cross'],boardId:second.id,hole:{column:8,row:5}}];
    const graph=analyzeElectrical(doc);
    expect(graph.airwires).toHaveLength(0);
    expect(graph.groups['pad:pin-a:0']).toBe(graph.groups['pad:pin-b:0']);
    expect(isProjectDocument(JSON.parse(JSON.stringify(doc)))).toBe(true);
  });
  it('treats generated NC pins as deliberately unused instead of unresolved routes',()=>{
    const doc=fixture();
    doc.kicad!.components[2].pins['1']='unconnected-(J3-Pin_1)';
    const graph=analyzeElectrical(doc);
    expect(graph.pins).toHaveLength(2);
    expect(graph.airwires).toHaveLength(1);
    expect(graph.faults.some(f=>f.message.includes('J3'))).toBe(false);
  });
  it('gives equal net names stable colors and keeps unassigned neutral',()=>{
    expect(electricalNetColor('SIGNAL')).toBe(electricalNetColor('SIGNAL'));
    expect(electricalNetColor('SIGNAL')).not.toBe(electricalNetColor('GND'));
    expect(electricalNetColor(null)).toBe('#9A9DA5');
  });
});
