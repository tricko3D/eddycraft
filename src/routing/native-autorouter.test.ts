import {describe,expect,it} from 'vitest';
import {createDocument,type PhysicalFootprint} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import {DEFAULT_ROUTE_SETTINGS} from './routing-model';
import {acceptNativeCandidate,buildNativeRequest,reviewNativeCandidate} from './native-autorouter';

function fixture(){
  const doc=createDocument();
  const footprint:PhysicalFootprint={
    id:'Test:Pin',anchorPad:'1',boundsMm:[-.5,-.5,.5,.5],models:[],graphics:[],
    pads:[{number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
      rotationDeg:0,sizeMm:[1.4,1.4],drillMm:[.8,.8],layers:['*.Cu']}],
  };
  doc.kicad={sourcePath:'fixture.kicad_pro',schematicPath:'fixture.kicad_sch',
    cliVersion:'10',netCount:2,sheets:[],footprints:{[footprint.id]:footprint},
    components:['A','B','C'].map(id=>({
      id,reference:id,value:id,footprint:footprint.id,libraryId:footprint.id,
      sheetPath:'/',pins:{'1':id==='C'?'GND':'SIGNAL'},
    }))};
  doc.placements=[
    {componentId:'A',anchorHole:{column:3,row:3},
      rotationQuarterTurns:0,side:'top'},
    {componentId:'B',anchorHole:{column:9,row:6},
      rotationQuarterTurns:0,side:'top'},
    {componentId:'C',anchorHole:{column:16,row:13},
      rotationQuarterTurns:0,side:'top'},
  ];
  return doc;
}
describe('Rust routing input bridge',()=>{
  it('serializes disconnected electrical groups and board geometry',()=>{
    const doc=fixture();
    const {request,missingContacts}=buildNativeRequest(doc,
      {...DEFAULT_ROUTE_SETTINGS,flatSearchEffort:80,budgetSeconds:300,allowBareWire:false},[],1);
    expect(missingContacts).toEqual([]);
    expect(request.requestId).toBe(1);
    expect(request.nets).toHaveLength(1);
    expect(request.nets[0].id).toBe('SIGNAL');
    expect(request.nets[0].groups).toHaveLength(2);
    expect(request.pinPads).toHaveLength(3);
    expect(request.pinPads.filter(p=>p.netId==='SIGNAL')).toHaveLength(2);
    expect(request.boards[0].rotationQuarterTurns).toBe(0);
    expect(request.settings.flatSearchEffort).toBe(80);
    expect(request.settings.allowBareWire).toBe(false);
    expect(request.settings.bareWirePowerGround).toBe(true);
    expect(request.settings.bareWireOtherNets).toBe(false);
    expect(request.settings.budgetSeconds).toBe(300);
    expect(request.settings.alternatives).toBe(10);
  });
  it('passes non-power bare-wire opt-in independently from master switch',()=>{
    const {request}=buildNativeRequest(fixture(),{
      ...DEFAULT_ROUTE_SETTINGS,bareWirePowerGround:false,bareWireOtherNets:true
    },[],3);
    expect(request.settings.allowBareWire).toBe(false);
    expect(request.settings.bareWirePowerGround).toBe(false);
    expect(request.settings.bareWireOtherNets).toBe(true);
  });
  it('accepts a real electrical connection between boards of different thickness',async()=>{
    const {assemblyBoards}=await import('../domain/document');
    const {boardHoleWorld}=await import('../domain/geometry/board-frames');
    const doc=fixture();
    const secondary={id:'secondary',name:'Thin second board',
      definition:{...doc.board,thicknessMm:1.2},
      positionMm:[200,0] as [number,number],rotationQuarterTurns:0 as const};
    doc.boardInstances=[...assemblyBoards(doc),secondary];
    doc.placements![1].boardId=secondary.id;
    const request=buildNativeRequest(doc,DEFAULT_ROUTE_SETTINGS,[],12).request;
    expect(request.boards).toHaveLength(2);
    expect(request.nets).toHaveLength(1);
    expect(request.nets[0].groups.map(g=>g[0].boardId).sort())
      .toEqual(['board-primary','secondary']);
    const [from,to]=request.nets[0].groups.map(g=>g[0]);
    const boards=assemblyBoards(doc);
    const get=(anchor:typeof from)=>{
      const board=boards.find(b=>b.id===anchor.boardId)!;
      const [x,,z]=boardHoleWorld(board,anchor.hole);
      return [x,-board.definition.thicknessMm-.06,z] as [number,number,number];
    };
    const p=get(from),q=get(to),y=-Math.max(...boards.map(b=>b.definition.thicknessMm))-.45;
    const wire={id:'cross-board',diameterMm:.54,
      start:{...from,face:'bottom' as const},
      end:{kind:'connected' as const,anchor:{...to,face:'bottom' as const}},
      points:[p,[p[0],y,p[2]],[q[0],y,p[2]],[q[0],y,q[2]],q] as [number,number,number][],
      construction:'insulated' as const};
    const candidate={id:'cross',wires:[wire],signature:'cross-board',score:5,
      stats:{sides:1,levels:1,bends:3,transitions:0,congestion:0,
        length:250,connected:1,unrouted:0},unroutedNets:[]};
    const accepted=reviewNativeCandidate(doc,DEFAULT_ROUTE_SETTINGS,candidate,[],).accepted;
    expect(accepted?.stats.connected).toBe(1);
    expect(accepted?.stats.unrouted).toBe(0);
    const combined=analyzeElectrical({...doc,wires:[wire]});
    expect(combined.airwires.filter(a=>a.netId==='SIGNAL')).toHaveLength(0);
    expect(combined.wireNets[wire.id]).toBe('SIGNAL');
  });
  it('respects single-net scope without routing unrelated nets',()=>{
    const doc=fixture();
    const {request}=buildNativeRequest(doc,{...DEFAULT_ROUTE_SETTINGS,
      scope:'selected',selectedNet:'SIGNAL'},[],5);
    expect(request.nets.map(n=>n.id)).toEqual(['SIGNAL']);
    expect(request.settings.side).toBe('both');
  });
  it('reports real connectivity instead of trusting native candidate counts',()=>{
    const doc=fixture();
    const graph=analyzeElectrical(doc);
    expect(graph.airwires).toHaveLength(1);
    const {request}=buildNativeRequest(doc,DEFAULT_ROUTE_SETTINGS,[],7);
    const from=request.nets[0].groups[0][0];
    const to=request.nets[0].groups[1][0];
    const board=request.boards[0];
    const x=({hole}:{hole:{column:number}})=>
      (hole.column-(board.columns-1)/2)*board.pitchMm;
    const z=({hole}:{hole:{row:number}})=>
      (hole.row-(board.rows-1)/2)*board.pitchMm;
    const y=-board.thicknessMm-.06;
    const level=y-.78;
    const wire={id:'native-test',diameterMm:.54,
      start:{...from,face:'bottom' as const},
      end:{kind:'connected' as const,anchor:{...to,face:'bottom' as const}},
      points:[
        [x(from),y,z(from)],[x(from),level,z(from)],
        [x(to),level,z(from)],[x(to),level,z(to)],[x(to),y,z(to)],
      ] as [number,number,number][],
    };
    const safe=acceptNativeCandidate(doc,DEFAULT_ROUTE_SETTINGS,{
      id:'candidate',wires:[wire],signature:'fixture',score:999,
      stats:{sides:1,levels:1,bends:3,transitions:0,congestion:0,
        length:20,connected:0,unrouted:99},unroutedNets:['SIGNAL'],
    },[]);
    expect(safe?.stats.unrouted).toBe(0);
    expect(safe?.stats.connected).toBe(1);
    const bad={...wire,id:'invalid-wire',points:[
      wire.points[0],[wire.points[2][0],wire.points[4][1],wire.points[4][2]],
    ] as [number,number,number][]};
    const reviewed=reviewNativeCandidate(doc,DEFAULT_ROUTE_SETTINGS,{
      id:'mixed',wires:[wire,bad],signature:'mixed',score:0,
      stats:{sides:1,levels:1,bends:3,transitions:0,congestion:0,
        length:20,connected:2,unrouted:0},unroutedNets:[],
    },[]);
    expect(reviewed.accepted?.wires).toHaveLength(1);
    expect(reviewed.accepted?.rejectedWireCount).toBe(1);
    expect(reviewed.accepted?.stats.connected).toBe(1);
    expect(reviewed.rejected[0]?.reasons.join(' ')).toContain('diagonal');
    const onlyInvalid=reviewNativeCandidate(doc,DEFAULT_ROUTE_SETTINGS,{
      id:'invalid',wires:[bad],signature:'invalid',score:0,
      stats:{sides:1,levels:1,bends:0,transitions:0,congestion:0,
        length:10,connected:1,unrouted:0},unroutedNets:[],
    },[]);
    expect(onlyInvalid.accepted).toBeNull();
    expect(onlyInvalid.rejected).toHaveLength(1);
  });
});


it('rejects exposed metal near an unrelated pin while retaining an insulated option',async()=>{
  const {validateWireProposal}=await import('../wiring/engine/collisions');
  const {anchorPoint}=await import('../wiring/engine/connections');
  const doc=fixture();doc.placements![2].anchorHole={column:6,row:3};
  const {request}=buildNativeRequest(doc,DEFAULT_ROUTE_SETTINGS,[],1);
  const start={...request.nets[0].groups[0][0],face:'bottom' as const};
  const end={...request.nets[0].groups[1][0],face:'bottom' as const};
  const p=anchorPoint(doc,start)!,q=anchorPoint(doc,end)!,y=p[1]-.39;
  const wire={id:'material-check',diameterMm:.54,start,end:{kind:'connected' as const,anchor:end},
    points:[p,[p[0],y,p[2]],[q[0],y,p[2]],[q[0],y,q[2]],q] as [number,number,number][]};
  expect(validateWireProposal(doc,wire,[])).toEqual([]);
  expect(validateWireProposal(doc,{...wire,construction:'bareWire'},[]).some(e=>e.code==='bare-pin-contact')).toBe(true);
});
