import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {createDocument,type PhysicalFootprint,type ComponentPlacement} from '../domain/document';
import {trimmedComponentRecord,trimPinGeometry,pinTrimObstacleBounds} from './model-pin-trimming';
import {pinTrimColumns} from '../domain/pin-trimming';
import {componentWorldMeshes} from '../domain/mesh-collisions';
import type {ModelRecord} from './model-assets';

const footprint:PhysicalFootprint={id:'pins',anchorPad:'1',boundsMm:[-.5,-.5,3,.5],graphics:[],
  models:[{path:'pins',offsetMm:[0,0,0],rotationDeg:[0,0,0],scale:[1,1,1]}],
  pads:[0,2.54].map((x,i)=>({number:String(i+1),kind:'thru_hole',shape:'circle',
    atMm:[x,0],rotationDeg:0,sizeMm:[1.4,1.4],drillMm:[.8,.8],layers:['*.Cu']}))};
const placement:ComponentPlacement={componentId:'J',anchorHole:{column:8,row:8},side:'top',rotationQuarterTurns:0};
const box=(x:number,y:number,z:number,w:number,h:number,d:number)=>new THREE.BoxGeometry(w,h,d).translate(x,y,z);
function data(){
  const doc=createDocument();
  // Both pin tails and the body share ONE geometry and material groups.
  const source=mergeGeometries([box(0,-.001,0,.0006,.004,.0006),
    box(.00254,-.001,0,.0006,.004,.0006),box(.00127,.002,0,.004,.002,.002)],true);
  const scene=new THREE.Group();scene.add(new THREE.Mesh(source,[new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial()]));
  const record:ModelRecord={status:'ready',errors:[],parts:[{index:0,cacheKey:'pins',scene}]};
  return {doc,source,record};
}
describe('matched imported pin trimming',()=>{
  it('cuts combined-mesh pin tails halfway into the board without altering bodies or source GLBs',()=>{
    const {doc,source,record}=data();const original=Array.from(source.getAttribute('position').array);
    const result=trimmedComponentRecord(record,footprint,doc.board,placement)!;
    const geometry=(result.parts[0].scene.children[0] as THREE.Mesh).geometry;
    expect(geometry).not.toBe(source);
    expect(geometry.boundingBox!.min.y*1000).toBeCloseTo(-doc.board.thicknessMm/2,5);
    expect(geometry.boundingBox!.max.y*1000).toBeCloseTo(3,5);
    expect(new Set(geometry.groups.map(g=>g.materialIndex))).toEqual(new Set([0,1,2]));
    expect(geometry.getAttribute('normal').count).toBe(geometry.getAttribute('position').count);
    expect(geometry.getAttribute('uv').count).toBe(geometry.getAttribute('position').count);
    expect(Array.from(source.getAttribute('position').array)).toEqual(original);
    expect(trimmedComponentRecord(record,footprint,doc.board,{...placement,anchorHole:{column:9,row:8}})).toBe(result);
    expect(record.parts[0].scene.children[0]).not.toBe(result.parts[0].scene.children[0]);
  });
  it('does not trim an unrelated pin or remote geometry in the same mesh',()=>{
    const geometry=mergeGeometries([box(0,-1,0,.6,4,.6),box(2.54,-1,0,.6,4,.6)],true);
    const trimmed=trimPinGeometry(geometry,new THREE.Matrix4(),[{min:[-.5,-Infinity,-.5],max:[.5,-.8,.5]}]);
    const p=trimmed.getAttribute('position');let otherTail=false;
    for(let i=0;i<p.count;i++){
      if(p.getX(i)<.5)expect(p.getY(i)).toBeGreaterThanOrEqual(-.800001);
      else if(p.getY(i)<-2)otherTail=true;
    }
    expect(otherTail).toBe(true);
    expect(pinTrimObstacleBounds(trimmed)!.some(b=>b.min[0]>.4&&b.min[1]<-2)).toBe(true);
  });
  it('never grants trim regions to SMD, NPTH, oversized drills or staged components',()=>{
    const {doc,record}=data();
    for(const kind of ['smd','np_thru_hole'] as const)
      expect(pinTrimColumns(doc.board,placement,{...footprint,pads:footprint.pads.map(p=>({...p,kind}))})).toEqual([]);
    expect(pinTrimColumns(doc.board,placement,{...footprint,pads:footprint.pads.map(p=>({...p,drillMm:[4,4]}))})).toEqual([]);
    expect(trimmedComponentRecord(record,footprint,doc.board,{...placement,freePositionMm:[1000,1000]})).toBe(record);
  });
  it.each(['top','bottom'] as const)('uses the owning rotated board thickness and %s placement face',side=>{
    const {doc,record}=data();
    const board={...doc.boardInstances![0],id:'second',positionMm:[130,40] as [number,number],
      rotationQuarterTurns:1 as const,definition:{...doc.board,thicknessMm:2.4}};
    doc.boardInstances!.push(board);
    const placed={...placement,boardId:board.id,side,rotationQuarterTurns:1 as const};
    doc.placements=[placed];doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'10',netCount:1,sheets:[],
      components:[{id:'J',reference:'J',value:'J',footprint:'pins',libraryId:'pins',sheetPath:'/',pins:{'1':'N','2':'N'}}],
      footprints:{pins:footprint}};
    const world=componentWorldMeshes(doc,placed,{pins:record})!;
    if(side==='top')expect(world.bounds.min.y).toBeCloseTo(-1.2,5);
    else expect(world.bounds.max.y).toBeCloseTo(-1.2,5);
    doc.boardInstances=doc.boardInstances!.map(b=>b.id===board.id?{...b,positionMm:[0,0]}:b);
    const origin=componentWorldMeshes(doc,placed,{pins:record})!;
    expect(world.bounds.min.x-origin.bounds.min.x).toBeCloseTo(130,5);
    expect(world.bounds.min.z-origin.bounds.min.z).toBeCloseTo(40,5);
    expect(world.meshes[0].wireBounds!.length).toBeGreaterThan(0);
  });
});
