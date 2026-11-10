import * as THREE from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {assemblyBoards,type ComponentPlacement,type PhysicalFootprint,
  type ProjectDocument} from './document';
import {componentFrame} from './physical-placement';
import type {ModelRecord} from '../viewport/model-assets';

const RAD=Math.PI/180;
const GLTF_METRES_TO_MM=1000;
const meshTrees=new WeakMap<THREE.BufferGeometry,MeshBVH>();
const geometryBounds=new WeakMap<THREE.BufferGeometry,THREE.Box3>();

interface WorldMesh {
  geometry:THREE.BufferGeometry;
  matrix:THREE.Matrix4;
  bounds:THREE.Box3;
}
interface WorldComponent {
  id:string;
  meshes:WorldMesh[];
  bounds:THREE.Box3;
}

/** The GLB is shared by many component instances. Cache immutable geometry
 * acceleration data, never a model's world transform or materials. */
function meshTree(geometry:THREE.BufferGeometry):MeshBVH {
  let tree=meshTrees.get(geometry);
  if(!tree) {
    // Indirect indexing avoids rewriting shared GLB triangle index buffers.
    // Keep the options as a typed-compatible variable: the runtime supports
    // indirect indexing, but some installed MeshBVHOptions declarations omit it.
    const options={indirect:true,setBoundingBox:true};
    tree=new MeshBVH(geometry,options);
    meshTrees.set(geometry,tree);
  }
  return tree;
}
function localBounds(geometry:THREE.BufferGeometry):THREE.Box3 {
  let bounds=geometryBounds.get(geometry);
  if(!bounds){
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    bounds=geometry.boundingBox?.clone()??new THREE.Box3();
    geometryBounds.set(geometry,bounds);
  }
  return bounds;
}
function partMatrix(
  model:{offsetMm:[number,number,number];rotationDeg:[number,number,number];
    scale:[number,number,number]},
):THREE.Matrix4 {
  const [rx,ry,rz]=model.rotationDeg;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx*RAD,-rz*RAD,ry*RAD)),
    new THREE.Vector3(model.scale[0]*GLTF_METRES_TO_MM,
      model.scale[2]*GLTF_METRES_TO_MM,model.scale[1]*GLTF_METRES_TO_MM),
  );
}

/** Match exactly the transform hierarchy in PlacedComponents / PartMesh:
 * board position and 90° rotation, component anchor/rotation, flipped
 * underside, KiCad model transforms, and glTF internal node transforms.
 */
export function componentWorldMeshes(
  project:ProjectDocument,
  placement:ComponentPlacement,
  records:Record<string,ModelRecord>,
):WorldComponent|null {
  const boards=assemblyBoards(project);
  const primary=boards[0]?.id;
  const owner=boards.find(b=>b.id===(placement.boardId??primary));
  const component=project.kicad?.components.find(c=>c.id===placement.componentId);
  if(!owner||!component)return null;
  const record=records[component.footprint];
  const footprint:PhysicalFootprint|undefined=
    project.kicad?.footprints?.[component.footprint]??record?.footprint;
  if(!footprint||!record?.parts.length)return null;

  const frame=componentFrame(owner.definition,placement,footprint);
  const root=new THREE.Matrix4()
    .makeTranslation(owner.positionMm[0],0,owner.positionMm[1])
    .multiply(new THREE.Matrix4().makeRotationY(owner.rotationQuarterTurns*Math.PI/2))
    .multiply(new THREE.Matrix4().makeTranslation(...frame.position))
    .multiply(new THREE.Matrix4().makeRotationY(frame.rotationY))
    .multiply(new THREE.Matrix4().makeScale(1,frame.normal,1))
    .multiply(new THREE.Matrix4().makeTranslation(-frame.anchor[0],0,-frame.anchor[1]));

  const meshes:WorldMesh[]=[];
  const bounds=new THREE.Box3();
  for(const part of record.parts){
    const model=footprint.models[part.index];
    if(!model)continue;
    const modelTransform=root.clone().multiply(partMatrix(model));
    // This is the cached, detached original GLB scene. It is not the
    // rendered clone. updateMatrixWorld resolves its own child transforms.
    part.scene.updateMatrixWorld(true);
    part.scene.traverse(object=>{
      if(!(object instanceof THREE.Mesh))return;
      const geometry=object.geometry;
      if(!(geometry instanceof THREE.BufferGeometry) ||
        !geometry.getAttribute('position'))return;
      const matrix=modelTransform.clone().multiply(object.matrixWorld);
      const box=localBounds(geometry).clone().applyMatrix4(matrix);
      if(box.isEmpty())return;
      meshes.push({geometry,matrix,bounds:box});
      bounds.union(box);
    });
  }
  return meshes.length?{id:placement.componentId,meshes,bounds}:null;
}

/** AABB rejects obvious non-collisions cheaply. Actual triangle pairs are
 * then tested through two geometry BVHs, including rotated / scaled parts.
 * A mere pair of intersecting 3D bounding boxes does NOT count as contact. */
function meshSurfacesIntersect(a:WorldMesh,b:WorldMesh):boolean {
  if(!a.bounds.intersectsBox(b.bounds))return false;
  const relative=new THREE.Matrix4().copy(a.matrix).invert().multiply(b.matrix);
  const intersectionLine=new THREE.Line3();
  return meshTree(a.geometry).bvhcast(meshTree(b.geometry),relative,{
    intersectsTriangles:(triangleA,triangleB)=>
      triangleA.intersectsTriangle(triangleB,intersectionLine),
  });
}

function modelsIntersect(a:WorldComponent,b:WorldComponent):boolean {
  if(!a.bounds.intersectsBox(b.bounds))return false;
  for(const partA of a.meshes)for(const partB of b.meshes){
    if(meshSurfacesIntersect(partA,partB))return true;
  }
  return false;
}

/** Only converted component meshes are checked here. Missing GLBs fall back
 * to the original footprint/hole checks in component-collisions.ts. */
export function modelCollisionPairs(
  project:ProjectDocument,
  records:Record<string,ModelRecord>,
):[string,string][] {
  const placements=project.placements??[];
  const world=placements.map(p=>componentWorldMeshes(project,p,records));
  const result:[string,string][]=[];
  for(let i=0;i<world.length;i++)for(let j=i+1;j<world.length;j++){
    const a=world[i],b=world[j];
    if(!a||!b)continue;
    try {
      if(modelsIntersect(a,b))result.push([a.id,b.id]);
    }catch {
      // One malformed/unsupported imported GLB must not break the editor.
      // The independently computed footprint and hole checks still run.
    }
  }
  return result;
}
