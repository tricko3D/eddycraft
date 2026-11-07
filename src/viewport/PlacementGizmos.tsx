import { useEffect, useMemo, useRef, useState } from 'react';
import { Line } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { useEditor } from '../app/store';
import type {
  BoardDefinition, BoardInstance, ComponentPlacement, PhysicalFootprint,
} from '../domain/document';
import { componentFrame } from '../domain/physical-placement';
import {boardToWorldXZ,componentPlacementAtWorldXZ} from '../domain/component-board-transfer';
import {
  angleFromProjectedRingPointer, angleFromScreenPointer,
  projectedAxisOffsetMm, shortestAngleDelta, snapYawQuarterTurn,
} from '../domain/gizmo-movement';
import type { GizmoLayout } from './component-gizmo-layout';

type Handle = 'x+' | 'x-' | 'z+' | 'z-' | 'rotate' | 'flip';
type Drag = { pointerId: number; detach: () => void };
const X_COLOR = '#ff383f';
const Z_COLOR = '#1677ff';
const ROTATE_COLOR = '#ffb300';
const FLIP_COLOR = '#00cb8a';
const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const UP = new THREE.Vector3(0,1,0);
/** Visible gizmo thickness multiplier. Change this one value to compare
 * handle thicknesses (1 = original, 1.5 = 50% thicker, 2 = twice).
 * This does not scale arrow lengths, their hit targets or physical moves. */
export const GIZMO_THICKNESS = 1.2;
/** Render order does not affect raycasting in Three.js. Give actual gizmo
 * hit targets priority so an arrow behind another 3D component still receives
 * pointer hover/drag. Decorative lines and meshes are non-pickable. */
function gizmoHitRaycast(this:THREE.Mesh,raycaster:THREE.Raycaster,
  intersections:THREE.Intersection[]) {
  const hits:THREE.Intersection[]=[];
  THREE.Mesh.prototype.raycast.call(this,raycaster,hits);
  for(const hit of hits){hit.distance=-1;intersections.push(hit);}
}
const ARROWS: {
  id: Handle; axis:'x'|'z'; direction:[number,number,number]; color:string;
}[] = [
  {id:'x+',axis:'x',direction:[1,0,0],color:X_COLOR},
  {id:'x-',axis:'x',direction:[-1,0,0],color:X_COLOR},
  {id:'z+',axis:'z',direction:[0,0,1],color:Z_COLOR},
  {id:'z-',axis:'z',direction:[0,0,-1],color:Z_COLOR},
];

function ArrowHandle({color,direction,distance,active,onHover,onPointerDown}:{
  color:string;
  direction:[number,number,number];
  distance:number;
  active:boolean;
  onHover:(hovered:boolean)=>void;
  onPointerDown:(event:ThreeEvent<PointerEvent>)=>void;
}) {
  const unit=useMemo(()=>new THREE.Vector3(...direction),[direction]);
  const quaternion=useMemo(
    ()=>new THREE.Quaternion().setFromUnitVectors(UP,unit),[unit]);
  const length=5.8;
  const middle=unit.clone().multiplyScalar(distance+length/2);
  const head=unit.clone().multiplyScalar(distance+length+0.8);
  return <group
    onPointerDown={onPointerDown}
    onPointerOver={event=>{
      event.stopPropagation();onHover(true);document.body.style.cursor='grab';
    }}
    onPointerOut={event=>{
      event.stopPropagation();onHover(false);document.body.style.cursor='';
    }}
    onClick={event=>event.stopPropagation()}>
    <mesh position={middle} quaternion={quaternion} renderOrder={23} raycast={()=>null}>
      <cylinderGeometry args={[(active?0.24:0.17)*GIZMO_THICKNESS,(active?0.24:0.17)*GIZMO_THICKNESS,length,14]}/>
      <meshBasicMaterial color={color} depthTest={false}
        depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={head} quaternion={quaternion} renderOrder={24} raycast={()=>null}>
      <coneGeometry args={[(active?0.63:0.5)*GIZMO_THICKNESS,1.75,16]}/>
      <meshBasicMaterial color={color} depthTest={false}
        depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={middle} quaternion={quaternion} raycast={gizmoHitRaycast}>
      <cylinderGeometry args={[1.35,1.35,length+1.7,12]}/>
      <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false}/>
    </mesh>
  </group>;
}

