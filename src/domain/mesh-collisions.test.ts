import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {createDocument,type ComponentPlacement,type PhysicalFootprint} from './document';
import {componentCollisionPairs} from './component-collisions';
import {componentWorldMeshes,modelCollisionPairs} from './mesh-collisions';
import type {ModelRecord} from '../viewport/model-assets';

const footprint:PhysicalFootprint={
  id:'Test:Case',
  anchorPad:'1',
  boundsMm:[-0.8,-0.8,0.8,0.8],
  models:[{
    path:'test.glb',offsetMm:[0,0,3],
    scale:[1,1,1],rotationDeg:[0,0,0],
  }],
  graphics:[],
  pads:[{number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
    rotationDeg:0,sizeMm:[1.4,1.4],drillMm:[0.8,0.8],layers:['*.Cu']}],
};
function placement(id:string,column:number,row=5,side:'top'|'bottom'='top'):
  ComponentPlacement {
  return {componentId:id,anchorHole:{column,row},rotationQuarterTurns:0,side};
}
function data(){
  const project=createDocument();
  project.kicad={sourcePath:'t.kicad_pro',schematicPath:'t.kicad_sch',
    cliVersion:'10',netCount:0,sheets:[],
    components:['A','B'].map(id=>({id,reference:id,value:'Case',
      footprint:'Test:Case',libraryId:'Test:Case',sheetPath:'/',pins:{}})),
    footprints:{'Test:Case':footprint},
  };
  // The GLB is modelled in metres. Its 10mm width extends far beyond its
  // 1.6mm footprint courtyard after KiCad's 1000x GLB conversion.
  const scene=new THREE.Group();
  const geometry=new THREE.BoxGeometry(.010,.006,.010);
  scene.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial()));
  const records:Record<string,ModelRecord>={
    'Test:Case':{status:'ready',errors:[],parts:[{index:0,cacheKey:'box',scene}]},
  };
  return {project,records,geometry};
}
describe('BVH-backed actual 3D model collisions',()=>{
  it('detects intersecting model surfaces even when footprints and holes are apart',()=>{
    const {project,records}=data();
    project.placements=[placement('A',8),placement('B',11)]; // 7.62mm apart
    expect(componentCollisionPairs(project)).toEqual([]);
    const hits=modelCollisionPairs(project,records);
    expect(hits).toEqual([['A','B']]);
    expect(componentCollisionPairs(project,records)).toEqual([{
      firstId:'A',secondId:'B',kind:'mesh-intersection',
    }]);
  });
  it('ignores separated bodies despite their bounding-box proximity in plan view',()=>{
    const {project,records}=data();
    project.placements=[placement('A',8),placement('B',11,5,'bottom')];
    expect(modelCollisionPairs(project,records)).toEqual([]);
  });
  it('does not infer contact from a wide XZ footprint with far-apart meshes',()=>{
    const {project,records}=data();
    project.placements=[placement('A',8),placement('B',21)];
    expect(modelCollisionPairs(project,records)).toEqual([]);
  });
  it('tracks actual model offsets, GLB node transforms and board rotations',()=>{
    const {project,records}=data();
    const scene=records['Test:Case'].parts[0].scene;
    scene.children[0].position.x=.003;
    const instance=project.boardInstances![0];
    project.boardInstances=[{...instance,rotationQuarterTurns:1}];
    project.placements=[placement('A',8),placement('B',11)];
    const meshes=project.placements.map(p=>componentWorldMeshes(project,p,records));
    expect(meshes.every(m=>m?.meshes.length===1)).toBe(true);
    expect(meshes[0]!.bounds.min.x).toBeLessThan(meshes[0]!.bounds.max.x);
    expect(modelCollisionPairs(project,records)).toEqual([['A','B']]);
  });
  it('uses the same original geometry for all copies without overwriting it',()=>{
    const {project,records,geometry}=data();
    const originalIndex=geometry.index;
    project.placements=[placement('A',8),placement('B',11)];
    expect(modelCollisionPairs(project,records)).toHaveLength(1);
    expect(geometry.index).toBe(originalIndex);
    expect(modelCollisionPairs(project,records)).toHaveLength(1);
  });
});
