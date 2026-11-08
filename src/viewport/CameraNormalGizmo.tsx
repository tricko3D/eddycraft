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
/** HUD board's visible incline. Fine-tune this one variable (degrees):
 * 0° is edge-on, 90° faces the camera. A value around 42° keeps the board
 * visibly three-dimensional and the perpendicular arrow visibly upright.
 */
export const HUD_BOARD_PITCH_DEG=42;
const HUD_TILT=new THREE.Euler(
  THREE.MathUtils.degToRad(HUD_BOARD_PITCH_DEG),0.08,0,
);

export function CameraNormalGizmo({side,onToggle}:{
  side:CameraViewSide;onToggle:()=>void;
}) {
  const [hovered,setHovered]=useState(false);
  const root=useRef<THREE.Group>(null);
  const parentRotation=useMemo(()=>new THREE.Quaternion(),[]);
  const inverse=useMemo(()=>new THREE.Quaternion(),[]);
  const fixedOffset=useMemo(()=>new THREE.Vector3(-90,0,0),[]);
  const edgeSource=useMemo(()=>new THREE.BoxGeometry(
    BOARD_WIDTH,BOARD_THICKNESS,BOARD_HEIGHT),[]);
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
        <boxGeometry args={[BOARD_WIDTH,BOARD_THICKNESS,BOARD_HEIGHT]}/>
        <meshBasicMaterial color={hovered?'#32a779':'#268b62'}
          toneMapped={false}/>
      </mesh>
      {/* True black CAD-style silhouette on all twelve box edges. */}
      <lineSegments raycast={()=>null} renderOrder={4}>
        <edgesGeometry args={[edgeSource,1]}/>
        <lineBasicMaterial color="#101411" toneMapped={false}/>
      </lineSegments>
      {/* Board lies in its local XZ plane. The arrow stands perpendicular,
          along local +Y, not toward the camera along +Z. This produces the
          upright silhouette the previous version lacked. */}
      <group rotation={[0,0,side==='component'?0:Math.PI]}>
        <mesh position={[0,BOARD_THICKNESS/2+SHAFT_LENGTH/2,0]}
          renderOrder={5}>
          <cylinderGeometry args={[SHAFT_RADIUS,SHAFT_RADIUS,SHAFT_LENGTH,16]}/>
          <meshBasicMaterial color="#111512" depthTest={false}
            toneMapped={false}/>
        </mesh>
        <mesh position={[0,BOARD_THICKNESS/2+SHAFT_LENGTH+TIP_LENGTH/2,0]}
          renderOrder={6}>
          <coneGeometry args={[TIP_RADIUS,TIP_LENGTH,20]}/>
          <meshBasicMaterial color="#111512" depthTest={false}
            toneMapped={false}/>
        </mesh>
      </group>
    </group>
  </group>;
}
