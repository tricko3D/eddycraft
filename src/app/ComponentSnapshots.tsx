import {useEffect,useState} from 'react';
import * as THREE from 'three';
import {useModelAssets,type ModelRecord} from '../viewport/model-assets';
import type {KiCadComponent,PhysicalFootprint} from '../domain/document';
import {buildBacksideFootprintLegend} from '../domain/backside-footprint';
import {renderFootprintLegendCanvas} from '../viewport/BacksideFootprint';

const SIZE:[number,number]=[112,80];
const snapshotCache=new Map<string,string>();
let renderer:THREE.WebGLRenderer|null=null;

/** Render static thumbnails to a single shared offscreen WebGL canvas.
 * No interactive viewport and no context per component row. */
function componentSnapshot(footprint:PhysicalFootprint,record:ModelRecord|undefined,darkMode:boolean):string|null {
  const identity=(darkMode?'dark:':'light:')+footprint.id+':'+(record?.parts.map(p=>p.cacheKey).join(':')??'footprint');
  const cached=snapshotCache.get(identity);
  if(cached)return cached;
  try {
    const background=darkMode?'#2b2927':'#edf2f7';
    if(!renderer){
      renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
      renderer.setPixelRatio(1);
      renderer.outputColorSpace=THREE.SRGBColorSpace;
    }
    renderer.setSize(SIZE[0],SIZE[1],false);
    renderer.setClearColor(background,1);
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(background);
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

export function ComponentSnapshot({footprint,footprintName,darkMode=false}:{
  footprint?:PhysicalFootprint;footprintName:string;darkMode?:boolean;
}) {
  const record=useModelAssets(state=>state.records[footprintName]);
  const [image,setImage]=useState<string|null>(null);
  useEffect(()=>{
    if(!footprint){setImage(null);return;}
    setImage(componentSnapshot(footprint,record,darkMode));
  },[footprint,record,darkMode]);
  return <div className="place-all-snapshot">
    {image?<img src={image} alt={record?.parts.length?'Static component 3D preview':'Static footprint-based 3D preview'}/>:
      <span>3D preview unavailable</span>}
    <small>{record?.parts.length?'3D model':'Footprint-based'}</small>
  </div>;
}

/** Render the same imported KiCad footprint artwork shown on a placed part.
 * The source layer, pad outlines, reference/value, pad numbers and real KiCad
 * net labels come from the shared BacksideFootprintLegend. Nothing is drawn
 * using a generic box, synthesized package silhouette or guessed pad array. */
export function FootprintSnapshot({footprint,component}:{
  footprint?:PhysicalFootprint;
  component:KiCadComponent;
}) {
  const [preview,setPreview]=useState<{url:string;source:string}|null>(null);
  useEffect(()=>{
    if(!footprint){setPreview(null);return;}
    const legend=buildBacksideFootprintLegend(footprint,component);
    if(legend.sourceLayer==='bounds'){
      // There is no imported outline: a bounding rectangle would falsely
      // claim to be the actual source footprint.
      setPreview(null);return;
    }
    try{
      const canvas=renderFootprintLegendCanvas(legend);
      setPreview({url:canvas.toDataURL('image/png'),source:legend.sourceLayer});
    }catch{setPreview(null);}
  },[footprint,component]);
  return <div className="place-all-footprint">
    {preview?<img src={preview.url}
      alt={`Imported KiCad ${preview.source} footprint for ${component.reference}, same drawing as placed component`}/>:
      <span>KiCad footprint drawing unavailable</span>}
    <small>{preview?preview.source:'No source outline'}</small>
  </div>;
}
