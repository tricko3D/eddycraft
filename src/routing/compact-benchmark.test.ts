import compactSource from '../../benchmarks/botty-fisher/compact-unrouted.protocad?raw';
import terminalSource from '../../benchmarks/botty-fisher/compact-terminal-case.json';
import {describe,it,expect,afterEach} from 'vitest';
import * as THREE from 'three';
import type {ProjectDocument} from '../domain/document';
import type {PhysicalWire,WireAnchor} from '../wiring/model/wire';
import {analyzeElectrical} from '../domain/electrical';
import {connectToHole,anchorPoint} from '../wiring/engine/connections';
import {validateWireProposal} from '../wiring/engine/collisions';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {useModelAssets} from '../viewport/model-assets';
import {buildNativeRequest} from './native-autorouter';
import {DEFAULT_ROUTE_SETTINGS} from './routing-model';
const compact=()=>JSON.parse(compactSource) as ProjectDocument;
afterEach(()=>useModelAssets.getState().reset());
describe('compact Botty Fisher benchmark',()=>{
  it('preserves all contacts and placements in a wire-free 7x9 fixture',()=>{
    const doc=compact();
    expect(doc.wires).toEqual([]);expect(doc.junctions??[]).toEqual([]);
    expect(doc.placements).toHaveLength(11);
    expect(doc.boardInstances).toHaveLength(1);
    expect([doc.board.columns,doc.board.rows]).toEqual([31,26]);
    const input=buildNativeRequest(doc,{...DEFAULT_ROUTE_SETTINGS,maxLevels:2},[],1);
    expect(input.missingContacts).toEqual([]);
    expect(input.request.existingWires).toEqual([]);
    expect(input.request.nets.reduce((n,net)=>n+net.groups.length-1,0)).toBe(45);
  });
  it('finishes the saved R_B2 wire at J2 pin 4 with a loaded protruding-pin model',()=>{
    const doc=compact();
    const saved=structuredClone(terminalSource) as unknown as {wires:PhysicalWire[];wireId:string;destination:WireAnchor};
    doc.wires=saved.wires;
    const component=doc.kicad!.components.find(c=>c.reference==='J2')!;
    const footprint=doc.kicad!.footprints![component.footprint];
    footprint.models=[{path:'synthetic-pins',offsetMm:[0,0,0],rotationDeg:[0,0,0],scale:[1,1,1]}];
    const scene=new THREE.Group();
    for(const pad of footprint.pads){
      if(pad.kind!=='thru_hole')continue;
      const pin=new THREE.Mesh(new THREE.BoxGeometry(.0006,.004,.0006),new THREE.MeshStandardMaterial());
      pin.position.set(pad.atMm[0]/1000,-.001,pad.atMm[1]/1000);scene.add(pin);
    }
    useModelAssets.getState().setRecord(component.footprint,{status:'ready',errors:[],parts:[{index:0,cacheKey:'pins',scene}]});
    const wire=doc.wires.find(w=>w.id===saved.wireId)!;
    const others=doc.wires.filter(w=>w!==wire);
    const before=analyzeElectrical(doc);
    const obstacles=componentObstacles(doc);
    expect(obstacles.length).toBeGreaterThan(0);
    const result=connectToHole(doc,wire,saved.destination,others,'x',obstacles);
    expect(result.route).not.toBeNull();
    expect(validateWireProposal(doc,result.route!,others,obstacles)).toEqual([]);
    const after=analyzeElectrical({...doc,wires:[...others,result.route!]});
    expect(after.airwires.length).toBe(before.airwires.length-1);
    expect(after.faults.filter(f=>f.code==='short')).toEqual([]);
    // The same manual corridor fits the actual second native layer.
    const low=-doc.board.thicknessMm-.06-.54/2-.12-(.54+2*.12);
    const lower={...result.route!,points:result.route!.points.map((p,i)=>
      i>0&&i<result.route!.points.length-1?[p[0],low,p[2]] as [number,number,number]:p)};
    expect(validateWireProposal(doc,lower,others,obstacles)).toEqual([]);
    const input=buildNativeRequest(doc,DEFAULT_ROUTE_SETTINGS,obstacles,1);
    expect(input.request.obstacles).toEqual(obstacles.map(({min,max})=>({min,max})));
    // The original, untrimmed target tail reproduces the reported refusal.
    const target=anchorPoint(doc,saved.destination)!;
    const raw={componentId:component.id,min:[target[0]-.3,-3,target[2]-.42] as [number,number,number],
      max:[target[0]+.3,1,target[2]+.18] as [number,number,number]};
    expect(connectToHole(doc,wire,saved.destination,others,'x',[raw]).route).toBeNull();
    // A genuine body in the route is still an obstacle, regardless of owner.
    const body={componentId:component.id,min:[-39,-4,10] as [number,number,number],
      max:[-37,-1.5,12] as [number,number,number]};
    expect(validateWireProposal(doc,result.route!,others,[...obstacles,body]).some(f=>f.code==='component')).toBe(true);
  });
});
