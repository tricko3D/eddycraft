import {useEffect,useMemo} from 'react';
import {Line,Text} from '@react-three/drei';
import * as THREE from 'three';
import type {ProjectDocument,WirePath} from '../domain/document';
import {assemblyBoards} from '../domain/document';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {boardDot,prepareWire} from '../domain/build-guide/plan';
import type {GuideSubstep} from '../domain/build-guide/types';
import type {Vec3} from '../domain/geometry';
import {buildCleanWireTube} from '../viewport/wire-tube-clean';
import {COPPER_METALNESS,COPPER_ROUGHNESS} from '../viewport/copper-material';
import {electricalForProject,projectNetColor} from '../domain/electrical';
import {useGuidePlayback} from './GuideWorkspace';

const V=(p:Vec3)=>new THREE.Vector3(...p);
const tuple=(v:THREE.Vector3):Vec3=>[v.x,v.y,v.z];
function Pen({point,progress}:{point:Vec3;progress:number}){
  const lifted=progress<.28?1-progress/.28:progress<.82?0:(progress-.82)/.18;
  return <group position={[point[0],point[1]+.6+lifted*5,point[2]]} rotation={[0,0,.16]}>
    <mesh position={[0,3.4,0]}><cylinderGeometry args={[.50,.50,5.7,12]}/><meshStandardMaterial color="#24272b" roughness={.65}/></mesh>
    <mesh position={[0,6.4,0]}><cylinderGeometry args={[.53,.53,.4,12]}/><meshStandardMaterial color="#c2c5c6" metalness={.65} roughness={.3}/></mesh>
    <mesh position={[0,.1,0]}><coneGeometry args={[.4,1.35,14]}/><meshStandardMaterial color="#161a1b" roughness={.75}/></mesh>
  </group>;
}
function WireBody({path,color}:{path:WirePath;color:string}){
  const bodies=useMemo(()=>buildCleanWireTube(path,{primary:color}),[path,color]);
  useEffect(()=>()=>{bodies.forEach(p=>p.geometry.dispose());},[bodies]);
  return <group>{bodies.map((body,i)=><mesh key={i} geometry={body.geometry} raycast={()=>null}>
    <meshStandardMaterial vertexColors metalness={body.metal?COPPER_METALNESS:.06}
      roughness={body.metal?COPPER_ROUGHNESS:.43}/>
  </mesh>)}</group>;
}
function DimensionLines({start,end,offset=5,label}:{start:Vec3;end:Vec3;offset?:number;label?:string}){
  const a:[number,number,number]=[start[0],start[1],start[2]+offset];
  const b:[number,number,number]=[end[0],end[1],end[2]+offset];
  const sign=Math.sign(end[0]-start[0])||1;
  return <group raycast={()=>null}>
    <Line points={[start,[a[0],a[1],a[2]+1.8]]} color="#39454e" lineWidth={1.4}/>
    <Line points={[end,[b[0],b[1],b[2]+1.8]]} color="#39454e" lineWidth={1.4}/>
    <Line points={[a,b]} color="#39454e" lineWidth={1.8}/>
    <Line points={[[a[0]+sign*2,a[1],a[2]-1],[a[0],a[1],a[2]],[a[0]+sign*2,a[1],a[2]+1]]} color="#39454e" lineWidth={1.8}/>
    <Line points={[[b[0]-sign*2,b[1],b[2]-1],[b[0],b[1],b[2]],[b[0]-sign*2,b[1],b[2]+1]]} color="#39454e" lineWidth={1.8}/>
    {label&&<Text position={[(a[0]+b[0])/2,a[1]+.03,a[2]+1.45]} rotation={[-Math.PI/2,0,0]} fontSize={1.65}
      color="#2f3945" anchorX="center" anchorY="bottom">{label}</Text>}
  </group>;
}
function isolatedWire(project:ProjectDocument,step:GuideSubstep,progress:number):{
  path:WirePath;markedEnd:Vec3;dimensionStart:Vec3;dimensionEnd:Vec3;stripStart:number;stripEnd:number;
}|null{
  const wire=project.wires.find(w=>w.id===step.wireIds[0]);if(!wire)return null;
  const prep=prepareWire(wire,project.buildGuide?.allowances[wire.id]);
  const length=prep.cutMm;
  let points:Vec3[]=[[-length/2,0,0],[length/2,0,0]];
  if(step.kind==='bend'&&step.bendIndex!==undefined){
    const bend=prep.bends[step.bendIndex];
    if(bend){
      const idx=wire.points.findIndex(p=>Math.hypot(p[0]-bend.point[0],p[1]-bend.point[1],p[2]-bend.point[2])<.00001);
      if(idx>0&&idx<wire.points.length-1){
        const pivot=V(wire.points[idx]),base=V(wire.points[0]);
        const incoming=pivot.clone().sub(V(wire.points[idx-1])).normalize();
        const outgoing=V(wire.points[idx+1]).sub(pivot).normalize();
        const bendAngle=Math.acos(THREE.MathUtils.clamp(incoming.dot(outgoing),-1,1));
        const normal=incoming.clone().cross(outgoing).normalize();
        const eased=progress*progress*(3-2*progress);
        const direction=incoming.clone().applyAxisAngle(normal.lengthSq()>.001?normal:new THREE.Vector3(0,1,0),bendAngle*eased);
        const remaining=wire.points.slice(idx+1).reduce((total,point,i)=>{
          const previous=wire.points[idx+i];return total+V(point).distanceTo(V(previous));
        },0)+(prep.allowance.endMm||0);
        const raw=wire.points.slice(0,idx+1).map(p=>V(p).sub(base));
        const end=pivot.clone().addScaledVector(direction,remaining).sub(base);
        raw.push(end);
        const center=raw[Math.min(idx,raw.length-1)].clone();
        points=raw.map(p=>tuple(p.sub(center)));
      }
    }
  }
  // Present a real conductor with its original diameter, exposed copper and sleeve geometry.
  const start=points[0];
  const segments=points.slice(1).map((p,i)=>V(p).distanceTo(V(points[i])));
  const stripStart=step.kind==='cut'?0:prep.startStripMm;
  const stripEnd=step.kind==='cut'?0:prep.endStripMm;
  const total=segments.reduce((sum,part)=>sum+part,0);
  let offset=0;
  const intervals=segments.flatMap((segmentLength,segmentIndex)=>{
    const ranges=wire.construction==='bareWire'?[[0,total]]:
      [[0,stripStart],[total-stripEnd,total]];
    const spans=ranges.flatMap(([from,to])=>{
      const a=Math.max(offset,from),b=Math.min(offset+segmentLength,to);
      return b-a>1e-5&&segmentLength>1e-5?
        [{segmentIndex,startT:(a-offset)/segmentLength,endT:(b-offset)/segmentLength}]:[];
    });
    offset+=segmentLength;
    return spans;
  });
  const path:WirePath={...wire,points,exposedIntervals:intervals};
  return {path,markedEnd:start,dimensionStart:[-length/2,0,0],dimensionEnd:[length/2,0,0],
    stripStart,stripEnd};
}

