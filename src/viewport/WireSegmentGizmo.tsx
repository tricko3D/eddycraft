import {useEffect,useMemo,useRef,useState} from 'react';
import {Html} from '@react-three/drei';
import {useFrame,useThree,type ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import type {WirePath,ProjectDocument} from '../domain/document';
import type {Vec3} from '../domain/geometry';
import {physicalWireOf,physicalWiresOf} from '../wiring/editor/proposal-adapter';
import {displaceSegment,signedElevationLevels} from '../wiring/engine/segments';
import {validateWireProposal} from '../wiring/engine/collisions';
import {useEditor} from '../app/store';
import {startPointerDrag,type PointerDragSession} from '../input/pointer-controller';
import {AxisHandleVisual} from './gizmos/AxisHandleVisual';
import {gizmoScreenScale} from './gizmos/screen-size';
import {GIZMO_PIXELS} from './gizmos/gizmo-theme';

function screenPoint(camera:THREE.Camera,point:Vec3,width:number,height:number){
  const projected=new THREE.Vector3(...point).project(camera);
  return {x:(projected.x+1)*width/2,y:(1-projected.y)*height/2};
}
interface MoveHandleProps {
  axis:Vec3;
  center:Vec3;
  stepMm:number;
  project:ProjectDocument;
  wire:WirePath;
  segmentIndex:number;
  muted:boolean;
  onPreview:(candidate:WirePath|null)=>void;
  onGesture:(active:boolean)=>void;
}
function SegmentHandle({axis,center,stepMm,project,wire,segmentIndex,muted,
  onPreview,onGesture}:MoveHandleProps) {
  const camera=useThree(state=>state.camera);
  const size=useThree(state=>state.size);
  const controls=useThree(state=>state.controls) as {enabled?:boolean}|null;
  const dom=useThree(state=>state.gl.domElement);
  const group=useRef<THREE.Group>(null);
  const drag=useRef<PointerDragSession|null>(null);
  const cursor=useRef({x:0,y:0});
  const screenStep=useRef({x:1,y:0});
  const candidate=useRef<WirePath|null>(null);
  const [hovered,setHovered]=useState(false);
  const [steps,setSteps]=useState(0);
  const [invalid,setInvalid]=useState(false);
  const vertical=Math.abs(axis[1])>0.5;
  const arrowLength=2.3;
  const color=vertical?'#21c55d':axis[0]?'#0078ff':'#00b8ff';
  const quat=useMemo(()=>new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0,1,0),new THREE.Vector3(...axis)),[axis[0],axis[1],axis[2]]);
  useFrame(()=>{
    const distance=camera.position.distanceTo(new THREE.Vector3(...center));
    const pixels=Math.max(1,size.height);
    const mmPerPixel=camera instanceof THREE.PerspectiveCamera
      ?2*distance*Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)/
        Math.max(.01,camera.zoom)/pixels
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/Math.max(.01,camera.zoom)/pixels
        :distance*.001;
    group.current?.scale.setScalar(gizmoScreenScale(mmPerPixel,arrowLength,GIZMO_PIXELS.wire));
  });
  useEffect(()=>()=>{drag.current?.cancel();drag.current=null;},[]);
  const begin=(event:ThreeEvent<PointerEvent>)=>{
    if(event.button!==0||drag.current)return;
    event.stopPropagation();
    onGesture(true);
    cursor.current={x:event.clientX,y:event.clientY};
    const from=screenPoint(camera,center,size.width,size.height);
    const to=screenPoint(camera,[
      center[0]+axis[0]*stepMm,center[1]+axis[1]*stepMm,
      center[2]+axis[2]*stepMm],size.width,size.height);
    let dx=to.x-from.x,dy=to.y-from.y;
    const magnitude=Math.hypot(dx,dy);
    if(magnitude<9){
      if(magnitude>1){dx=10*dx/magnitude;dy=10*dy/magnitude;}
      else {dx=vertical?0:axis[0]?axis[0]*12:axis[2]*12;
        dy=vertical?(axis[1]>0?-12:12):0;}
    }
    screenStep.current={x:dx,y:dy};
    candidate.current=null;
    onPreview(null);
    setSteps(0);
    setInvalid(false);
    drag.current=startPointerDrag({
      pointerId:event.pointerId,host:window,captureTarget:dom,
      controls,cursorTarget:document.body,cursor:'grabbing',
      onMove:move=>{
        const dx=move.clientX-cursor.current.x,dy=move.clientY-cursor.current.y;
        const v=screenStep.current;
        const number=Math.max(-150,Math.min(150,
          Math.round((dx*v.x+dy*v.y)/(v.x*v.x+v.y*v.y))));
        setSteps(number);
        if(number===0){candidate.current=null;setInvalid(false);onPreview(null);return;}
        const physical=physicalWireOf(project,wire);
        const moved=displaceSegment(physical,segmentIndex,
          [axis[0]*number*stepMm,axis[1]*number*stepMm,
            axis[2]*number*stepMm],physicalWiresOf(project).filter(w=>w.id!==wire.id));
        if(!moved||validateWireProposal(project,moved,
          physicalWiresOf(project).filter(w=>w.id!==wire.id)).length){
          setInvalid(true);candidate.current=null;onPreview(null);return;
        }
        const next:WirePath={...wire,points:moved.points};
        setInvalid(false);
        candidate.current=next;
        onPreview(next);
      },
      onFinish:commit=>{
        drag.current=null;
        onGesture(false);
        if(commit&&candidate.current)useEditor.getState().commitWireSegmentDrag(candidate.current);
        candidate.current=null;
        onPreview(null);
        setHovered(false);
        setSteps(0);
        setInvalid(false);
      },
    });
  };
  return <group position={center} ref={group}
    onPointerDown={muted?undefined:begin}
    onPointerOver={event=>{event.stopPropagation();setHovered(true);}}
    onPointerOut={event=>{event.stopPropagation();setHovered(false);}}
    onClick={event=>event.stopPropagation()}>
    <group quaternion={quat}>
      <AxisHandleVisual color={color} opacity={muted ? 0.1 : hovered ? 1 : 0.82}
        shaftLength={arrowLength} shaftCenterY={arrowLength/2+.16}
        shaftRadius={hovered ? .19 : .14} headCenterY={arrowLength+.16}
        headRadius={hovered ? .47 : .38} headHeight={.72}
        hitRadius={.38} hitLength={arrowLength} hitHeadRadius={.54}
        renderOrder={8}/>
    </group>
    {vertical&&steps!==0&&<Html position={[0,2.8,0]} center
      style={{pointerEvents:'none'}}>
      <div style={{whiteSpace:'nowrap',background:invalid?'#9f2222':'#223044',
        color:'#fff',fontSize:12,fontWeight:700,padding:'3px 7px',
        borderRadius:4}}>
        {signedElevationLevels(steps*stepMm,wire.diameterMm??.54,
          stepMm-(wire.diameterMm??.54))>0?'+':''}
        {signedElevationLevels(steps*stepMm,wire.diameterMm??.54,
          stepMm-(wire.diameterMm??.54))}
      </div>
    </Html>}
  </group>;
}

