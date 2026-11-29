import {bridgeDemoFrame, bridgePadCenters, type BridgeMethod} from '../domain/build-guide/bridge-animation';
import {TWIST_PREVIEW_OFFSET_Y_MM} from '../domain/build-guide/twist-animation';
import type {BoardHole, BoardInstance} from '../domain/document';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import { useFrame, useThree } from '@react-three/fiber';
import {Html} from '@react-three/drei';
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import { useEditor } from '../app/store';
import { axisFor, type ExtrusionDirection, type Vec3 } from '../domain/geometry';
import {extrudeWire,headingOf} from '../wiring/engine/routing';


import { solderedBoardSites } from '../domain/solder';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import {assemblyBoards,type ProjectDocument,type WirePath} from '../domain/document';
import {boardHoleWorld,boardAtWorldXZ} from '../domain/geometry/board-frames';
import type { AssemblyDisplayStyle } from '../app/assembly-view-settings';
import {startPointerDrag,type PointerDragSession} from '../input/pointer-controller';
import {AxisHandleVisual} from './gizmos/AxisHandleVisual';
import {GIZMO_PIXELS} from './gizmos/gizmo-theme';
import {gizmoScreenScale} from './gizmos/screen-size';
import {useCadPick} from '../cad-interaction/pick-context';
import {wireEndpointAtHit} from '../cad-interaction/wire-endpoint-hit';
import type {CadPickTag} from '../cad-interaction/selection-resolver';
import {WireSegmentGizmo} from './WireSegmentGizmo';
import {remapMovedVertices} from '../wiring/engine/segment-selection';
import {redundantWireVertices,isRedundantWireVertex} from '../wiring/engine/redundant-vertices';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {snapSingleWireCut,type SingleWireCut} from '../wiring/engine/single-cut';
import {snapWireCut} from '../wiring/engine/cut-snap';
import {conductorSpans} from './wire-appearance';
import {projectStripBoundary} from './wire-strip-preview';
import {buildCleanWireTube,mergeWireTubeParts} from './wire-tube-clean';
import {COPPER_METALNESS,COPPER_ROUGHNESS,COPPER_WIRE_COLOR} from './copper-material';
import {wireInsertionOffset, wireInsertionParts} from '../domain/build-guide/wire-insertion';
import {buildJointKey, type deriveBuildSource} from '../domain/build-guide/source';
import {buildGuideWireLayers, type BuildProjection} from './build-guide-scene';
import {SharedWireTwists} from './SharedWireTwists';



/** Six clearly visible endpoint-axis arrows, each handle supports signed drag. */
const ARROWS: ExtrusionDirection[] = ['forward', 'backward', 'left', 'right', 'up', 'down'];

const AXIS_COLORS: Record<string, string> = {
  left: '#0078FF',
  right: '#0078FF',
  up: '#21C55D',
  down: '#FF8500',
  forward: '#00B8FF',
  backward: '#D855F7',
};

const OUTLINE_COLOR = '#15202E';
const opaqueSolderStyle = (style: AssemblyDisplayStyle): AssemblyDisplayStyle =>
  style === 'unshaded' ? style : 'shaded';
function WireSurfaceMaterial({displayStyle,color,metal=false}:{
  displayStyle:AssemblyDisplayStyle;color:string;metal?:boolean;
}) {
  if(displayStyle==='shaded') return <meshStandardMaterial color={color}
    roughness={metal?COPPER_ROUGHNESS:0.42} metalness={metal?COPPER_METALNESS:0.06}
    emissive={metal?undefined:color} emissiveIntensity={metal?0:0.12}/>;
  if(displayStyle==='unshaded') return <meshBasicMaterial color={color}/>;
  if(displayStyle==='wireframe') return <meshBasicMaterial color={color} wireframe/>;
  return <meshBasicMaterial color={color} transparent opacity={0.27}
    depthWrite={false} side={THREE.DoubleSide}/>;
}


/** Screen-independent black helical hatch: wraps the cylinder rather than
 * drawing flat screen-space lines. Only uncommitted new material uses it. */
const HATCH_VERTEX = `
varying vec2 vHatchUv;
void main() {
  vHatchUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const HATCH_FRAGMENT = `