function FlipArrow({up,active}:{
  up:boolean; active:boolean;
}) {
  const color=active?FLIP_COLOR:'#38e0c2';
  const opacity=active?1:0.58;
  return <group position={[up?-0.85:0.85,0,0]}
    rotation={up?[0,0,0]:[Math.PI,0,0]}>
    <mesh position={[0,0.2,0]} renderOrder={28} raycast={()=>null}>
      <cylinderGeometry args={[0.19*GIZMO_THICKNESS,0.19*GIZMO_THICKNESS,1.5,12]}/>
      <meshBasicMaterial color={color} transparent opacity={opacity}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
    <mesh position={[0,1.15,0]} renderOrder={28} raycast={()=>null}>
      <coneGeometry args={[0.55*GIZMO_THICKNESS,0.85,16]}/>
      <meshBasicMaterial color={color} transparent opacity={opacity}
        depthTest={false} depthWrite={false} toneMapped={false}/>
    </mesh>
  </group>;
}

/** Like the wire gizmo: actual 3D handles and no floating HTML button bar.
 * Rotation occupies the component's midheight, movement its base, and the
 * current/target side indicator is above the top of the model. */
export function PlacementGizmos({componentId,placement,board,boardInstance,footprint,layout,groupMode=false}:{
  componentId:string;
  placement:ComponentPlacement;
  board:BoardDefinition;
  boardInstance:BoardInstance;
  footprint?:PhysicalFootprint;
  layout:GizmoLayout;
  groupMode?:boolean;
}) {
  const {gl,camera,controls}=useThree();
  const dragRef=useRef<Drag|null>(null);
  const ringVisual=useRef<THREE.Group>(null);
  const arrowsVisual=useRef<THREE.Group>(null);
  const flipVisual=useRef<THREE.Group>(null);
  const scaleRef=useRef(1);
  const [hovered,setHovered]=useState<Handle|null>(null);
  const gesture=useEditor(state=>state.placementGesture);
  const active=gesture?.componentId===componentId ? gesture.candidate : null;
  const frame=componentFrame(board,placement,footprint);
  const [x,ringY,z]=layout.center;
  const [baseX,baseY,baseZ]=layout.base;
  const [topX,topY,topZ]=layout.top;
  const radius=layout.radius*1.16;
  const currentYaw=active?.rotationDeg ?? (active?.rotationQuarterTurns!==undefined
    ? active.rotationQuarterTurns*90
    : placement.rotationDeg ?? placement.rotationQuarterTurns*90);
  // World Y rotation and X/Z polar angles have opposite signs.
  const markerAngle=-currentYaw*RAD;
  const ringActive=hovered==='rotate' || gesture?.source==='rotate';
  const atCardinalStop=gesture?.source==='rotate';
  // Keep manipulators prominent in screen-space as the viewport zooms out.
  // This never scales the placed part or changes movement in millimetres.
  useFrame(()=>{
    const pivot=new THREE.Vector3(x,ringY,z);
    const cameraDistance=camera.position.distanceTo(pivot);
    const height=Math.max(1,gl.domElement.clientHeight);
    const worldPerPixel=camera instanceof THREE.PerspectiveCamera
      ?2*cameraDistance*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5)/
        Math.max(.01,camera.zoom)/height
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/Math.max(.01,camera.zoom)/height
        :cameraDistance*.001;
    const scale=THREE.MathUtils.clamp(
      56*worldPerPixel/Math.max(1,radius),.82,5.2);
    scaleRef.current=scale;
    ringVisual.current?.scale.setScalar(scale);
    arrowsVisual.current?.scale.setScalar(scale);
    flipVisual.current?.scale.setScalar(scale);
  });

  useEffect(()=>()=> {
    dragRef.current?.detach();
    dragRef.current=null;
    document.body.style.cursor='';
  },[]);

  const begin=(mode:'x'|'z'|'rotate',event:ThreeEvent<PointerEvent>)=>{
    if(event.button!==0 || placement.locked) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    dragRef.current?.detach();
    if(groupMode){
      if(!useEditor.getState().beginGroupGesture(mode==='rotate'?'rotate':'move'))return;
    }else if(!useEditor.getState().beginPlacementGesture(componentId,
      mode==='rotate'?'rotate':'move')) return;

    // Take capture on the originating 3D handle, just like the wire gizmos.
    // This retains the active trackpad/mouse pointer while it crosses other
    // meshes or leaves the ball's tiny projected hit target.
    const captureTarget=event.target instanceof Element ? event.target : null;
    try { captureTarget?.setPointerCapture(event.pointerId); } catch { /* not supported */ }
    // OrbitControls also receives canvas-level native events; disable it
    // immediately, before the reactive "manipulating" prop is rendered.
    const orbit=controls as {enabled?:boolean}|null;
    if(orbit) orbit.enabled=false;

    const startX=event.clientX,startY=event.clientY;
    const yawAtStart=placement.rotationDeg ?? placement.rotationQuarterTurns*90;
    camera.updateMatrixWorld();
    const viewport=gl.domElement.getBoundingClientRect();
    const projectedCenter=new THREE.Vector3(x,ringY,z).project(camera);
    const ringScreenX=viewport.left+(projectedCenter.x+1)*viewport.width/2;
    const ringScreenY=viewport.top+(1-projectedCenter.y)*viewport.height/2;
    const localScreen=(wx:number,wz:number)=>{
      const point=new THREE.Vector3(wx,ringY,wz).project(camera);
      return [
        (point.x-projectedCenter.x)*viewport.width/2,
        (projectedCenter.y-point.y)*viewport.height/2,
      ] as const;
    };
    const visibleRadius=radius*scaleRef.current;
    const projectedX=localScreen(x+visibleRadius,z);
    const projectedZ=localScreen(x,z+visibleRadius);
    const pointerRingAngle=(px:number,py:number)=>
      angleFromProjectedRingPointer(
        px,py,ringScreenX,ringScreenY,projectedX,projectedZ)
      ?? angleFromScreenPointer(px,py,ringScreenX,ringScreenY);
    let previousAngle=pointerRingAngle(event.clientX,event.clientY);
    let accumulated=0;
    // Screen-space axis projection, taken once at gesture start, so a move
    // remains stable as the gizmo follows the temporary model pose.
    camera.updateMatrixWorld();
    const rect=gl.domElement.getBoundingClientRect();
    const screen=(wx:number,wz:number)=>{
      const point=new THREE.Vector3(wx,baseY,wz).project(camera);
      return [(point.x+1)*rect.width/2,(1-point.y)*rect.height/2] as const;
    };
    const from=screen(baseX,baseZ);
    const to=mode==='x'
      ?screen(baseX+board.pitchMm,baseZ)
      :screen(baseX,baseZ+board.pitchMm);
    const screenStep=[to[0]-from[0],to[1]-from[1]] as const;

    const onMove=(native:PointerEvent)=>{
      if(dragRef.current?.pointerId!==native.pointerId) return;
      const state=useEditor.getState();
      if(!state.placementGesture) {
        dragRef.current?.detach();dragRef.current=null;return;
      }
      if(mode==='rotate') {
        // Recover the ring's real X/Z bearing from its projected ellipse,
        // not its apparent on-screen bearing. The fallback handles a
        // near-edge-on ellipse where the inverse becomes ill-conditioned.
        const next=pointerRingAngle(native.clientX,native.clientY);
        if(next===null) return;
        if(previousAngle!==null) accumulated+=shortestAngleDelta(next,previousAngle);
        previousAngle=next;
        const quarterTurn=snapYawQuarterTurn(yawAtStart-accumulated*DEG);
        if(groupMode){
          const delta=Math.round((-accumulated*DEG)/90);
          state.updateGroupGesture({kind:'rotate',quarterTurns:delta});
          return;
        }
        state.updatePlacementGesture({
          ...placement,
          // Only quarter turns are ever displayed or persisted. In
          // particular, clear a pre-existing free-yaw override.
          rotationQuarterTurns:quarterTurn,
          rotationDeg:undefined,
        });
      } else {
        const motion=[native.clientX-startX,native.clientY-startY] as const;
        const offset=projectedAxisOffsetMm(motion,screenStep,board.pitchMm);
        if(offset===null) return;
        const targetX=frame.position[0]+(mode==='x'?offset:0);
        const targetZ=frame.position[2]+(mode==='z'?offset:0);
        // Travel along the original board's local axes, but detect board
        // transfer in assembly world coordinates, preserving world rotation.
        if(groupMode){
          const delta=boardToWorldXZ(boardInstance,
            mode==='x'?offset:0,mode==='z'?offset:0);
          const origin=boardToWorldXZ(boardInstance,0,0);
          state.updateGroupGesture({kind:'translate',
            dx:delta[0]-origin[0],dz:delta[1]-origin[1]});
        }else{
          const [worldX,worldZ]=boardToWorldXZ(boardInstance,targetX,targetZ);
          const candidate=componentPlacementAtWorldXZ(
            state.document,placement,worldX,worldZ);
          if(candidate)state.updatePlacementGesture(candidate);
        }
      }
    };
    const end=(native:PointerEvent)=>{
      if(dragRef.current?.pointerId!==native.pointerId) return;
      dragRef.current.detach();dragRef.current=null;
      setHovered(null);document.body.style.cursor='';
      if(native.type==='pointercancel') useEditor.getState().cancelPlacementGesture();
      else useEditor.getState().commitPlacementGesture();
    };
    const detach=()=>{
      window.removeEventListener('pointermove',onMove);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      try { captureTarget?.releasePointerCapture(event.pointerId); }
      catch { /* capture may have ended during pointercancel */ }
    };
    dragRef.current={pointerId:event.pointerId,detach};
    window.addEventListener('pointermove',onMove);
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
    document.body.style.cursor='grabbing';
  };

  const hover=(handle:Handle,value:boolean)=>{
    setHovered(value?handle:null);
    document.body.style.cursor=value?'grab':'';
  };
  return <>
    {/* Ring follows model center in all three dimensions. */}
    <group ref={ringVisual} position={[x,ringY,z]}>
      <mesh rotation={[-Math.PI/2,0,0]} renderOrder={22}
        raycast={()=>null}>
        <torusGeometry args={[radius,(ringActive?0.35:0.23)*GIZMO_THICKNESS,12,96]}/>
        <meshBasicMaterial color={ringActive && atCardinalStop ? '#1af29b'
            : ringActive ? '#ffd11a' : ROTATE_COLOR}
          transparent opacity={0.94} depthTest={false} depthWrite={false}
          toneMapped={false}/>
      </mesh>
      {/* One grabbable ball, whose angle follows actual component yaw live. */}
      <group position={[Math.cos(markerAngle)*radius,0,Math.sin(markerAngle)*radius]}
        userData={{action:'Drag to rotate'}}
        onPointerDown={event=>begin('rotate',event)}
        onPointerOver={event=>{event.stopPropagation();hover('rotate',true);}}
        onPointerOut={event=>{event.stopPropagation();hover('rotate',false);}}
        onClick={event=>event.stopPropagation()}>
        <mesh renderOrder={25} raycast={()=>null}>
          <sphereGeometry args={[1.25*GIZMO_THICKNESS,20,16]}/>
          <meshStandardMaterial color={ringActive && atCardinalStop ? '#17ffa6'
              : ringActive ? '#fff032' : ROTATE_COLOR}
            metalness={0.32} roughness={0.3} depthTest={false} depthWrite={false}/>
        </mesh>
        {/* Raycast target is larger than the decorative ball: useful on a
            dense Retina trackpad screen without making the ball look huge. */}
        <mesh raycast={gizmoHitRaycast}>
          <sphereGeometry args={[Math.max(2.65,1.25*GIZMO_THICKNESS+0.75),16,12]}/>
          <meshBasicMaterial transparent opacity={0}
            depthTest={false} depthWrite={false}/>
        </mesh>
      </group>
    </group>

    {/* X/Z axis arrows remain at the base, not the middle or top. */}
    <group ref={arrowsVisual} position={[baseX,baseY,baseZ]}>
      <Line points={[[-radius*0.65,0,0],[radius*0.65,0,0]]}
        color={X_COLOR} lineWidth={1.6*GIZMO_THICKNESS}/>
      <Line points={[[0,0,-radius*0.65],[0,0,radius*0.65]]}
        color={Z_COLOR} lineWidth={1.6*GIZMO_THICKNESS}/>
      {ARROWS.map(arrow=><ArrowHandle key={arrow.id}
        direction={arrow.direction} color={arrow.color}
        distance={radius*0.68}
        active={hovered===arrow.id}
        onHover={on=>hover(arrow.id,on)}
        onPointerDown={event=>begin(arrow.axis,event)}/>)}
    </group>

    {/* Current mounting normal is muted, the opposite normal is green.
        Top-mounted: faded up and green down. Bottom-mounted: the reverse. */}
    <group ref={flipVisual} position={[topX,topY,topZ]}>
      {/* Only the actual manipulation marker has a finger cursor; the
          containing component and its rotation ring are not pick targets. */}
      <group raycast={()=>null}>
        <FlipArrow up active={placement.side==='bottom'}/>
        <FlipArrow up={false} active={placement.side==='top'}/>
      </group>
      <mesh raycast={gizmoHitRaycast} userData={{action:'Flip component to other board face'}}
        onPointerDown={event=>event.stopPropagation()}
        onPointerOver={event=>{
          event.stopPropagation();setHovered('flip');
          document.body.style.cursor='pointer';
        }}
        onPointerOut={event=>{
          event.stopPropagation();setHovered(null);document.body.style.cursor='';
        }}
        onClick={event=>{
          event.stopPropagation();
          if(groupMode)useEditor.getState().flipSelectedGroup();
          else useEditor.getState().flipSelectedComponent();
        }}>
        <sphereGeometry args={[2.0,14,12]}/>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false}/>
      </mesh>
    </group>
  </>;
}