/** Segment editing uses one constrained pointer gesture and one document
 * commit. The endpoint anchors are immutable; the pure solver reconnects
 * adjoining orthogonal elbows. */
export function WireSegmentGizmo({project,wire,segmentIndex,onPreview,onGesture}:{
  project:ProjectDocument;wire:WirePath;segmentIndex:number;
  onPreview:(wire:WirePath|null)=>void;
  onGesture:(active:boolean)=>void;
}) {
  const [active,setActive]=useState<number|null>(null);
  const a=wire.points[segmentIndex],b=wire.points[segmentIndex+1];
  if(!a||!b)return null;
  const axis=[0,1,2].find(i=>Math.abs(a[i]-b[i])>1e-5);
  if(axis===undefined)return null;
  const center:Vec3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  const diameter=wire.diameterMm??.54;
  const stepY=diameter+.12;
  const board=project.boardInstances?.find(item=>item.id===
    (wire.start.boardId??'board-primary'));
  const pitch=board?.definition.pitchMm??project.board.pitchMm;
  const handles:[Vec3,number][]=[];
  if(axis!==0)handles.push([[1,0,0],pitch], [[-1,0,0],pitch]);
  if(axis!==2)handles.push([[0,0,1],pitch], [[0,0,-1],pitch]);
  if(axis!==1)handles.push([[0,1,0],stepY], [[0,-1,0],stepY]);
  return <>
    {handles.map(([direction,step],i)=><SegmentHandle
      key={i} axis={direction} center={center} stepMm={step}
      wire={wire} project={project} segmentIndex={segmentIndex}
      muted={active!==null&&active!==i}
      onPreview={onPreview}
      onGesture={state=>{
        setActive(current=>state?i:current===i?null:current);
        onGesture(state);
      }}/>)}
  </>;
}
