import {useMemo,useRef} from 'react';
import {useFrame,type ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import {GIZMO_PICK_DATA} from './viewport-picking';
import {verticalBillboardYaw} from './flip-orientation';

/**
 * Board-plane component controls. This is 2D geometry, not a thin 3D extrude:
 * every move arrow, square, ring and knob has local z=0. The X/Z board
 * perspective comes only from the camera, and all parts share one transform.
 *
 * SVG sources live under ./assets; these shapes reproduce the same ivory and
 * black silhouettes with independent hit regions and hover materials.
 */
export const PLANAR_GIZMO_COLORS={
  ivory:'#E5DCCD', ink:'#141411', hover:'#F8EAC6',
} as const;

export type PlanarHandle='x+'|'x-'|'z+'|'z-'|'rotate'|'free'|'flip';
export type PlanarAction='x'|'z'|'rotate'|'free';

const NO_DEPTH={depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide} as const;

function polygon(coords:readonly (readonly [number,number])[]):THREE.Shape {
  const shape=new THREE.Shape();
  coords.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));
  shape.closePath();
  return shape;
}

/** Arrow geometry is authored about the center in units of rotation radius. */
const AXIS_ARROW=polygon([
  [0,0.686],[0.195,0.456],[0.101,0.456],[0.101,0.237],
  [-0.101,0.237],[-0.101,0.456],[-0.195,0.456],
]);
const FLIP_ARROW=polygon([
  [-0.12,0.37],[0.12,0.37],[0.12,-0.3],
  [0.34,-0.3],[0,-0.72],[-0.34,-0.3],[-0.12,-0.3],
]);
const FLIP_LAYER=polygon([
  [-0.36,0],[0,0.13],[0.36,0],[0,-0.13],
]);

function FlatShape({shape,fill,outlineScale=1.09}:{
  shape:THREE.Shape;fill:string;outlineScale?:number;
}) {
  return <>
    <mesh scale={[outlineScale,outlineScale,1]} renderOrder={31} raycast={()=>null}>
      <shapeGeometry args={[shape]}/>
      <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
    </mesh>
    <mesh renderOrder={32} raycast={()=>null}>
      <shapeGeometry args={[shape]}/>
      <meshBasicMaterial color={fill} {...NO_DEPTH}/>
    </mesh>
  </>;
}

function AxisArrow({radius,handle,angle,hovered,onBegin,onHover}:{
  radius:number;
  handle:'x+'|'x-'|'z+'|'z-';
  angle:number;hovered:boolean;
  onBegin:(action:PlanarAction,event:ThreeEvent<PointerEvent>)=>void;
  onHover:(handle:PlanarHandle|null)=>void;
}) {
  const action=handle.startsWith('x')?'x':'z';
  return <group rotation={[0,0,angle]} scale={[radius,radius,1]}>
    <FlatShape shape={AXIS_ARROW}
      fill={hovered?PLANAR_GIZMO_COLORS.hover:PLANAR_GIZMO_COLORS.ivory}/>
    <mesh userData={GIZMO_PICK_DATA} scale={[1.25,1.13,1]}
      onPointerDown={event=>onBegin(action,event)}
      onPointerOver={event=>{event.stopPropagation();onHover(handle);}}
      onPointerOut={event=>{event.stopPropagation();onHover(null);}}
      onClick={event=>event.stopPropagation()}>
      <shapeGeometry args={[AXIS_ARROW]}/>
      <meshBasicMaterial transparent opacity={0} {...NO_DEPTH}/>
    </mesh>
  </group>;
}

