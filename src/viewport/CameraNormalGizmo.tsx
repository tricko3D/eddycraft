import {useEffect,useMemo,useRef,useState} from 'react';
import {useFrame,type ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import type {CameraViewSide} from './camera-view-side';

function arrowShape():THREE.Shape {
  const shape=new THREE.Shape();
  shape.moveTo(-2.8,-9);
  shape.lineTo(2.8,-9);
  shape.lineTo(2.8,1);
  shape.lineTo(8,1);
  shape.lineTo(0,11);
  shape.lineTo(-8,1);
  shape.lineTo(-2.8,1);
  shape.closePath();
  return shape;
}

/** 3D-made HUD instrument, NOT a 3D world-aligned part.
 * Counter-rotate and counter-position against GizmoHelper's camera quaternion:
 * the green board remains still next to the orbit compass, regardless of
 * view rotation. Only the black arrow reverses on click.
 */
export function CameraNormalGizmo({side,onToggle}:{
  side:CameraViewSide;onToggle:()=>void;
}) {
  const [hovered,setHovered]=useState(false);
  const root=useRef<THREE.Group>(null);
  const parentRotation=useMemo(()=>new THREE.Quaternion(),[]);
  const inverse=useMemo(()=>new THREE.Quaternion(),[]);
  const fixedOffset=useMemo(()=>new THREE.Vector3(-90,0,0),[]);
  const arrow=useMemo(arrowShape,[]);
  useFrame(()=>{
    const target=root.current;
    if(!target?.parent)return;
    target.parent.getWorldQuaternion(parentRotation);
    inverse.copy(parentRotation).invert();
    target.quaternion.copy(inverse);
    target.position.copy(fixedOffset).applyQuaternion(inverse);
  });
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
  return <group ref={root} userData={{control:'camera-normal-toggle'}}
    onPointerOver={onHover} onPointerOut={onLeave}
    onPointerDown={event=>event.stopPropagation()}
    onClick={event=>{event.stopPropagation();onToggle();}}>
    <mesh>
      <boxGeometry args={[48,32,4]}/>
      <meshBasicMaterial color="#171d1b"/>
    </mesh>
    <mesh position={[0,0,2.15]}>
      <boxGeometry args={[44,28,1]}/>
      <meshBasicMaterial color={hovered?'#39ad7a':'#268b62'} toneMapped={false}/>
    </mesh>
    <mesh position={[0,0,2.75]}
      rotation={[0,0,side==='component'?0:Math.PI]}>
      <shapeGeometry args={[arrow]}/>
      <meshBasicMaterial color="#101815" side={THREE.DoubleSide}
        depthTest={false} toneMapped={false}/>
    </mesh>
  </group>;
}