export function GuideInstructionScene({project,step,stage}:{
  project:ProjectDocument;step?:GuideSubstep;stage:string;
}){
  const {elapsed,duration}=useGuidePlayback();
  const progress=duration?Math.min(1,elapsed/duration):1;
  const preparing=stage==='assembly'&&Boolean(step&&['cut','strip','mark','bend'].includes(step.kind));
  const active=step&&preparing?isolatedWire(project,step,progress):null;
  const graph=useMemo(()=>electricalForProject(project),[project]);
  const activeWire=step?project.wires.find(w=>w.id===step.wireIds[0]):undefined;
  const net=activeWire?graph.wireNets[activeWire.id]:null;
  const color=net?projectNetColor(project,net):'#353a3d';
  const boards=assemblyBoards(project);
  const target=step?.point;
  const jointBoard=step?.boardId?boards.find(b=>b.id===step.boardId):undefined;
  const solder=stage==='assembly'&&step?.kind==='solder'&&target&&jointBoard;
  const solderSurface=solder?(step!.targetFace==='bottom'?-jointBoard!.definition.thicknessMm-.17:.17):0;
  const placeAt=(progress:number)=>Math.max(0,Math.min(1,progress));
  return <group name="build-guide-instructions" raycast={()=>null}>
    {preparing&&active&&<group>
      <WireBody path={active.path} color={color}/>
      {step?.kind==='cut'&&<DimensionLines start={active.dimensionStart} end={active.dimensionEnd}
        label={prepareWire(activeWire!,project.buildGuide?.allowances[activeWire!.id]).cutMm.toFixed(2)+' mm'}/>}
      {step?.kind==='mark'&&<><Pen point={active.markedEnd} progress={progress}/>
        <mesh position={[active.markedEnd[0]+.8,active.markedEnd[1],active.markedEnd[2]]}
          rotation={[0,0,Math.PI/2]} scale={[1,Math.max(.001,Math.min(1,progress*5)),1]}>
          <cylinderGeometry args={[active.path.diameterMm*.57,active.path.diameterMm*.57,.55,14]}/>
          <meshBasicMaterial color="#101315"/></mesh></>}
      {step?.kind==='bend'&&<group>
        <mesh position={active.path.points.at(-2)!} rotation={[-Math.PI/2,0,0]}>
          <ringGeometry args={[1.4,1.55,32]}/><meshBasicMaterial color="#c77b34" side={THREE.DoubleSide}/></mesh>
      </group>}
    </group>}
    {!preparing&&stage!=='terms'&&boards.map((board,i)=>{
      const dot=boardDot(board),marking=stage==='reference:'+i;
      const size=marking ? 0.01+placeAt(progress)*0.99 : 1;
      return <group key={board.id}>
        <mesh position={[dot[0],dot[1]+.08,dot[2]]} rotation={[-Math.PI/2,0,0]} scale={[size,size,1]}>
          <circleGeometry args={[.55,32]}/><meshBasicMaterial color="#101315" side={THREE.DoubleSide}/></mesh>
        {marking&&<Pen point={dot} progress={progress}/>}
      </group>;
    })}
    {solder&&<>
      <mesh position={[target[0],solderSurface+(step!.targetFace==='bottom'?-0.035:0.035),target[2]]}
        rotation={[-Math.PI/2,0,0]}>
        <ringGeometry args={[1.3,1.55,32]}/><meshBasicMaterial color="#e77924" side={THREE.DoubleSide} depthTest={false}/></mesh>
      <Line points={[[target[0]-2.4,solderSurface,target[2]],[target[0]+2.4,solderSurface,target[2]]]}
        color="#e77924" lineWidth={1.8} depthTest={false}/>
      <Line points={[[target[0],solderSurface,target[2]-2.4],[target[0],solderSurface,target[2]+2.4]]}
        color="#e77924" lineWidth={1.8} depthTest={false}/>
      <DimensionLines start={boardHoleWorld(jointBoard!,{column:0,row:0})} end={[target[0],solderSurface,target[2]]} offset={3}/>
      {progress>.50&&<mesh position={[target[0],solderSurface,target[2]]}
        scale={[.8*Math.min(1,(progress-.50)*2),.14,.8*Math.min(1,(progress-.50)*2)]}>
        <sphereGeometry args={[1,20,12]}/><meshStandardMaterial color="#CBCFD6" metalness={.78} roughness={.29}/></mesh>}
    </>}
  </group>;
}