varying vec2 vHatchUv;
uniform float uLengthMm;
void main() {
  // Black/yellow slash stripes wrap around the actual 3D cylinder.
  float stripe = floor(vHatchUv.y * max(uLengthMm / 1.15, 1.0) +
    vHatchUv.x * 8.0);
  vec3 black = vec3(0.015, 0.02, 0.026);
  vec3 yellow = vec3(1.0, 0.76, 0.04);
  gl_FragColor = vec4(mod(stripe, 2.0) < 1.0 ? yellow : black, 0.96);
}
`;


/** Red/white source mismatch stripe, independent of the normal net colour. */
const SOURCE_WARNING_FRAGMENT = `
varying vec2 vHatchUv;
uniform float uLengthMm;
void main() {
  float stripe = floor(vHatchUv.y * max(uLengthMm / 1.2, 1.0) +
    vHatchUv.x * 7.0);
  vec3 red = vec3(0.95, 0.10, 0.14);
  vec3 white = vec3(1.0, 1.0, 1.0);
  gl_FragColor = vec4(mod(stripe, 2.0) < 1.0 ? red : white, 1.0);
}
`;

interface WireSegmentProps {
  renderSurface?:boolean;
  metal?:boolean;
  solderBridge?:boolean;
  start: Vec3;
  end: Vec3;
  color?: string;
  radius?: number;
  /** Stable interaction radius, unaffected by hover or selection. */
  hitRadius?:number;
  construction?: boolean;
  mismatch?: boolean;
  displayStyle?:AssemblyDisplayStyle;
  onClick?: (event:ThreeEvent<MouseEvent>) => void;
  onDoubleClick?: (event:ThreeEvent<MouseEvent>)=>void;
  pickTarget?:CadPickTag;
  onHover?:(hovered:boolean,shiftKey?:boolean,point?:Vec3)=>void;
  onMove?:(event:ThreeEvent<PointerEvent>)=>void;
}

/** SolidWorks-style dark silhouettes from a slightly enlarged backface shell. */
export function WireSegment({
  start, end, color = '#F66B2F', radius = 0.27,hitRadius=0.52, construction = false,
  mismatch = false,solderBridge=false,metal=false,
  displayStyle='shaded', onClick,onDoubleClick,pickTarget,onHover,onMove,renderSurface=true,
}: WireSegmentProps) {
  const transform = useMemo(() => {
    const startVector = new THREE.Vector3(...start);
    const delta = new THREE.Vector3(...end).sub(startVector);
    const length = delta.length();
    const quaternion = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return {
      center: startVector.add(new THREE.Vector3(...end)).multiplyScalar(0.5),
      length,
      quaternion,
    };
  }, [start, end]);

  if (transform.length < 1e-6) return null;
  if(solderBridge)return (
    <group position={transform.center} rotation={[0,-Math.atan2(end[2]-start[2],end[0]-start[0]),0]}
      userData={pickTarget?{cadPick:pickTarget}:{}}
      onClick={onClick?event=>{event.stopPropagation();onClick(event);}:undefined}
      onDoubleClick={onDoubleClick?event=>{event.stopPropagation();onDoubleClick(event);}:undefined}
      onPointerMove={onMove?event=>{event.stopPropagation();onMove(event);}:undefined}
      onPointerOver={onHover?event=>{event.stopPropagation();onHover(true,event.nativeEvent.shiftKey,
        [event.point.x,event.point.y,event.point.z]);}:undefined}
      onPointerOut={onHover?event=>{event.stopPropagation();onHover(false,false);}:undefined}>
      <mesh raycast={()=>null}><boxGeometry args={[transform.length,.04,radius*2]}/>
        {construction&&!mismatch ? <shaderMaterial
          vertexShader={HATCH_VERTEX} fragmentShader={HATCH_FRAGMENT}
          uniforms={{uLengthMm:{value:transform.length}}} depthTest depthWrite
          side={THREE.DoubleSide}/>
          : <WireSurfaceMaterial displayStyle={displayStyle} color={color} metal={metal||solderBridge}/>}
      </mesh>
      <mesh visible={false}><boxGeometry args={[transform.length,hitRadius*2,hitRadius*2]}/>
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false}/></mesh>
    </group>
  );

  return (
    <group position={transform.center} quaternion={transform.quaternion}
      userData={pickTarget?{cadPick:pickTarget}:{}}
      onDoubleClick={onDoubleClick?event=>{event.stopPropagation();onDoubleClick(event);}:undefined}
      onPointerMove={onMove?event=>{event.stopPropagation();onMove(event);}:undefined}
      onPointerOver={onHover?event=>{event.stopPropagation();onHover(true,event.nativeEvent.shiftKey,
        [event.point.x,event.point.y,event.point.z]);}:undefined}
      onPointerOut={onHover?event=>{event.stopPropagation();onHover(false,false);}:undefined}>
      {renderSurface&&(displayStyle==='shaded'||displayStyle==='transparent-edges') &&
        <mesh raycast={()=>null}
          scale={[radius * 1.15, transform.length + 0.014, radius * 1.15]}
          onClick={onClick ? (event) => { event.stopPropagation(); onClick(event); } : undefined}>
          <cylinderGeometry args={[1, 1, 1, 16]} />
          <meshBasicMaterial color={OUTLINE_COLOR} side={THREE.BackSide}
            transparent={displayStyle==='transparent-edges'}
            opacity={displayStyle==='transparent-edges'?0.70:1}/>
        </mesh>}
      {/* Only one persistent hit mesh owns pointer events. Its diameter
          never changes when the visible wire is selected or highlighted.
          Hidden meshes still raycast, so this pick proxy costs no draw call. */}
      <mesh visible={false} scale={[hitRadius,transform.length+0.03,hitRadius]}
        onClick={onClick ? (event) => { event.stopPropagation(); onClick(event); } : undefined}>
        <cylinderGeometry args={[1,1,1,12]}/>
        <meshBasicMaterial color="#fff" transparent opacity={0}
          depthWrite={false} colorWrite={false}/>
      </mesh>
      {/* A source-warning wire uses the striped shader as its actual
          single surface, not a second cylinder layered over the original.
          Otherwise the two surfaces can look like overlapping wires. */}
      {renderSurface&&<mesh raycast={()=>null} scale={[radius, transform.length, radius]}>
        <cylinderGeometry args={[1, 1, 1, 16]} />
        {mismatch?<shaderMaterial
          vertexShader={HATCH_VERTEX} fragmentShader={SOURCE_WARNING_FRAGMENT}
          uniforms={{ uLengthMm: { value: transform.length } }}
          depthTest depthWrite side={THREE.FrontSide}
        />:<WireSurfaceMaterial displayStyle={displayStyle} color={color} metal={metal||solderBridge}/>}
      </mesh>}
      {construction && !mismatch && (
        <mesh raycast={()=>null}
          scale={[radius * 1.025, transform.length, radius * 1.025]} renderOrder={3}>
          <cylinderGeometry args={[1, 1, 1, 24]} />
          <shaderMaterial
            vertexShader={HATCH_VERTEX} fragmentShader={HATCH_FRAGMENT}
            uniforms={{ uLengthMm: { value: transform.length } }}
            transparent depthWrite={false} depthTest side={THREE.FrontSide}
          />
        </mesh>
      )}
    </group>
  );
}

/**
 * A perfboard hole is not plated. Every wire has a soldered starting anchor,
 * and every explicit pass-through is soldered. A small metal barrel fills the
 * bore, while flattened solder fillets cap BOTH copper pads. Duplicate hole
 * references are merged, so the start can also be an exit without stacking
 * artificial solder geometry.
 */
function SolderedTerminations({occupied,displayStyle,bottomOnly=false,amount=1,unconfirmedIds}:{
  occupied:ReturnType<typeof solderedBoardSites>;displayStyle:AssemblyDisplayStyle;bottomOnly?:boolean;amount?:number;unconfirmedIds?:ReadonlySet<string>;
}) {

  return (
    <group>
      {occupied.map(({board,hole}) => {
        const [x,,z]=boardHoleWorld(board,hole);
        const def=board.definition;
        const solderRadius=Math.min(def.padOuterRadiusMm*0.83,def.holeRadiusMm+0.3);
        const barrelRadius=def.holeRadiusMm*0.96;
        const tint=unconfirmedIds?.has(buildJointKey(board.id,hole,'bottom')) ? GUIDE_WARNING_YELLOW : undefined;
        return (
          <group key={`${board.id}:${hole.column}:${hole.row}`} position={[x,0,z]}>
            <mesh position={[0, -def.thicknessMm / 2, 0]} scale={[amount,1,amount]}>
              <cylinderGeometry args={[barrelRadius, barrelRadius, def.thicknessMm + 0.20, 24]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color={tint ?? "#C9CDD4"} metal/>
            </mesh>
            {!bottomOnly&&<mesh position={[0, 0.09, 0]} scale={[solderRadius*amount, 0.145*amount, solderRadius*amount]}>
              <sphereGeometry args={[1, 24, 12]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color={tint ?? "#CBCFD6"} metal/>
            </mesh>}
            <mesh position={[0, -def.thicknessMm - 0.09, 0]}
              scale={[solderRadius*amount, 0.145*amount, solderRadius*amount]}>
              <sphereGeometry args={[1, 24, 12]} />
              <WireSurfaceMaterial displayStyle={displayStyle} color="#CBCFD6" metal/>
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Persistent vertex target, with visuals excluded from raycasting.
 * Endpoints and bend vertices are distinct from selectable wire edges. */
function WireVertex({wire,index,selected,color,showMarker=true}:{
  wire:WirePath;index:number;selected:boolean;color:string;showMarker?:boolean;
}){
  const [hovered,setHovered]=useState(false);
  const position=wire.points[index];
  const editorSelect=useEditor(state=>state.selectWire);
  const editorSelectVertex=useEditor(state=>state.selectWireVertex);
  const activeWireId=useEditor(state=>state.activeWireId);
  const joinOpenWireEnds=useEditor(state=>state.joinOpenWireEnds);
  const connectActiveWire=useEditor(state=>state.connectActiveWire);
  const openTip=index===wire.points.length-1&&wire.end.kind==='open';
  const connectedAnchor=index===0 ? wire.start :
    index===wire.points.length-1&&wire.end.kind==='connected' ? wire.end.anchor : null;
  const joinTarget=Boolean((openTip||connectedAnchor)&&activeWireId&&activeWireId!==wire.id);
  const endpoint=index===0||index===wire.points.length-1;
  const radius=openTip?wire.diameterMm*.83:wire.diameterMm*.58;
  return <group position={position}
    userData={{cadPick:{kind:'wire',id:wire.id,vertexIndex:index,endpoint}}}>
    {(showMarker||hovered||selected)&&<mesh raycast={()=>null}>
      <boxGeometry args={[radius*1.5,radius*1.5,radius*1.5]}/>
      <meshBasicMaterial color={selected?'#facc15':hovered?'#ffe5a0':color}
        transparent opacity={selected||hovered?1:.48} depthTest/>
    </mesh>}
    <mesh visible={false}
      onPointerOver={event=>{event.stopPropagation();setHovered(true);}}
      onPointerOut={event=>{event.stopPropagation();setHovered(false);}}
      onClick={event=>{
        event.stopPropagation();
        if(event.nativeEvent.shiftKey)editorSelect(wire.id,undefined,false,true);
        else if(activeWireId&&activeWireId!==wire.id&&
          !event.nativeEvent.ctrlKey&&!event.nativeEvent.metaKey&&openTip)
          joinOpenWireEnds(activeWireId,wire.id);
        else if(activeWireId&&activeWireId!==wire.id&&
          !event.nativeEvent.ctrlKey&&!event.nativeEvent.metaKey&&connectedAnchor)
          connectActiveWire({...connectedAnchor.hole,boardId:connectedAnchor.boardId,
            side:connectedAnchor.face});
        else editorSelectVertex(wire.id,index,
          event.nativeEvent.ctrlKey||event.nativeEvent.metaKey);
      }}>
      <boxGeometry args={[Math.max(endpoint?1.45:1.05,wire.diameterMm*1.65),
        Math.max(endpoint?1.45:1.05,wire.diameterMm*1.65),
        Math.max(endpoint?1.45:1.05,wire.diameterMm*1.65)]}/>
      <meshBasicMaterial transparent opacity={0} colorWrite={false}
        depthWrite={false}/>
    </mesh>
    {hovered&&joinTarget&&<Html position={[0,1.9,0]} center
      style={{pointerEvents:'none'}}>
      <div style={{whiteSpace:'nowrap',padding:'3px 6px',
        borderRadius:4,background:'#152b3e',color:'#fff',
        fontSize:11,fontWeight:600}}>{openTip?'Join wires':'Connect at soldered hole'}</div>
    </Html>}
    {(hovered||selected)&&<mesh raycast={()=>null}>
      <boxGeometry args={[Math.max(1.1,radius*1.5),
        Math.max(1.1,radius*1.5),Math.max(1.1,radius*1.5)]}/>
      <meshBasicMaterial color={joinTarget?'#38bdf8':
        openTip?'#22c55e':'#facc15'}
        wireframe transparent opacity={.8} depthTest={false}/>
    </mesh>}
  </group>;
}


/** Copper appears as a real visible metal sleeve. It cannot steal pointer
 * events from the underlying canonical segment or imply an electrical tap. */
function ExposedCopperSpan({start,end,radius,displayStyle,color=COPPER_WIRE_COLOR}:{
  start:Vec3;end:Vec3;radius:number;displayStyle:AssemblyDisplayStyle;
  color?:string;
}){
  const transform=useMemo(()=>{
    const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end);
    const delta=b.clone().sub(a);
    const length=delta.length();
    return {length,center:a.add(b).multiplyScalar(.5),
      rotation:new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0,1,0),delta.normalize())};
  },[start[0],start[1],start[2],end[0],end[1],end[2]]);
  if(transform.length<1e-5)return null;
  return <mesh position={transform.center} quaternion={transform.rotation}
    raycast={()=>null} scale={[radius,transform.length,radius]}>
    <cylinderGeometry args={[1,1,1,14]}/>
    <WireSurfaceMaterial displayStyle={displayStyle} color={color} metal/>
  </mesh>;
}

/** A continuous copper conductor beneath separate, flat-terminated insulation sleeves.
 * The invisible canonical span meshes are still used for all picking and editing. */
export function ContinuousWireBody({wire,primary,selected,selectedSegments,insulation,
  selectedWhole,mismatch,displayStyle,traced,constructionPreview,tint}:{
  wire:WirePath;primary:string;selected:boolean;
  insulation?: readonly {start:number;end:number}[];
  tint?:string;
  selectedSegments:readonly number[];selectedWhole:boolean;mismatch:boolean;
  displayStyle:AssemblyDisplayStyle;traced:boolean;constructionPreview:boolean;
}){
  const parts=useMemo(()=>mergeWireTubeParts(buildCleanWireTube({
    ...wire,diameterMm:wire.diameterMm+(selected?.12:traced?.05:0),
  },{primary,mismatch,constructionPreview,
    selectedSegments:selected?selectedSegments:[],selectedWhole:selected&&selectedWhole},insulation)),
    [wire,primary,mismatch,constructionPreview,selected,selectedSegments,selectedWhole,traced,insulation]);
  useEffect(()=>()=>parts.forEach(part=>part.geometry.dispose()),[parts]);
  if(!parts.length)return null;
  return <group>
    {parts.map(({geometry,metal},i)=><mesh key={i} geometry={geometry} raycast={()=>null}>
      {displayStyle==='shaded'
        ?<meshStandardMaterial vertexColors={!tint} color={tint}
          roughness={metal?COPPER_ROUGHNESS:0.46}
          metalness={metal?COPPER_METALNESS:0.04}
          side={THREE.DoubleSide}/>
        :displayStyle==='wireframe'
        ?<meshBasicMaterial vertexColors={!tint} color={tint} wireframe side={THREE.DoubleSide}/>
        :displayStyle==='transparent-edges'
        ?<meshBasicMaterial vertexColors={!tint} color={tint} transparent opacity={.28}
          depthWrite={false} side={THREE.DoubleSide}/>
        :<meshBasicMaterial vertexColors={!tint} color={tint} side={THREE.DoubleSide}/>}
    </mesh>)}
  </group>;
}

const GUIDE_WARNING_YELLOW='#f6cb46';
const NO_SELECTED_SEGMENTS: readonly number[] = [];
const NO_UNCONFIRMED_WIRES: ReadonlySet<string> = new Set();

/** Static guide wires share two draw calls, one per surface finish. */
function StaticBuildGuideWires({wires,colors,unconfirmedIds,displayStyle}:{
  wires:readonly WirePath[]; colors:ReadonlyMap<string,string>;
  unconfirmedIds:ReadonlySet<string>; displayStyle:AssemblyDisplayStyle;
}) {
  const batches=useMemo(()=>{
    const surfaces:THREE.BufferGeometry[][]=[[],[]];
    const yellow=new THREE.Color(GUIDE_WARNING_YELLOW);
    for (const wire of wires) {
      const parts=buildCleanWireTube(wire,{primary:colors.get(wire.id) ?? '#FE7439'});
      for (const {geometry,metal} of parts) {
        const tint=unconfirmedIds.has(wire.id);
        if (tint) {
          const colors=geometry.getAttribute('color');
          for (let index=0;index<colors.count;index++) colors.setXYZ(index,yellow.r,yellow.g,yellow.b);
        }
        surfaces[Number(metal)].push(geometry);
      }
    }
    return surfaces.map((parts,index)=>{
      const geometry=parts.length ? mergeGeometries(parts) : null;
      parts.forEach(part=>part.dispose());
      return {geometry,metal:index===1};
    });
  },[wires,colors,unconfirmedIds]);
  useEffect(()=>()=>batches.forEach(({geometry})=>geometry?.dispose()),[batches]);
  return <>{batches.map(({geometry,metal},index)=>geometry && <mesh key={index} geometry={geometry} raycast={()=>null}>
    {displayStyle==='shaded' ? <meshStandardMaterial vertexColors
      roughness={metal?COPPER_ROUGHNESS:0.46} metalness={metal?COPPER_METALNESS:0.04} side={THREE.DoubleSide}/>
      : <meshBasicMaterial vertexColors wireframe={displayStyle==='wireframe'} side={THREE.DoubleSide}/>}
  </mesh>)}</>;
}

/** The twist precedes installation. Preview the full prepared bundle at
 * the same offset as the animated copper twist, without marking it installed. */
export const BuildGuideTwistBundle = memo(function BuildGuideTwistBundle({project,wires,displayStyle}:{
  project:ProjectDocument;wires:readonly WirePath[];displayStyle:AssemblyDisplayStyle;
}){
  const colors=useMemo(()=>{
    const nets=electricalForProject(project).wireNets;
    return new Map(wires.map(wire=>[wire.id,
      nets[wire.id]?projectNetColor(project,nets[wire.id]):'#FE7439']));
  },[project,wires]);
  return <group position={[0,TWIST_PREVIEW_OFFSET_Y_MM,0]}>
    {displayStyle==='transparent-edges' ? wires.map(wire=>
      <ContinuousWireBody key={wire.id} wire={wire}
        primary={colors.get(wire.id)??'#FE7439'} displayStyle={displayStyle}
        selected={false} selectedSegments={NO_SELECTED_SEGMENTS}
        selectedWhole={false} mismatch={false} traced={false} constructionPreview={false}/>
    ) : <StaticBuildGuideWires wires={wires} colors={colors}
      unconfirmedIds={NO_UNCONFIRMED_WIRES} displayStyle={displayStyle}/>}
  </group>;
});

export const BuildGuideWires = memo(function BuildGuideWires({project, build, displayStyle, showWires, showSolder}:{
  project:ProjectDocument; build:BuildProjection; displayStyle:AssemblyDisplayStyle;
  showWires:boolean; showSolder:boolean;
}) {
  const nets=electricalForProject(project).wireNets;
  const {installed,solderBridges}=useMemo(()=>buildGuideWireLayers(project,build),[project,build]);
  const colors=useMemo(()=>new Map(installed.map(wire=>[wire.id,
    nets[wire.id] ? projectNetColor(project,nets[wire.id]) : '#FE7439'])),[installed,nets,project]);
  return <group>
    {showSolder && solderBridges.map(wire=>{
      const tint=build.unconfirmed.bridgeIds.has(wire.id) ? GUIDE_WARNING_YELLOW : undefined;
      if (wire.points.length===2) {
        const [a,b]=wire.points;
        return <ExposedCopperSpan key={wire.id} start={[a[0],a[1]-0.10,a[2]]}
          end={[b[0],b[1]-0.10,b[2]]} radius={wire.diameterMm/2}
          color={tint ?? "#CBCFD6"} displayStyle={opaqueSolderStyle(displayStyle)}/>;
      }
      return conductorSpans(wire).map(span=>{
        const bridge=span.segmentIndex===wire.points.length-2;
        const net=nets[wire.id];
        const color=tint ?? (bridge?'#CBCFD6':span.exposed?COPPER_WIRE_COLOR:
          net?projectNetColor(project,net):'#FE7439');
        return <WireSegment key={`${wire.id}:${span.segmentIndex}:${span.spanIndex}`}
          start={span.start} end={span.end} color={color} radius={wire.diameterMm/2}
          displayStyle={bridge ? opaqueSolderStyle(displayStyle) : displayStyle} solderBridge={bridge} metal={span.exposed}/>;
      });
    })}
    {showWires && displayStyle!=='transparent-edges' && <StaticBuildGuideWires wires={installed}
      colors={colors} unconfirmedIds={build.unconfirmed.wireIds} displayStyle={displayStyle}/>}
    {showWires && displayStyle==='transparent-edges' && installed.map(wire=>{
      return <ContinuousWireBody key={wire.id} wire={wire}
        primary={colors.get(wire.id) ?? '#FE7439'} displayStyle={displayStyle}
        tint={build.unconfirmed.wireIds.has(wire.id) ? GUIDE_WARNING_YELLOW : undefined}
        selected={false} selectedSegments={NO_SELECTED_SEGMENTS} selectedWhole={false}
        mismatch={false} traced={false} constructionPreview={false}/>;
    })}
    {showWires && <SharedWireTwists wires={installed} displayStyle={displayStyle}
      showSite={anchor=>build.completedTwistJointIds.has(buildJointKey(anchor.boardId,anchor.hole,anchor.face))}/>}
  </group>;
});

export interface WireInsertionPreview {
  source: ReturnType<typeof deriveBuildSource>['wires'];
  wireIds: readonly string[];
  time: number;
  clock?: {readonly current:number};
}

export function BuildGuideWireInsertion({preview,build,displayStyle,showBoard}:{
  preview: WireInsertionPreview; build: BuildProjection; displayStyle: AssemblyDisplayStyle;
  showBoard: boolean;
}) {
  const moving=useRef<THREE.Group>(null);
  useFrame(()=>{
    moving.current?.position.set(...wireInsertionOffset(preview.clock?.current ?? preview.time));
  });
  const parts=wireInsertionParts(preview.source,preview.wireIds,build.installedWireIds);
  const sites=new Map(parts.flatMap(part=>[part.start,part.end].flatMap(site=>
    site?.pointMm ? [[site.faceKey,site.pointMm] as const] : [])));
  return <group>
    {showBoard && [...sites].map(([key,[x,y,z]])=><mesh key={key}
      position={[x,y-0.03,z]} rotation={[Math.PI/2,0,0]} raycast={()=>null}>
      <ringGeometry args={[0.66,0.85,24]}/>
      <meshBasicMaterial color="#ffd265" side={THREE.DoubleSide}/>
    </mesh>)}
    <group ref={moving} position={[...wireInsertionOffset(preview.time)]}>
      {parts.map(({wire,color})=><ContinuousWireBody key={wire.id} wire={wire} primary={color}
        displayStyle={displayStyle} selected={false} selectedSegments={NO_SELECTED_SEGMENTS}
        selectedWhole={false} mismatch={false} traced={false} constructionPreview={false}/>)}
    </group>
  </group>;
}

export interface BridgePreview {
  id:string;
  board:BoardInstance;
  holes:readonly [BoardHole,BoardHole];
  diameterMm:number;
  method:BridgeMethod;
  time:number;
}

export function BuildGuideBridge({preview,displayStyle,showSolder,showWires,
  completed,completedSolderJointIds}:{
  preview:BridgePreview; displayStyle:AssemblyDisplayStyle; showSolder:boolean; showWires:boolean;
  completed:boolean; completedSolderJointIds:ReadonlySet<string>;
}) {
  const {board,holes,diameterMm,method,time}=preview;
  const centers=bridgePadCenters(board,holes);
  const frame=bridgeDemoFrame(time,method);
  const radius=diameterMm/2;
  const wireY=centers[0][1]-radius-0.02-(1-frame.wire)*4;
  const solderY=centers[0][1]-0.10;
  const solderStyle=opaqueSolderStyle(displayStyle);
  return <group>
    {centers.map(([x,y,z],index)=><mesh key={index} position={[x,y-0.15,z]}
      rotation={[Math.PI/2,0,0]} renderOrder={25} raycast={()=>null}>
      <ringGeometry args={[board.definition.padOuterRadiusMm+0.12,board.definition.padOuterRadiusMm+0.35,32]}/>
      <meshBasicMaterial color="#ffd265" transparent opacity={frame.highlight} side={THREE.DoubleSide}
        depthTest={false} depthWrite={false}/>
    </mesh>)}
    {!completed && showSolder && holes.map((hole,index)=>{
      const amount=index===0 ? frame.firstPad : frame.secondPad;
      if (!amount || completedSolderJointIds.has(buildJointKey(board.id,hole,'bottom'))) return null;
      return <BuildGuideSolder key={index} sites={[{board,hole}]} displayStyle={solderStyle} amount={amount}/>;
    })}
    {!completed && showWires && method==='thin-wire' && frame.wire>0 &&
      <ExposedCopperSpan start={[centers[0][0],wireY,centers[0][2]]}
        end={[centers[1][0],wireY,centers[1][2]]} radius={radius} displayStyle={displayStyle}/>}
    {!completed && showSolder && frame.join>0 && (method==='thin-wire'
      ? centers.map(([x,y,z],index)=>{
        const amount=Math.max(0,Math.min(1,frame.join*2-index));
        return amount>0 && <mesh key={index} position={[x,y-radius-0.04,z]}
          scale={[radius*1.65*amount,radius*0.8*amount,radius*1.65*amount]} raycast={()=>null}>
          <sphereGeometry args={[1,16,12]}/>
          <WireSurfaceMaterial displayStyle={displayStyle} color="#CBCFD6" metal/>
        </mesh>;
      })
      : <ExposedCopperSpan start={[centers[0][0],solderY,centers[0][2]]}
        end={[centers[0][0]+(centers[1][0]-centers[0][0])*frame.join,solderY,
          centers[0][2]+(centers[1][2]-centers[0][2])*frame.join]}
        radius={radius} color="#CBCFD6" displayStyle={solderStyle}/>)}
    {showSolder && ((frame.firstPad>0 && frame.firstPad<1) ||
      (frame.secondPad>0 && frame.secondPad<1) || (frame.join>0 && frame.join<1)) && (() => {
      const solderingSecond = frame.secondPad>0 && frame.secondPad<1;
      const travel = frame.join>0 ? method==='thin-wire' ? Number(frame.join>=0.5) : frame.join
        : Number(solderingSecond);
      const x=centers[0][0]+(centers[1][0]-centers[0][0])*travel;
      const z=centers[0][2]+(centers[1][2]-centers[0][2])*travel;
      return <ExposedCopperSpan start={[x,solderY-radius,z]} end={[x+2,solderY-5,z+2]}
        radius={0.17} color="#79848c" displayStyle={displayStyle}/>;
    })()}
  </group>;
}

const StaticBuildGuideSolder = memo(function StaticBuildGuideSolder({sites,displayStyle,unconfirmedIds,bothFaces=false}:{
  sites:ReturnType<typeof solderedBoardSites>; displayStyle:AssemblyDisplayStyle;
  unconfirmedIds?:ReadonlySet<string>; bothFaces?:boolean;
}) {
  const barrels=useRef<THREE.InstancedMesh>(null);
  const fillets=useRef<THREE.InstancedMesh>(null);
  const topFillets=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    if (!barrels.current || !fillets.current || (bothFaces&&!topFillets.current)) return;
    const transform=new THREE.Matrix4();
    const barrelColor=new THREE.Color('#C9CDD4'), filletColor=new THREE.Color('#CBCFD6');
    const warning=new THREE.Color(GUIDE_WARNING_YELLOW);
    sites.forEach(({board,hole},index)=>{
      const [x,,z]=boardHoleWorld(board,hole);
      const def=board.definition;
      const solderRadius=Math.min(def.padOuterRadiusMm*0.83,def.holeRadiusMm+0.3);
      const barrelRadius=def.holeRadiusMm*0.96;
      const unconfirmed=unconfirmedIds?.has(buildJointKey(board.id,hole,'bottom'));
      transform.makeScale(barrelRadius,def.thicknessMm+0.20,barrelRadius);
      transform.setPosition(x,-def.thicknessMm/2,z);
      barrels.current!.setMatrixAt(index,transform);
      barrels.current!.setColorAt(index,unconfirmed ? warning : barrelColor);
      transform.makeScale(solderRadius,0.145,solderRadius);
      transform.setPosition(x,-def.thicknessMm-0.09,z);
      fillets.current!.setMatrixAt(index,transform);
      fillets.current!.setColorAt(index,unconfirmed ? warning : filletColor);
      if(topFillets.current){
        transform.setPosition(x,0.09,z);
        topFillets.current.setMatrixAt(index,transform);
        topFillets.current.setColorAt(index,unconfirmed ? warning : filletColor);
      }
    });
    for (const mesh of [barrels.current,fillets.current,topFillets.current]) {
      if(!mesh)continue;
      mesh.instanceMatrix.needsUpdate=true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
    }
  },[sites,unconfirmedIds,bothFaces]);
  return <>
    <instancedMesh ref={barrels} args={[undefined,undefined,sites.length]} raycast={()=>null}>
      <cylinderGeometry args={[1,1,1,24]}/>
      <WireSurfaceMaterial displayStyle={displayStyle} color="#ffffff" metal/>
    </instancedMesh>
    <instancedMesh ref={fillets} args={[undefined,undefined,sites.length]} raycast={()=>null}>
      <sphereGeometry args={[1,24,12]}/>
      <WireSurfaceMaterial displayStyle={displayStyle} color="#ffffff" metal/>
    </instancedMesh>
    {bothFaces&&<instancedMesh ref={topFillets} args={[undefined,undefined,sites.length]} raycast={()=>null}>
      <sphereGeometry args={[1,24,12]}/>
      <WireSurfaceMaterial displayStyle={displayStyle} color="#ffffff" metal/>
    </instancedMesh>}
  </>;
});

export function BuildGuideSolder({sites,displayStyle,amount,unconfirmedIds}:{
  sites:ReturnType<typeof solderedBoardSites>; displayStyle:AssemblyDisplayStyle; amount?:number; unconfirmedIds?:ReadonlySet<string>;
}) {
  if (!sites.length) return null;
  if (amount===undefined && displayStyle!=='transparent-edges') {
    return <StaticBuildGuideSolder sites={sites} displayStyle={displayStyle} unconfirmedIds={unconfirmedIds}/>;
  }
  return <SolderedTerminations occupied={sites} displayStyle={displayStyle} amount={amount} unconfirmedIds={unconfirmedIds} bottomOnly/>;
}

function WireMesh({ wire, originalWire, selected, editing, project, displayStyle, netId, traced,previewVertexIndices,mismatch }: {
  wire: WirePath;
  originalWire?: WirePath;
  previewVertexIndices?: readonly number[];
  selected: boolean;
  editing: boolean;
  project: ProjectDocument;
  displayStyle:AssemblyDisplayStyle;
  netId:string|null;
  traced:boolean;
  mismatch:boolean;
}) {
  const selectWire = useEditor((s) => s.selectWire);
  const selectWireVertex = useEditor((s) => s.selectWireVertex);
  const pick=useCadPick();
  const selectedSegment=useEditor(s=>s.selectedWireSegmentIndex);
  const selectedSegments=useEditor(s=>s.selectedWireSegmentIndices);
  const selectedWhole=useEditor(s=>s.selectedWholeWire);
  const bulkHighlighted=useEditor(s=>!s.selectedWireId&&s.selectedWireIds.includes(wire.id));
  const wholeHighlighted=selectedWhole||bulkHighlighted;
  const selectedVertices=useEditor(s=>s.selectedWireVertexIndices);
  const tool=useEditor(s=>s.tool);
  const cutMode=useEditor(s=>s.wireCutMode);
  const pencilMode=useEditor(s=>s.wireVertexMode);
  const stripMode=useEditor(s=>s.wireStripMode);
  const bridgeMode=useEditor(s=>s.wireBridgeMode);
  const deleteMode=useEditor(s=>s.wireDeleteMode);
  const stripWireAt=useEditor(s=>s.stripWireAt);
  const stageHoveredWireVertex=useEditor(s=>s.stageHoveredWireVertex);
  const addWireCutAt=useEditor(s=>s.addWireCutAt);
  const setHoveredWireInsertion=useEditor(s=>s.setHoveredWireInsertion);
  const [hoveredSegment,setHoveredSegment]=useState<number|null>(null);
  const [shiftHover,setShiftHover]=useState(false);
  useEffect(()=>{
    if(hoveredSegment===null)return;
    const track=(event:KeyboardEvent)=>{
      if(event.key==='Shift')setShiftHover(event.type==='keydown');
    };
    window.addEventListener('keydown',track);
    window.addEventListener('keyup',track);
    return()=>{
      window.removeEventListener('keydown',track);
      window.removeEventListener('keyup',track);
    };
  },[hoveredSegment]);
  const [hoveredCut,setHoveredCut]=useState<SingleWireCut|null>(null);
  const [hoveredStripBoundary,setHoveredStripBoundary]=useState<{
    segmentIndex:number;point:Vec3;
  }|null>(null);
  const existingDoubleCut=useEditor(st=>Boolean(st.wireCutFirst));
  // Pliers and Shift+Strip share the same perpendicular plane indicator.
  // Strip boundaries are continuous positions, not board-hole-snapped cuts.
  const boundaryPlane=useMemo(()=>{
    const hovered=cutMode?hoveredCut:
      stripMode&&shiftHover&&!wire.solderBridgeStart?hoveredStripBoundary:null;
    if(!hovered||hoveredSegment!==hovered.segmentIndex)return null;
    const from=wire.points[hovered.segmentIndex];
    const to=wire.points[hovered.segmentIndex+1];
    if(!from||!to)return null;
    const tangent=new THREE.Vector3(...to).sub(new THREE.Vector3(...from));
    if(tangent.lengthSq()<1e-8)return null;
    return {point:hovered.point,rotation:new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(0,0,1),tangent.normalize())};
  },[cutMode,stripMode,shiftHover,hoveredCut,hoveredStripBoundary,
    hoveredSegment,wire.points,wire.solderBridgeStart]);
  const diameter = wire.diameterMm;
  const spans=useMemo(()=>conductorSpans(wire),[wire]);
  const color = netId?projectNetColor(project,netId):'#FE7439';
  return (
    <group>
      {!wire.solderBridgeStart&&<ContinuousWireBody wire={wire}
        primary={color}
        selected={selected} selectedSegments={selectedSegments}
        selectedWhole={wholeHighlighted} mismatch={mismatch}
        constructionPreview={tool==='wire'&&hoveredSegment!==null&&shiftHover&&
          !cutMode&&!pencilMode&&!stripMode&&!bridgeMode&&!deleteMode}
        displayStyle={displayStyle} traced={traced}/>}
      {spans.map(span=>({
        ...span,from:span.start,to:span.end,
        construction:Boolean(originalWire&&JSON.stringify(originalWire.points)!==JSON.stringify(wire.points)),
      })).map(piece=>{const index=piece.segmentIndex;return (
        <WireSegment key={index+':'+piece.spanIndex} start={piece.from} end={piece.to}
          metal={piece.exposed}
          renderSurface={Boolean(wire.solderBridgeStart)}
          solderBridge={Boolean(wire.solderBridgeStart&&index===wire.points.length-2)}
          hitRadius={Math.max(0.52,diameter/2+0.24)}
          radius={diameter / 2 * (piece.exposed&&!wire.solderBridgeStart?0.64:1) + (selected&&(wholeHighlighted||
            selectedSegments.includes(index)||selectedSegment===index)
            ?0.09:traced?0.025:0)}
          color={selected&&(wholeHighlighted||selectedSegments.includes(index)||
            selectedSegment===index)?'#3cbcff':wire.solderBridgeStart&&index===wire.points.length-2?
              '#CBCFD6':piece.exposed?COPPER_WIRE_COLOR:color}
          construction={piece.construction ||(hoveredSegment===index&&!shiftHover)}
          mismatch={mismatch}
          displayStyle={displayStyle}
          pickTarget={{kind:'wire',id:wire.id,segmentIndex:index}}
          onHover={(value,shiftKey,hit)=>{
            setHoveredSegment(value?index:current=>current===index?null:current);
            setShiftHover(value?Boolean(shiftKey):false);
            if(value&&stripMode&&hit){
              const point=projectStripBoundary(wire.points[index],
                wire.points[index+1],hit);
              setHoveredStripBoundary(point?{segmentIndex:index,point}:null);
            }
            if(!value&&cutMode)setHoveredCut(current=>
              current?.segmentIndex===index?null:current);
            if(!value&&stripMode)setHoveredStripBoundary(current=>
              current?.segmentIndex===index?null:current);
            if(!value&&pencilMode)
              setHoveredWireInsertion(null);
          }}
          onMove={cutMode?event=>{
            const hit:[number,number,number]=[
              event.point.x,event.point.y,event.point.z,
            ];
            const next=existingDoubleCut||event.nativeEvent.shiftKey
              ?snapWireCut(project,wire,index,hit)
              :snapSingleWireCut(project,wire,index,hit);
            setHoveredCut(current=>
              current?.segmentIndex===next?.segmentIndex&&
              current&&next&&Math.hypot(...current.point.map((v,i)=>v-next.point[i]))<.03
                ?current:next);
          }:stripMode?event=>{
            setShiftHover(event.nativeEvent.shiftKey);
            const point=projectStripBoundary(wire.points[index],
              wire.points[index+1],
              [event.point.x,event.point.y,event.point.z]);
            setHoveredStripBoundary(current=>
              point&&(!current||current.segmentIndex!==index||
                Math.hypot(...current.point.map((value,i)=>value-point[i]))>=.03)
                ?{segmentIndex:index,point}:point?current:null);
          }:pencilMode?event=>{
            setHoveredWireInsertion(wire.id,index,
              [event.point.x,event.point.y,event.point.z]);
          }:event=>{setShiftHover(event.nativeEvent.shiftKey);}}
          onClick={event=>{
            // The visible span can intercept a click before its terminal
            // hit cube. Treat hits on the terminal lead as endpoint picks.
            if(tool==='select'&&!event.nativeEvent.shiftKey&&
              !event.nativeEvent.ctrlKey&&!event.nativeEvent.metaKey){
              const endpoint=wireEndpointAtHit(wire.points,
                [event.point.x,event.point.y,event.point.z]);
              if(endpoint!==null){
                selectWireVertex(wire.id,endpoint);
                return;
              }
            }
            if(deleteMode){useEditor.getState().deleteWire(wire.id);return;}
            if(stripMode){
              stripWireAt(wire.id,index,
                [event.point.x,event.point.y,event.point.z],
                event.nativeEvent.shiftKey);
            }else if(cutMode){
              addWireCutAt(wire.id,index,
                [event.point.x,event.point.y,event.point.z],
                event.nativeEvent.clientX,event.nativeEvent.clientY,
                event.nativeEvent.shiftKey);
            }else if(pencilMode){
              setHoveredWireInsertion(wire.id,index,
                [event.point.x,event.point.y,event.point.z]);
              stageHoveredWireVertex();
            }else if(tool==='wire'&&event.nativeEvent.shiftKey){
              selectWire(wire.id,undefined,false,true);
            }else if(tool==='wire'&&(event.nativeEvent.ctrlKey||
              event.nativeEvent.metaKey)){
              selectWire(wire.id,index,true);
            }else if(editing)selectWire(wire.id,index);
            else if(pick)pick({kind:'wire',id:wire.id,segmentIndex:index},
              event.nativeEvent,event.nativeEvent.ctrlKey||event.nativeEvent.metaKey);
            else selectWire(wire.id,index);
          }} />
      );})}
      {(tool==='wire'||tool==='select')&&!deleteMode&&!cutMode&&!pencilMode&&!stripMode&&!bridgeMode&&
        wire.points.map((_,index)=>
        (tool==='wire'? !isRedundantWireVertex(wire,index):
          index===0||index===wire.points.length-1)&&
        <WireVertex key={index} wire={wire} index={index}
          selected={selected&&(previewVertexIndices??selectedVertices).includes(index)}
          color={color} showMarker={tool==='wire'}/>)}
      {boundaryPlane&&<mesh position={boundaryPlane.point}
        quaternion={boundaryPlane.rotation} renderOrder={15} raycast={()=>null}>
        <planeGeometry args={[diameter*4.2,diameter*4.2]}/>
        <meshBasicMaterial color="#ed1b2f" transparent opacity={0.5}
          depthTest={false} depthWrite={false} side={THREE.DoubleSide}/>
      </mesh>}
      {tool!=='wire'&&!editing && (
        <mesh position={wire.points[wire.points.length - 1]}
          userData={{cadPick:{kind:'wire',id:wire.id}}}
          onClick={event=>{
            event.stopPropagation();
            if(pick)pick({kind:'wire',id:wire.id},event.nativeEvent);
            else selectWire(wire.id);
          }}>
          <sphereGeometry args={[diameter * 0.32, 16, 12]} />
          <WireSurfaceMaterial displayStyle={displayStyle} color={COPPER_WIRE_COLOR} metal/>
        </mesh>
      )}
    </group>
  );
}

type HandleDirection = ExtrusionDirection;

function GizmoHandle({ wire, direction, project, onPreview, onDragState, onHoverState, muted, passiveDim }: {
  wire: WirePath;
  direction: HandleDirection;
  project: ProjectDocument;
  onPreview: (wire: WirePath | null) => void;
  onDragState: (dragging: boolean) => void;
  onHoverState:(hovered:boolean)=>void;
  muted: boolean;
  passiveDim:boolean;
}) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as {enabled?:boolean} | null;
  const domElement = useThree((state) => state.gl.domElement);
  const size = useThree((state) => state.size);
  const original = wire.points[wire.points.length - 1];
  const handleGroup=useRef<THREE.Group>(null);
  const axis: Vec3 = axisFor(direction,headingOf(wire));
  const vertical = Math.abs(axis[1]) > 0.5;
  const boards=assemblyBoards(project);
  const owner=boardAtWorldXZ(project,original[0],original[2])??
    boards.find(board=>board.id===wire.start.boardId)??boards[0];
  const stepMm=vertical?wire.diameterMm+.12:owner.definition.pitchMm;
  // All four handles share the exact 3D wire endpoint. Up and down travel
  // along its real vertical axis, not off to the side of the conductor.
  const visualOffset: Vec3 = [0, 0, 0];
  const arrowLength = vertical ? 2.0 : 2.6;
  useFrame(()=>{
    // Screen-space prominence stays consistent across camera zoom; the wire
    // route itself and its movement distances remain in physical millimetres.
    const center=new THREE.Vector3(...original);
    const distance=camera.position.distanceTo(center);
    const height=Math.max(1,size.height);
    const mmPerPixel=camera instanceof THREE.PerspectiveCamera
      ?2*distance*Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5)/
        Math.max(.01,camera.zoom)/height
      :camera instanceof THREE.OrthographicCamera
        ?(camera.top-camera.bottom)/Math.max(.01,camera.zoom)/height
        :distance*.001;
    const scale=gizmoScreenScale(mmPerPixel,arrowLength,GIZMO_PIXELS.wire);
    handleGroup.current?.scale.setScalar(scale);
  });
  const arrowQuaternion = useMemo(
    () => new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis),
    ), [axis[0], axis[1], axis[2]],
  );

  const dragging = useRef(false);
  const dragSession = useRef<PointerDragSession|null>(null);
  useEffect(()=>()=>{dragSession.current?.cancel();dragSession.current=null;},[]);
  const originalMouse = useRef({ x: 0, y: 0 });
  const screenStep = useRef({ x: 1, y: 0 });
  const candidateRef = useRef<WirePath | null>(null);
  const [hovered, setHovered] = useState(false);
  const [verticalLevel,setVerticalLevel]=useState(0);
  const commitWireDrag = useEditor((state) => state.commitWireDrag);

  const color = AXIS_COLORS[direction];
  const active = hovered || dragging.current;
  // The held axis remains prominent; all others fade immediately on pointer-down.
  const opacity = muted ? 0.1 : passiveDim ? 0.5 : active ? 1 : 0.84;
  const shaftRadius = active ? 0.21 : 0.14;
  const coneRadius = active ? 0.47 : 0.38;
  const highlightColor = active ? '#102948' : '#1D3857';

  function projectPoint(point: Vec3) {
    camera.updateMatrixWorld();
    const projected = new THREE.Vector3(...point).project(camera);
    return {
      x: (projected.x + 1) * size.width / 2,
      y: (1 - projected.y) * size.height / 2,
    };
  }

  function calculateScreenStep() {
    const from = projectPoint(original);
    const to = projectPoint([
      original[0] + axis[0] * stepMm,
      original[1] + axis[1] * stepMm,
      original[2] + axis[2] * stepMm,
    ]);
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < 9 || !Number.isFinite(length)) {
      if (length >= 1) {
        dx = dx / length * 10;
        dy = dy / length * 10;
      } else if (vertical) {
        dx = 0;
        dy = axis[1] > 0 ? -10 : 10;
      } else {
        dx = axis[0] < 0 || axis[2] < 0 ? -12 : 12;
        dy = 0;
      }
    }
    screenStep.current = { x: dx, y: dy };
  }

  function begin(event: ThreeEvent<PointerEvent>) {
    if(event.button!==0||dragging.current)return;
    event.stopPropagation();
    dragging.current=true;
    onDragState(true);
    onHoverState(true);
    originalMouse.current={x:event.clientX,y:event.clientY};
    calculateScreenStep();
    candidateRef.current=null;
    onPreview(null);
    setHovered(true);
    dragSession.current=startPointerDrag({
      host:window,pointerId:event.pointerId,captureTarget:domElement,
      controls,cursorTarget:document.body,cursor:'grabbing',
      onMove:native=>{
        const sx=screenStep.current.x,sy=screenStep.current.y;
        const dx=native.clientX-originalMouse.current.x;
        const dy=native.clientY-originalMouse.current.y;
        const steps=Math.max(-150,Math.min(150,
          Math.round((dx*sx+dy*sy)/(sx*sx+sy*sy))));
        const proposal=steps===0?null:extrudeWire(project,wire,axis,steps,
          project.wires.filter(other=>other.id!==wire.id),componentObstacles(project));
        const candidate=proposal?.wire??null;
        setVerticalLevel(vertical?
          steps*axis[1]*(wire.start.face==='bottom'?-1:1):0);
        candidateRef.current=candidate;
        onPreview(candidate);
      },
      onFinish:commit=>{
        dragSession.current=null;
        dragging.current=false;
        onDragState(false);
        onHoverState(false);
        if(commit&&candidateRef.current)commitWireDrag(candidateRef.current);
        candidateRef.current=null;
        onPreview(null);
        setHovered(false);
        setVerticalLevel(0);
      },
    });
  }

  const events = {
    onPointerDown: begin,
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (!dragging.current) {
        setHovered(true);
        onHoverState(true);
        document.body.style.cursor = 'grab';
      }
    },
    onPointerOut: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      if (!dragging.current) {
        setHovered(false);
        onHoverState(false);
        document.body.style.cursor = '';
      }
    },
    onClick: (event: ThreeEvent<MouseEvent>) => event.stopPropagation(),
  };

  const offset = new THREE.Vector3(...visualOffset);
  const vector = new THREE.Vector3(...axis);
  const tip = vector.clone().multiplyScalar(arrowLength + 0.16).add(offset);

  return (
    <group ref={handleGroup} position={original} {...(muted ? {} : events)}>
      <group position={offset} quaternion={arrowQuaternion}>
        <AxisHandleVisual color={color} opacity={opacity}
          shaftLength={arrowLength} shaftCenterY={arrowLength*0.5+0.16}
          headCenterY={arrowLength+0.16}
          shaftRadius={shaftRadius} headRadius={coneRadius}
          headHeight={active?0.84:0.72}
          hitRadius={0.38} hitLength={arrowLength}
          hitHeadRadius={0.54} renderOrder={8}/>
      </group>
      {vertical&&verticalLevel!==0&&
        <Html position={[0,3.6,0]} center style={{pointerEvents:'none'}}>
          <div style={{color:'#fff',background:'#24354a',borderRadius:4,
            padding:'3px 7px',whiteSpace:'nowrap',fontWeight:700,fontSize:12}}>
            {verticalLevel>0?'+':''}{verticalLevel}
          </div>
        </Html>}
      {active && <mesh position={tip} quaternion={arrowQuaternion}>
        <coneGeometry args={[coneRadius * 1.04, 0.8, 12]} />
        <meshBasicMaterial color={highlightColor} transparent opacity={0.06}
          depthTest={false} depthWrite={false} />
      </mesh>}
    </group>
  );
}

/** Inert straight vertices remain gray. The focused vertex in an edit-accept
 * review alternates glowing blue/red like a warning beacon. Animate materials
 * directly in the render loop rather than rerendering the scene or hit proxies. */
function RedundantVertexCube({position,focused=false,review=false}:{
  position:Vec3;focused?:boolean;review?:boolean;
}){
  const coreRef=useRef<THREE.MeshBasicMaterial>(null);
  const outlineRef=useRef<THREE.MeshBasicMaterial>(null);
  const haloRef=useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({clock})=>{
    if(!review||!focused)return;
    // About three color changes per second, with a strong glow at each beat.
    const t=clock.getElapsedTime();
    const blue=Math.floor(t*3.2)%2===0;
    const color=blue?'#168cff':'#ff284c';
    const intensity=0.78+0.22*Math.sin(t*Math.PI*6.4)**2;
    if(coreRef.current){
      coreRef.current.color.set(color);
      coreRef.current.opacity=1;
    }
    if(outlineRef.current){
      outlineRef.current.color.set(color);
      outlineRef.current.opacity=intensity;
    }
    if(haloRef.current){
      haloRef.current.color.set(color);
      haloRef.current.opacity=0.24+0.23*intensity;
    }
  });
  const color=review&&focused?'#168cff':'#939aa5';
  return <group position={position}>
    {/* Gray reference cube consumes clicks outside review, never selects a
        vertex or accidentally selects the wire underneath. */}
    {!review&&<mesh visible={false} userData={{cadOccluder:true,editorPickPriority:120}}
      onPointerDown={event=>event.stopPropagation()}
      onClick={event=>event.stopPropagation()}
      onPointerOver={event=>event.stopPropagation()}>
      <boxGeometry args={[1.20,1.20,1.20]}/>
      <meshBasicMaterial transparent opacity={0} colorWrite={false}
        depthWrite={false}/>
    </mesh>}
    {review&&focused&&<mesh raycast={()=>null} renderOrder={21}>
      <boxGeometry args={[2.6,2.6,2.6]}/>
      <meshBasicMaterial ref={haloRef} color={color} transparent opacity={0.42}
        depthTest={false} depthWrite={false}
        blending={THREE.AdditiveBlending}/>
    </mesh>}
    <mesh raycast={()=>null} renderOrder={22}>
      <boxGeometry args={[review ? 1.10 : 0.70,review ? 1.10 : 0.70,review ? 1.10 : 0.70]}/>
      <meshBasicMaterial ref={coreRef} color={color} transparent
        opacity={review&&focused ? 1 : 0.85}
        depthTest={false} depthWrite={false}/>
    </mesh>
    <mesh raycast={()=>null} renderOrder={23}>
      <boxGeometry args={[review ? 1.35 : 0.90,review ? 1.35 : 0.90,review ? 1.35 : 0.90]}/>
      <meshBasicMaterial ref={outlineRef} color={color} wireframe transparent
        opacity={review&&focused ? 1 : 0.70}
        depthTest={false} depthWrite={false}/>
    </mesh>
  </group>;
}

export function Wires({displayStyle='shaded',showSolder=true}:{
  displayStyle?:AssemblyDisplayStyle;
  showSolder?:boolean;
}) {
  const project=useEditor(state=>state.document);
  const wires=project.wires;
  const saveMergeReview=useEditor(state=>state.saveMergeReview);
  const redundant=useMemo(()=>redundantWireVertices(project),[project]);
  // All physical solder contacts are shared by one instanced renderer, and
  // duplicated contacts at shared holes have only one visible solder site.
  const solderSites=useMemo(()=>{
    if(!showSolder)return [];
    const unique=new Map<string,ReturnType<typeof solderedBoardSites>[number]>();
    for(const wire of project.wires)for(const site of solderedBoardSites(project,wire)){
      const key=`${site.board.id}:${site.hole.column}:${site.hole.row}`;
      unique.set(key,site);
    }
    return [...unique.values()];
  },[project,showSolder]);
  const activeId = useEditor((state) => state.activeWireId);
  const selectedId = useEditor((state) => state.selectedWireId);
  const groupSelectedIds=useEditor(state=>state.selectedWireIds);
  const groupSelectionActive=useEditor(state=>
    !state.selectedComponentIds.length&&!state.selectedNetId&&!state.selectedHole&&
    !state.boardSelectionActive&&!state.assemblySelected);
  const active = wires.find(wire => wire.id === activeId);
  const selectedSegmentIndex=useEditor(state=>state.selectedWireSegmentIndex);
  const selectedSegmentIndices=useEditor(state=>state.selectedWireSegmentIndices);
  const selectedVertexIndices=useEditor(state=>state.selectedWireVertexIndices);
  const selectedWholeWire=useEditor(state=>state.selectedWholeWire);
  const tool=useEditor(state=>state.tool);
  const selectedWire=wires.find(wire=>wire.id===selectedId);
  const editableWire=selectedWire;
  const cutMode=useEditor(state=>state.wireCutMode);
  const pencilMode=useEditor(state=>state.wireVertexMode);
  const stripMode=useEditor(state=>state.wireStripMode);
  const bridgeMode=useEditor(state=>state.wireBridgeMode);
  const deleteMode=useEditor(state=>state.wireDeleteMode);
  const bridgeFirst=useEditor(state=>state.bridgeFirst);
  // Hover only matters to the bridge preview. Selecting null otherwise keeps
  // every pointer move over the board from re-rendering all wires.
  const hoveredHole=useEditor(state=>
    state.wireBridgeMode&&state.bridgeFirst?state.hoveredHole:null);
  const bridgePreview=useMemo(()=>{
    if(!bridgeMode||!bridgeFirst||!hoveredHole)return null;
    const board=assemblyBoards(project).find(item=>item.id===bridgeFirst.boardId);
    if(!board||(hoveredHole.boardId??assemblyBoards(project)[0]?.id)!==board.id||
      (hoveredHole.side??'top')!==bridgeFirst.face||
      Math.abs(bridgeFirst.hole.column-hoveredHole.column)+
        Math.abs(bridgeFirst.hole.row-hoveredHole.row)!==1)return null;
    const a=boardHoleWorld(board,bridgeFirst.hole);
    const b=boardHoleWorld(board,hoveredHole);
    const y=bridgeFirst.face==='top'?.06:-board.definition.thicknessMm-.06;
    return {start:[a[0],y,a[2]] as Vec3,end:[b[0],y,b[2]] as Vec3};
  },[bridgeMode,bridgeFirst,hoveredHole,project]);
  const hoveredWireInsertion=useEditor(state=>state.hoveredWireInsertion);
  const firstCut=useEditor(state=>state.wireCutFirst);
  const electrical=useMemo(()=>electricalForProject(project),[project]);
  const selectedNetId=useEditor(state=>state.selectedNetId);
  const tracedGroups=new Set<string>();
  if(selectedId){
    const root=electrical.groups['wire:'+selectedId];
    if(root)tracedGroups.add(root);
  }else if(selectedNetId)for(const pin of electrical.pins){
    if(pin.netId===selectedNetId){
      const root=electrical.groups[pin.id];
      if(root)tracedGroups.add(root);
    }
  }
  const setWireHandleDragging=useEditor(state=>state.setWireHandleDragging);
  const [preview, setPreview] = useState<WirePath | null>(null);
  const [segmentPreviewDelta,setSegmentPreviewDelta]=useState<Vec3|null>(null);
  const livePreviewVertices=useMemo(()=>{
    if(!preview||!editableWire||!segmentPreviewDelta||
      preview.id!==editableWire.id)return null;
    return remapMovedVertices(editableWire,preview,
      selectedVertexIndices,segmentPreviewDelta);
  },[preview,editableWire,selectedVertexIndices,segmentPreviewDelta]);
  const [draggingHandle, setDraggingHandle] = useState<HandleDirection | null>(null);
  const [hoveredHandle,setHoveredHandle]=useState<HandleDirection|null>(null);
  useEffect(() => {
    setDraggingHandle(null);
    setHoveredHandle(null);
    setPreview(null);
    setSegmentPreviewDelta(null);
    return () => {
      // Finishing/deleting a wire mid-gesture must never strand OrbitControls.
      useEditor.getState().setWireHandleDragging(false);
    };
  }, [activeId]);

  return (
    <>
      {bridgePreview&&<ExposedCopperSpan start={bridgePreview.start}
        end={bridgePreview.end} radius={.31} displayStyle={displayStyle}
        color="#E5BE76"/>}
      {/* Persistent cubes must be visible as soon as S inserts a point,
          including while the editor is still in Wiring mode. */}
      {!saveMergeReview&&redundant.map(item=>
        <RedundantVertexCube key={item.wireId+':'+item.vertexIndex}
          position={item.point}/>)}
      {saveMergeReview&&saveMergeReview.vertices.map((item,index)=>
        <RedundantVertexCube key={item.wireId+':'+item.vertexIndex}
          position={item.point} review
          focused={index===saveMergeReview.activeIndex}/>)}
      {/* Pencil's snapped candidate uses non-interactive preview geometry,
          so moving across it never changes the pointer's actual wire target. */}
      {pencilMode&&!saveMergeReview&&hoveredWireInsertion?.point&&
        <group position={hoveredWireInsertion.point} raycast={()=>null}>
          <mesh raycast={()=>null} renderOrder={20}>
            <boxGeometry args={[1.12,1.12,1.12]}/>
            <meshBasicMaterial color="#51c8f1" transparent opacity={0.52}
              depthTest={false} depthWrite={false}/>
          </mesh>
          <mesh raycast={()=>null} renderOrder={21}>
            <boxGeometry args={[1.3,1.3,1.3]}/>
            <meshBasicMaterial color="#9febff" wireframe transparent opacity={0.95}
              depthTest={false} depthWrite={false}/>
          </mesh>
        </group>}
      {wires.map((wire) => {
        const editing = wire.id === activeId;
        const renderWire = preview?.id === wire.id ? preview : wire;
        return <WireMesh key={wire.id} wire={renderWire} project={project}
          originalWire={preview?.id === wire.id ? wire : undefined}
          selected={wire.id === selectedId||
            (groupSelectionActive&&groupSelectedIds.includes(wire.id))} editing={editing}
          previewVertexIndices={preview?.id===wire.id
            ?livePreviewVertices??undefined:undefined}
          netId={electrical.wireNets[wire.id]??null}
          mismatch={Boolean(project.sourceMismatchWireIds?.includes(wire.id))}
          traced={tracedGroups.has(electrical.groups['wire:'+wire.id])}
          displayStyle={displayStyle}/>;
      })}
      {showSolder&&<StaticBuildGuideSolder sites={solderSites} displayStyle={displayStyle} bothFaces/>}
      <SharedWireTwists wires={wires} displayStyle={displayStyle}/>
      {showSolder&&(project.junctions??[]).filter(j=>j.kind==='solderedTap').map(j=>
        <mesh key={j.id} position={j.kind==='solderedTap'?j.pointMm:[0,0,0]}
          raycast={()=>null}>
          <sphereGeometry args={[0.35,14,10]}/>
          <WireSurfaceMaterial displayStyle={displayStyle} color="#CACED6" metal/>
        </mesh>)}
      {firstCut&&<mesh position={firstCut.point} raycast={()=>null}>
        <sphereGeometry args={[.47,12,10]}/>
        <meshBasicMaterial color="#f9b83a" depthTest={false}/>
      </mesh>}
      {!deleteMode&&!cutMode&&!stripMode&&!bridgeMode&&tool==='wire'&&editableWire&&
        (() => {
          const current=editableWire;
          const movable=selectedWholeWire
            ?Array.from({length:Math.max(0,current.points.length-
                (current.end.kind==='open'?2:3))},(_,i)=>i+1)
            :selectedSegmentIndices.filter(i=>i>=1&&
                i<current.points.length-1 &&
                (current.end.kind==='open'||i<current.points.length-2));
          const vertices=selectedWholeWire?[]:
            selectedVertexIndices.filter(i=>i>0&&i<current.points.length-1);
          return (movable.length>0||vertices.length>0)&&
            <WireSegmentGizmo key={current.id+':e'+movable.join(',')+
              ':v'+vertices.join(',')}
              project={project} wire={current}
              segmentIndex={selectedSegmentIndex??movable[0]??Math.max(0,vertices[0]-1)}
              segmentIndices={movable} vertexIndices={vertices}
              onPreview={(candidate,delta)=>{
                setPreview(candidate);
                setSegmentPreviewDelta(delta??null);
              }} onGesture={setWireHandleDragging}/>;
        })()}
      {!cutMode&&!stripMode&&!bridgeMode&&active && !selectedWholeWire&&selectedSegmentIndex===null &&
        selectedVertexIndices.length===1&&
        selectedVertexIndices[0]===active.points.length-1 && (
        <group key={active.id}>
          {ARROWS.map((direction) =>
            <GizmoHandle key={direction} wire={active} direction={direction}
              project={project} onPreview={setPreview}
              muted={draggingHandle !== null && draggingHandle !== direction}
              passiveDim={draggingHandle===null&&hoveredHandle!==null&&
                hoveredHandle!==direction}
              onHoverState={value=>setHoveredHandle(current=>
                value?direction:current===direction?null:current)}
              onDragState={value => {
                setWireHandleDragging(value);
                setDraggingHandle(current =>
                  value ? direction : current === direction ? null : current);
              }} />)}

        </group>
      )}
    </>
  );
}

