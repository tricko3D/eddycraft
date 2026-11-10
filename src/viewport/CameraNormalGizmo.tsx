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
/** Fixed mesh angle. 0° is edge-on; 90° faces the viewer. */
export const HUD_BOARD_PITCH_DEG=0;
const HUD_RIGHT_PX=158;
const HUD_BOTTOM_PX=68;
// Keep the interactive 3D HUD close to the camera so the scene cannot
// occlude it, while its own board, shaft and tip use real depth testing.
const HUD_CAMERA_DISTANCE=1;
const HUD_TILT=new THREE.Euler(
  THREE.MathUtils.degToRad(HUD_BOARD_PITCH_DEG),0,0,
);

export function CameraNormalGizmo({side,onToggle}:{
  side:CameraViewSide;onToggle:()=>void;
}) {
  const [hovered,setHovered]=useState(false);
  const root=useRef<THREE.Group>(null);
  const cameraOrientation=useMemo(()=>new THREE.Quaternion(),[]);
  const cameraPosition=useMemo(()=>new THREE.Vector3(),[]);
  const screenOffset=useMemo(()=>new THREE.Vector3(),[]);
  const edgeSource=useMemo(()=>new THREE.BoxGeometry(
    BOARD_WIDTH,BOARD_THICKNESS,BOARD_HEIGHT),[]);
  useFrame(({camera,size})=>{
    const target=root.current;
    if(!target||!size.height)return;
    // Anchor directly to the main camera in screen-pixel space. This is
    // independent of GizmoHelper's rotating helper camera and avoids the
    // previous small orbit-dependent shifts caused by inverse parent math.
    const visibleHeight=camera instanceof THREE.PerspectiveCamera
      ?2*HUD_CAMERA_DISTANCE*Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/camera.zoom
        :0;
    const worldPerPixel=visibleHeight/size.height;
    camera.getWorldQuaternion(cameraOrientation);
    camera.getWorldPosition(cameraPosition);
    screenOffset.set(
      (size.width/2-HUD_RIGHT_PX)*worldPerPixel,
      (-size.height/2+HUD_BOTTOM_PX)*worldPerPixel,
      -HUD_CAMERA_DISTANCE,
    );
    target.position.copy(screenOffset).applyQuaternion(cameraOrientation)
      .add(cameraPosition);
    target.quaternion.copy(cameraOrientation);
    target.scale.setScalar(worldPerPixel);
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
  return <group ref={root}
    userData={{control:'camera-normal-toggle',editorPickPriority:150}}
    onPointerOver={onHover} onPointerOut={onLeave}
    onPointerDown={event=>event.stopPropagation()}
    onClick={event=>{event.stopPropagation();onToggle();}}>
    <group rotation={HUD_TILT}>
      {/* The rectangle is one solid mesh, not a screen-space sprite. */}
      <mesh renderOrder={1000}>
        <boxGeometry args={[BOARD_WIDTH,BOARD_THICKNESS,BOARD_HEIGHT]}/>
        <meshBasicMaterial color={hovered?'#32a779':'#268b62'}
          depthTest depthWrite polygonOffset polygonOffsetFactor={1}
          polygonOffsetUnits={1} toneMapped={false}/>
      </mesh>
      {/* True black CAD-style silhouette on all twelve box edges. */}
      <lineSegments raycast={()=>null} renderOrder={1001}>
        <edgesGeometry args={[edgeSource,1]}/>
        <lineBasicMaterial color="#101411" depthTest
          depthWrite={false} toneMapped={false}/>
      </lineSegments>
      {/* Board lies in its local XZ plane. The arrow stands perpendicular,
          along local +Y, not toward the camera along +Z. This produces the
          upright silhouette the previous version lacked. */}
      <group rotation={[0,0,side==='component'?0:Math.PI]}>
        <mesh position={[0,BOARD_THICKNESS/2+SHAFT_LENGTH/2,0]}
          renderOrder={1002}>
          <cylinderGeometry args={[SHAFT_RADIUS,SHAFT_RADIUS,SHAFT_LENGTH,16]}/>
          <meshBasicMaterial color="#111512" depthTest depthWrite
            toneMapped={false}/>
        </mesh>
        <mesh position={[0,BOARD_THICKNESS/2+SHAFT_LENGTH+TIP_LENGTH/2,0]}
          renderOrder={1003}>
          <coneGeometry args={[TIP_RADIUS,TIP_LENGTH,20]}/>
          <meshBasicMaterial color="#111512" depthTest depthWrite
            toneMapped={false}/>
        </mesh>
      </group>
    </group>
  </group>;
}
