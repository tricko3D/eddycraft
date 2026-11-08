import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {padHaloY,padPickY} from './board-pad-picking';

const board={thicknessMm:1.6};
function visiblePadFace(cameraY:number):'top'|'bottom' {
  // Real Raycaster against both pad meshes. This is the exact distance
  // ordering used by the editor's R3F intersection pipeline.
  const geometry=new THREE.CylinderGeometry(.8,.8,.2,12);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const hits=(['top','bottom'] as const).flatMap(face=>{
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.y=padPickY(board,face);
    mesh.updateMatrixWorld(true);
    const raycaster=new THREE.Raycaster(
      new THREE.Vector3(0,cameraY,0),
      new THREE.Vector3(0,cameraY<0?1:-1,0),
    );
    return raycaster.intersectObject(mesh).map(hit=>({face,distance:hit.distance}));
  });
  geometry.dispose();
  material.dispose();
  hits.sort((a,b)=>a.distance-b.distance);
  if(!hits[0])throw Error('test target missed');
  return hits[0].face;
}
describe('board pad picking on both physical faces',()=>{
  it('picks the near copper pad from above and from underneath',()=>{
    expect(visiblePadFace(100)).toBe('top');
    expect(visiblePadFace(-100)).toBe('bottom');
  });
  it('uses each board thickness, including a thinner board',()=>{
    expect(padPickY(board,'top')).toBeCloseTo(.05);
    expect(padPickY(board,'bottom')).toBeCloseTo(-1.65);
    expect(padPickY({thicknessMm:.8},'bottom')).toBeCloseTo(-.85);
  });
  it('draws hover and selection halos on the picked face',()=>{
    expect(padHaloY(board,'top')).toBeGreaterThan(0);
    expect(padHaloY(board,'bottom')).toBeLessThan(-board.thicknessMm);
  });
});
