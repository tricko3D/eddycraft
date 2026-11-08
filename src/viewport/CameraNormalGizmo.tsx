import {useEffect,useMemo,useRef,useState} from 'react';
import {useFrame,type ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import type {CameraViewSide} from './camera-view-side';

/** A little board with a real perpendicular 3D arrow. Fixed HUD perspective,
 * never an in-world selection and never an axis that follows camera orbit.
 */
const BOARD_WIDTH=48;
const BOARD_HEIGHT=32;
const BOARD_THICKNESS=3;
const SHAFT_LENGTH=25;
const TIP_LENGTH=11;
const TIP_RADIUS=6;
const SHAFT_RADIUS=2.7;
const HUD_TILT=new THREE.Euler(-0.34,0.08,-0.015);

export function CameraNormalGizmo({side,onToggle}:{
  side:CameraViewSide;onToggle:()=>void;
}) {
  const [hovered,setHovered]=useState(false);
  const root=useRef<THREE.Group>(null);
  const parentRotation=useMemo(()=>new THREE.Quaternion(),[]);
  const inverse=useMemo(()=>new THREE.Quaternion(),[]);
  const fixedOffset=useMemo(()=>new THREE.Vector3(-90,0,0),[]);
  const edgeSource=useMemo(()=>new THREE.BoxGeometry(
    BOARD_WIDTH,BOARD_HEIGHT,BOARD_THICKNESS),[]);
  useFrame(()=>{
    const target=root.current;
    if(!target?.parent)return;
    // GizmoHelper rotates with the viewport; cancel its rotation so this
    // control keeps a constant readable isometric tilt on the screen.
    target.parent.getWorldQuaternion(parentRotation);
    inverse.copy(parentRotation).invert();
    target.quaternion.copy(inverse);
    target.position.copy(fixedOffset).applyQuaternion(inverse);
  });
  useEffect(()=>()=>{document.body.style.cursor='';},[]);
  useEffect(()=>()=>edgeSource.dispose(),[edgeSource]);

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
    <group rotation={HUD_TILT}>
      {/* The rectangle is one solid mesh, not a screen-space sprite. */}
      <mesh>
        <boxGeometry args={[BOARD_WIDTH,BOARD_HEIGHT,BOARD_THICKNESS]}/>
        <meshBasicMaterial color={hovered?'#32a779':'#268b62'}
          toneMapped={false}/>
      </mesh>
      {/* True black CAD-style silhouette on all twelve box edges. */}
      <lineSegments raycast={()=>null} renderOrder={4}>
        <edgesGeometry args={[edgeSource,1]}/>
        <lineBasicMaterial color="#101411" toneMapped={false}/>
      </lineSegments>
      {/* Cylinder and cone are actual 3D meshes along the board normal.
          Reversing the whole arrow makes its tip project below the board
          in solder-up mode, without rotating the green board itself. */}
      <group rotation={[0,side==='component'?0:Math.PI,0]}>
        <mesh position={[0,0,BOARD_THICKNESS/2+SHAFT_LENGTH/2]}
          rotation={[Math.PI/2,0,0]}>
          <cylinderGeometry args={[SHAFT_RADIUS,SHAFT_RADIUS,SHAFT_LENGTH,16]}/>
          <meshBasicMaterial color="#111512" toneMapped={false}/>
        </mesh>
        <mesh position={[0,0,BOARD_THICKNESS/2+SHAFT_LENGTH+TIP_LENGTH/2]}
          rotation={[Math.PI/2,0,0]}>
          <coneGeometry args={[TIP_RADIUS,TIP_LENGTH,20]}/>
          <meshBasicMaterial color="#111512" toneMapped={false}/>
        </mesh>
      </group>
    </group>
  </group>;
}