function RotationRing({radius,hovered,onBegin,onHover}:{
  radius:number;hovered:boolean;
  onBegin:(action:PlanarAction,event:ThreeEvent<PointerEvent>)=>void;
  onHover:(handle:PlanarHandle|null)=>void;
}) {
  // Reference SVG: radius 169, black width 34, ivory width 25.
  // Both annuli are coincident on the same XY plane, with no mesh thickness.
  return <group>
    <mesh renderOrder={21} raycast={()=>null}>
      <ringGeometry args={[radius*0.9,radius*1.1,96]}/>
      <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
    </mesh>
    <mesh renderOrder={22} raycast={()=>null}>
      <ringGeometry args={[radius*0.926,radius*1.074,96]}/>
      <meshBasicMaterial color={hovered?PLANAR_GIZMO_COLORS.hover:PLANAR_GIZMO_COLORS.ivory}
        {...NO_DEPTH}/>
    </mesh>
    {[0,Math.PI/2,Math.PI,3*Math.PI/2].map(angle=>
      <group key={angle} rotation={[0,0,angle]}
        position={[Math.cos(angle)*radius,Math.sin(angle)*radius,0]}>
        <mesh renderOrder={33} raycast={()=>null}>
          <planeGeometry args={[radius*.102,radius*.19]}/>
          <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
        </mesh>
        <mesh renderOrder={34} raycast={()=>null}>
          <planeGeometry args={[radius*.076,radius*.16]}/>
          <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ivory} {...NO_DEPTH}/>
        </mesh>
      </group>)}
    <mesh userData={GIZMO_PICK_DATA}
      onPointerDown={event=>onBegin('rotate',event)}
      onPointerOver={event=>{event.stopPropagation();onHover('rotate');}}
      onPointerOut={event=>{event.stopPropagation();onHover(null);}}
      onClick={event=>event.stopPropagation()}>
      <ringGeometry args={[radius*.83,radius*1.17,96]}/>
      <meshBasicMaterial transparent opacity={0} {...NO_DEPTH}/>
    </mesh>
  </group>;
}

function RotationKnob({radius,angle,hovered,onBegin,onHover}:{
  radius:number;angle:number;hovered:boolean;
  onBegin:(action:PlanarAction,event:ThreeEvent<PointerEvent>)=>void;
  onHover:(handle:PlanarHandle|null)=>void;
}) {
  const [x,y]=[Math.cos(angle)*radius,Math.sin(angle)*radius];
  return <group position={[x,y,0]} rotation={[0,0,angle+Math.PI/2]}>
    <mesh renderOrder={40} raycast={()=>null}>
      <planeGeometry args={[radius*.325,radius*.204]}/>
      <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
    </mesh>
    <mesh renderOrder={41} raycast={()=>null}>
      <planeGeometry args={[radius*.294,radius*.169]}/>
      <meshBasicMaterial color={hovered?PLANAR_GIZMO_COLORS.hover:PLANAR_GIZMO_COLORS.ivory}
        {...NO_DEPTH}/>
    </mesh>
    {[-.057,0,.057].map(offset=>
      <mesh key={offset} position={[radius*offset,0,0]} renderOrder={42} raycast={()=>null}>
        <planeGeometry args={[radius*.014,radius*.112]}/>
        <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
      </mesh>)}
    <mesh userData={GIZMO_PICK_DATA}
      onPointerDown={event=>onBegin('rotate',event)}
      onPointerOver={event=>{event.stopPropagation();onHover('rotate');}}
      onPointerOut={event=>{event.stopPropagation();onHover(null);}}
      onClick={event=>event.stopPropagation()}>
      <planeGeometry args={[radius*.45,radius*.35]}/>
      <meshBasicMaterial transparent opacity={0} {...NO_DEPTH}/>
    </mesh>
  </group>;
}

