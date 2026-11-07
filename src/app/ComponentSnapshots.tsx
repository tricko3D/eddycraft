import {useEffect,useState} from 'react';
import * as THREE from 'three';
import {useModelAssets,type ModelRecord} from '../viewport/model-assets';
import type {PhysicalFootprint} from '../domain/document';

const SIZE:[number,number]=[112,80];
const snapshotCache=new Map<string,string>();
let renderer:THREE.WebGLRenderer|null=null;

/** Render static thumbnails to a single shared offscreen WebGL canvas.
 * No interactive viewport and no context per component row. */
function componentSnapshot(footprint:PhysicalFootprint,record?:ModelRecord):string|null {
  const identity=footprint.id+':'+(record?.parts.map(p=>p.cacheKey).join(':')??'footprint');
  const cached=snapshotCache.get(identity);
  if(cached)return cached;
  try {
    if(!renderer){
      renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
      renderer.setPixelRatio(1);
      renderer.outputColorSpace=THREE.SRGBColorSpace;
      renderer.setClearColor('#edf2f7',1);
    }
    renderer.setSize(SIZE[0],SIZE[1],false);
    const scene=new THREE.Scene();
    scene.background=new THREE.Color('#edf2f7');
    scene.add(new THREE.AmbientLight('#ffffff',2));
    const sunlight=new THREE.DirectionalLight('#ffffff',2.6);
    sunlight.position.set(20,30,15);
    scene.add(sunlight);
    const assembly=new THREE.Group();
    const models=footprint.models??[];
    for(const part of record?.parts??[]){
      const model=models[part.index];
      if(!model)continue;
      const group=new THREE.Group();
      group.position.set(model.offsetMm[0],model.offsetMm[2],model.offsetMm[1]);
      group.rotation.set(
        model.rotationDeg[0]*Math.PI/180,
        -model.rotationDeg[2]*Math.PI/180,
        model.rotationDeg[1]*Math.PI/180,
      );
      const mesh=part.scene.clone(true);
      mesh.scale.set(
        model.scale[0]*1000,model.scale[2]*1000,model.scale[1]*1000);
      group.add(mesh);
      assembly.add(group);
    }
    if(!assembly.children.length){
      const [x1,z1,x2,z2]=footprint.boundsMm;
      const w=Math.max(2,x2-x1),d=Math.max(2,z2-z1);
      const body=new THREE.Mesh(new THREE.BoxGeometry(w,Math.min(5,Math.max(2,w*.27)),d),
        new THREE.MeshStandardMaterial({color:'#687b91',metalness:.1,roughness:.75}));
      body.position.set((x1+x2)/2,2.3,(z1+z2)/2);
      assembly.add(body);
    }
    // Pads and physical pins remain visible even without native GLB models.
    const metal=new THREE.MeshStandardMaterial({color:'#d7b478',metalness:.65,roughness:.3});
    const radius=.35;
    for(const pad of footprint.pads.slice(0,160)){
      const pin=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,1.4,8),metal);
      pin.position.set(pad.atMm[0],-.7,pad.atMm[1]);
      assembly.add(pin);
    }
    scene.add(assembly);
    const bounds=new THREE.Box3().setFromObject(assembly);
    const center=new THREE.Vector3();
    const size=new THREE.Vector3();
    bounds.getCenter(center);
    bounds.getSize(size);
    const span=Math.max(size.x,size.y,size.z,4);
    const camera=new THREE.PerspectiveCamera(33,SIZE[0]/SIZE[1],.1,10000);
    camera.position.copy(center).add(new THREE.Vector3(span*1.5,span*1.35,span*1.6));
    camera.lookAt(center);
    renderer.render(scene,camera);
    const uri=renderer.domElement.toDataURL('image/png');
    if(snapshotCache.size>=128)snapshotCache.clear();
    snapshotCache.set(identity,uri);
    // Keep the shared GLB geometry/materials alive. Only dispose temporary
    // footprint fallback and pin materials created in this render.
    for(const child of assembly.children){
      if(child instanceof THREE.Mesh){
        child.geometry.dispose();
        if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());
        else child.material.dispose();
      }
    }
    return uri;
  }catch{
    // Environments without WebGL still show a real top-down footprint below.
    return null;
  }
}

export function ComponentSnapshot({footprint,footprintName}:{
  footprint?:PhysicalFootprint;footprintName:string;
}) {
  const record=useModelAssets(state=>state.records[footprintName]);
  const [image,setImage]=useState<string|null>(null);
  useEffect(()=>{
    if(!footprint){setImage(null);return;}
    setImage(componentSnapshot(footprint,record));
  },[footprint,record]);
  return <div className="place-all-snapshot">
    {image?<img src={image} alt={record?.parts.length?'Static component 3D preview':'Static footprint-based 3D preview'}/>:
      <span>3D preview unavailable</span>}
    <small>{record?.parts.length?'3D model':'Footprint-based'}</small>
  </div>;
}

/** SVG is generated directly from the imported KiCad pad coordinates.
 * This is a geometry illustration, not an external image lookup. */
export function FootprintSnapshot({footprint}:{footprint?:PhysicalFootprint}) {
  if(!footprint)return <div className="place-all-footprint unavailable">
    <span>Footprint unavailable</span>
  </div>;
  const [x1,z1,x2,z2]=footprint.boundsMm;
  const w=Math.max(1,x2-x1),h=Math.max(1,z2-z1);
  const padding=Math.max(1,Math.max(w,h)*.13);
  return <div className="place-all-footprint">
    <svg viewBox={`${x1-padding} ${z1-padding} ${w+2*padding} ${h+2*padding}`}
      role="img" aria-label="KiCad physical footprint and pad positions">
      <rect x={x1} y={z1} width={w} height={h} rx=".25"
        fill="none" stroke="#7b94ad" strokeWidth=".22"/>
      {footprint.pads.map((pad,i)=>{
        const rx=Math.max(.25,pad.sizeMm[0]/2),rz=Math.max(.25,pad.sizeMm[1]/2);
        return <g key={i} transform={`translate(${pad.atMm[0]} ${pad.atMm[1]}) rotate(${pad.rotationDeg})`}>
          <ellipse rx={rx} ry={rz} fill={pad.drillMm?'#bca372':'#bb9364'}/>
          {pad.drillMm&&<ellipse rx={pad.drillMm[0]/2} ry={pad.drillMm[1]/2}
            fill="#f5f8fb"/>}
        </g>;
      })}
    </svg>
    <small>Footprint</small>
  </div>;
}
