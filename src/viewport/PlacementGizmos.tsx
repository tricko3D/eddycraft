import { useEffect, useRef, useState } from 'react';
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
import {startPointerDrag,type PointerDragSession} from '../input/pointer-controller';
import {GIZMO_PIXELS,GIZMO_THICKNESS} from './gizmos/gizmo-theme';
import {PlanarComponentControls,ComponentFlipControl,type PlanarHandle,type PlanarAction} from './gizmos/PlanarComponentControls';
import {gizmoScreenScale} from './gizmos/screen-size';
export {GIZMO_THICKNESS} from './gizmos/gizmo-theme';

type Handle = PlanarHandle;
type Drag = PointerDragSession;
const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

/** Component gizmo: all planar move and rotate elements share exactly one
 * board-face world Y. Only the side-flip marker extends along world Y. */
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
  const scaleRef=useRef(1);
  const [hovered,setHovered]=useState<Handle|null>(null);
  const gesture=useEditor(state=>state.placementGesture);
  const active=gesture?.componentId===componentId ? gesture.candidate : null;
  const frame=componentFrame(board,placement,footprint);
  const [x,planeY,z]=layout.center;
  const [baseX,baseY,baseZ]=layout.base;
  const radius=layout.radius*1.16;
  const currentYaw=(groupMode?0:(active?.rotationDeg ??
    (active?.rotationQuarterTurns!==undefined
      ? active.rotationQuarterTurns*90
      : placement.rotationDeg ?? placement.rotationQuarterTurns*90)))+
    (groupMode?0:boardInstance.rotationQuarterTurns*90);
  // World Y rotation and X/Z polar angles have opposite signs.
  const markerAngle=-currentYaw*RAD;
  // Keep manipulators prominent in screen-space as the viewport zooms out.
  // This never scales the placed part or changes movement in millimetres.
  useFrame(()=>{
    const pivot=new THREE.Vector3(x,planeY,z);
    const cameraDistance=camera.position.distanceTo(pivot);
    const height=Math.max(1,gl.domElement.clientHeight);
    const worldPerPixel=camera instanceof THREE.PerspectiveCamera
      ?2*cameraDistance*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5)/
        Math.max(.01,camera.zoom)/height
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/Math.max(.01,camera.zoom)/height
        :cameraDistance*.001;
    const ringScale=gizmoScreenScale(worldPerPixel,radius,GIZMO_PIXELS.component);
    scaleRef.current=ringScale;
    ringVisual.current?.scale.setScalar(ringScale);
  });

  useEffect(()=>()=> {
    dragRef.current?.cancel();
    dragRef.current=null;
    document.body.style.cursor='';
  },[]);

  const begin=(mode:PlanarAction,event:ThreeEvent<PointerEvent>)=>{
    if(event.button!==0 || placement.locked) return;
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    dragRef.current?.cancel();
    if(groupMode){
      if(!useEditor.getState().beginGroupGesture(mode==='rotate'?'rotate':'move'))return;
    }else if(!useEditor.getState().beginPlacementGesture(componentId,
      mode==='rotate'?'rotate':'move')) return;

    const startX=event.clientX,startY=event.clientY;
    const yawAtStart=(placement.rotationDeg ?? placement.rotationQuarterTurns*90)+
      boardInstance.rotationQuarterTurns*90;
    camera.updateMatrixWorld();
    const viewport=gl.domElement.getBoundingClientRect();
    const projectedCenter=new THREE.Vector3(x,planeY,z).project(camera);
    const ringScreenX=viewport.left+(projectedCenter.x+1)*viewport.width/2;
    const ringScreenY=viewport.top+(1-projectedCenter.y)*viewport.height/2;
    const localScreen=(wx:number,wz:number)=>{
      const point=new THREE.Vector3(wx,planeY,wz).project(camera);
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
    // Free movement follows the true board plane, even at oblique camera angles.
    const plane=new THREE.Plane(new THREE.Vector3(0,1,0),-planeY);
    const ray=new THREE.Raycaster();
    const pointerOnPlane=(clientX:number,clientY:number)=>{
      const ndc=new THREE.Vector2(
        (clientX-viewport.left)/viewport.width*2-1,
        1-(clientY-viewport.top)/viewport.height*2,
      );
      ray.setFromCamera(ndc,camera);
      return ray.ray.intersectPlane(plane,new THREE.Vector3());
    };
    const startWorld=mode==='free'?pointerOnPlane(startX,startY):null;

    const onMove=(native:PointerEvent)=>{
      if(native.pointerId!==event.pointerId) return;
      const state=useEditor.getState();
      if(!state.placementGesture) {
        dragRef.current?.cancel();dragRef.current=null;return;
      }
      if(mode==='rotate') {
        // Recover the ring's real X/Z bearing from its projected ellipse,
        // not its apparent on-screen bearing. The fallback handles a
        // near-edge-on ellipse where the inverse becomes ill-conditioned.
        const next=pointerRingAngle(native.clientX,native.clientY);
        if(next===null) return;
        if(previousAngle!==null) accumulated+=shortestAngleDelta(next,previousAngle);
        previousAngle=next;
        const quarterTurn=snapYawQuarterTurn(
          yawAtStart-accumulated*DEG-boardInstance.rotationQuarterTurns*90);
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
        let dx=0,dz=0;
        if(mode==='free'){
          const now=pointerOnPlane(native.clientX,native.clientY);
          if(!startWorld||!now)return;
          dx=now.x-startWorld.x;
          dz=now.z-startWorld.z;
        }else{
          const motion=[native.clientX-startX,native.clientY-startY] as const;
          const offset=projectedAxisOffsetMm(motion,screenStep,board.pitchMm);
          if(offset===null)return;
          dx=mode==='x'?offset:0;
          dz=mode==='z'?offset:0;
        }
        if(groupMode){
          state.updateGroupGesture({kind:'translate',dx,dz});
        }else{
          const [anchorX,anchorZ]=boardToWorldXZ(boardInstance,
            frame.position[0],frame.position[2]);
          const candidate=componentPlacementAtWorldXZ(
            state.document,placement,anchorX+dx,anchorZ+dz);
          if(candidate)state.updatePlacementGesture(candidate);
        }
      }
    };
    dragRef.current=startPointerDrag({
      pointerId:event.pointerId,host:window,captureTarget:gl.domElement,
      controls:controls as {enabled?:boolean}|null,
      cursorTarget:document.body,cursor:'grabbing',onMove,
      onFinish:(commit)=>{
        dragRef.current=null;
        setHovered(null);
        if(commit)useEditor.getState().commitPlacementGesture();
        else useEditor.getState().cancelPlacementGesture();
      },
    });
  };

  const hover=(handle:Handle|null)=>{
    setHovered(handle);
    document.body.style.cursor=handle?(handle==='flip'?'pointer':'grab'):'';
  };
  return <group ref={ringVisual} position={[x,planeY,z]}>
    <PlanarComponentControls radius={radius} markerAngle={markerAngle}
      hovered={hovered} onBegin={begin} onHover={hover}/>
    <ComponentFlipControl radius={radius}
      toBottom={placement.side==='top'} hovered={hovered==='flip'}
      onHover={hover}
      onFlip={()=>{
        if(groupMode)useEditor.getState().flipSelectedGroup();
        else useEditor.getState().flipSelectedComponent();
      }}/>
  </group>;
}