export function PlanarComponentControls({radius,markerAngle,hovered,onBegin,onHover}:{
  radius:number;markerAngle:number;hovered:PlanarHandle|null;
  onBegin:(action:PlanarAction,event:ThreeEvent<PointerEvent>)=>void;
  onHover:(handle:PlanarHandle|null)=>void;
}) {
  // The parent is in world XYZ where Y is the board normal. Rotating the
  // local XY sprite onto world XZ preserves true camera perspective.
  const arrows=useMemo(()=>[
    {id:'z-' as const,angle:0},
    {id:'x+' as const,angle:-Math.PI/2},
    {id:'z+' as const,angle:Math.PI},
    {id:'x-' as const,angle:Math.PI/2},
  ],[]);
  return <group rotation={[-Math.PI/2,0,0]}>
    <RotationRing radius={radius} hovered={hovered==='rotate'}
      onBegin={onBegin} onHover={onHover}/>
    {arrows.map(arrow=><AxisArrow key={arrow.id}
      radius={radius} handle={arrow.id} angle={arrow.angle}
      hovered={hovered===arrow.id} onBegin={onBegin} onHover={onHover}/>)}
    <mesh renderOrder={36} raycast={()=>null}>
      <planeGeometry args={[radius*.337,radius*.337]}/>
      <meshBasicMaterial color={PLANAR_GIZMO_COLORS.ink} {...NO_DEPTH}/>
    </mesh>
    <mesh renderOrder={37} raycast={()=>null}>
      <planeGeometry args={[radius*.298,radius*.298]}/>
      <meshBasicMaterial color={hovered==='free'
        ?PLANAR_GIZMO_COLORS.hover:PLANAR_GIZMO_COLORS.ivory} {...NO_DEPTH}/>
    </mesh>
    <mesh userData={GIZMO_PICK_DATA}
      onPointerDown={event=>onBegin('free',event)}
      onPointerOver={event=>{event.stopPropagation();onHover('free');}}
      onPointerOut={event=>{event.stopPropagation();onHover(null);}}
      onClick={event=>event.stopPropagation()}>
      <planeGeometry args={[radius*.39,radius*.39]}/>
      <meshBasicMaterial transparent opacity={0} {...NO_DEPTH}/>
    </mesh>
    <RotationKnob radius={radius} angle={markerAngle-Math.PI/4}
      hovered={hovered==='rotate'} onBegin={onBegin} onHover={onHover}/>
  </group>;
}

/** Vertical 2D plate; the only control that leaves the board's XZ plane. */
export function ComponentFlipControl({radius,toBottom,hovered,onFlip,onHover}:{
  radius:number;toBottom:boolean;hovered:boolean;
  onFlip:()=>void;onHover:(handle:PlanarHandle|null)=>void;
}) {
  const fill=hovered?PLANAR_GIZMO_COLORS.hover:PLANAR_GIZMO_COLORS.ivory;
  // A cylindrical billboard: turn only around the world-up board normal.
  // This keeps the sprite's vertical arrow truly vertical while showing its
  // flat face to the camera from any non-polar orbit azimuth.
  const facing=useRef<THREE.Group>(null);
  const worldPosition=useMemo(()=>new THREE.Vector3(),[]);
  useFrame(({camera})=>{
    const marker=facing.current;
    if(!marker)return;
    marker.getWorldPosition(worldPosition);
    marker.rotation.y=verticalBillboardYaw(
      camera.position.x,camera.position.z,
      worldPosition.x,worldPosition.z,marker.rotation.y,
    );
  });
  return <group position={[radius*1.38,(toBottom?1:-1)*radius*.56,0]}>
    <group ref={facing}>
      <group rotation={[0,0,toBottom?0:Math.PI]} scale={[radius,radius,1]}>
      <FlatShape shape={FLIP_ARROW} fill={fill}/>
      <group position={[0,.65,0]}><FlatShape shape={FLIP_LAYER} fill={fill}/></group>
      <group position={[0,-.86,0]}><FlatShape shape={FLIP_LAYER} fill={fill}/></group>
      <mesh userData={GIZMO_PICK_DATA}
        onPointerDown={event=>event.stopPropagation()}
        onPointerOver={event=>{event.stopPropagation();onHover('flip');}}
        onPointerOut={event=>{event.stopPropagation();onHover(null);}}
        onClick={event=>{event.stopPropagation();onFlip();}}>
        <planeGeometry args={[.9,2.15]}/>
        <meshBasicMaterial transparent opacity={0} {...NO_DEPTH}/>
      </mesh>
      </group>
    </group>
  </group>;
}
