import {useEffect,useMemo,useState} from 'react';
import * as THREE from 'three';
import type {ThreeEvent} from '@react-three/fiber';
import type {CameraViewSide} from './camera-view-side';

/** Modelled navigation toggle inside the same 3D HUD scene as the axis
 * compass. Not a floating HTML button: the little board has depth and shares
 * the compass orientation while the camera orbits.
 */
function sideTexture(side:CameraViewSide):THREE.CanvasTexture {
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=160;
  const context=canvas.getContext('2d');
  if(context){
    context.fillStyle='#e6e0d4';
    context.fillRect(0,0,512,160);
    context.fillStyle='#222a30';
    context.font='bold 54px system-ui, sans-serif';
    context.textBaseline='middle';
    context.fillText(side==='component'?'COMPONENT':'SOLDER',28,84);
    context.font='bold 20px system-ui, sans-serif';
    context.fillStyle='#486472';
    context.fillText('UP',426,84);
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
export function CameraNormalGizmo({side,onToggle}:{
  side:CameraViewSide;onToggle:()=>void;
}) {
  const [hovered,setHovered]=useState(false);
  const texture=useMemo(()=>sideTexture(side),[side]);
  useEffect(()=>()=>texture.dispose(),[texture]);
  useEffect(()=>()=>{document.body.style.cursor='';},[]);
  const onHover=(event:ThreeEvent<PointerEvent>)=>{
    event.stopPropagation();
    setHovered(true);
    document.body.style.cursor='pointer';
  };
  const onLeave=(event:ThreeEvent<PointerEvent>)=>{
    event.stopPropagation();
    setHovered(false);
    document.body.style.cursor='';
  };
  return <group position={[-116,0,0]}
    onPointerOver={onHover} onPointerOut={onLeave}
    onPointerDown={event=>event.stopPropagation()}
    onClick={event=>{event.stopPropagation();onToggle();}}>
    {/* Extruded miniature perfboard plate, with a raised screen-printed label.
        All surfaces share the orientation compass' 3D camera response. */}
    <mesh>
      <boxGeometry args={[112,40,9]}/>
      <meshBasicMaterial color={hovered?'#9cabb7':'#667c8a'}
       />
    </mesh>
    <mesh position={[0,0,4.65]}>
      <planeGeometry args={[104,32]}/>
      <meshBasicMaterial map={texture} toneMapped={false}/>
    </mesh>
    {/* Readable from underneath as well as from above: an actual second
        printed face rather than a mirrored double-sided texture. */}
    <mesh position={[0,0,-4.65]} rotation={[0,Math.PI,0]}>
      <planeGeometry args={[104,32]}/>
      <meshBasicMaterial map={texture} toneMapped={false}/>
    </mesh>
    <mesh position={[-51,-16,5]}>
      <sphereGeometry args={[3,10,8]}/>
      <meshBasicMaterial color="#b29b66"/>
    </mesh>
    <mesh position={[51,-16,5]}>
      <sphereGeometry args={[3,10,8]}/>
      <meshBasicMaterial color="#b29b66"/>
    </mesh>
    {/* Actual 3D normal: the cone changes side, rather than a CSS arrow. */}
    <group position={[58,0,8]} rotation={[0,0,side==='component'?0:Math.PI]}>
      <mesh position={[0,14,0]}>
        <cylinderGeometry args={[2,2,11,10]}/>
        <meshBasicMaterial color="#247996"/>
      </mesh>
      <mesh position={[0,23,0]}>
        <coneGeometry args={[6,11,12]}/>
        <meshBasicMaterial color="#247996"/>
      </mesh>
    </group>
  </group>;
}
