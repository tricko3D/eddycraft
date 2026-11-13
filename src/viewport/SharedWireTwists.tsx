import {useEffect,useMemo} from 'react';
import * as THREE from 'three';
import {twistDemoFrame} from '../domain/build-guide/twist-animation';
import {sharedWireEnds} from './wire-appearance';
import {COPPER_METALNESS,COPPER_ROUGHNESS,COPPER_WIRE_COLOR,
  COPPER_TWIST_HIGHLIGHT_COLOR} from './copper-material';
import type {PhysicalWire} from '../wiring/model/wire';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';
function Twist({height,sign,style,preview,time}:{height:number;sign:number;style:AssemblyDisplayStyle;preview:boolean;time?:number}){
  const tubes=useMemo(()=>{
    const {separation,turns}=time===undefined ? {separation:0,turns:1} : twistDemoFrame(time);
    return [0,Math.PI].map(phase=>{
      const curve=new THREE.CatmullRomCurve3(Array.from({length:33},(_,i)=>{
        const t=i/32,angle=phase+t*Math.PI*2.4*turns;
        return new THREE.Vector3((.15+separation)*Math.cos(angle),sign*(.08+t*height),
          (.15+separation)*Math.sin(angle));
      }));
      return new THREE.TubeGeometry(curve,40,.095,8,false);
    });
  },[height,sign,time]);
  useEffect(()=>()=>tubes.forEach(tube=>tube.dispose()),[tubes]);
  return <>{tubes.map((geometry,i)=><mesh key={i} geometry={geometry} raycast={()=>null} renderOrder={preview?302:0}>
    {style==='shaded'?<meshStandardMaterial color={i?COPPER_TWIST_HIGHLIGHT_COLOR:COPPER_WIRE_COLOR}
      metalness={COPPER_METALNESS} roughness={COPPER_ROUGHNESS}
      depthTest={!preview} depthWrite={!preview}/>:<meshBasicMaterial color="#D79A60"
      wireframe={style==='wireframe'} transparent={style==='transparent-edges'} opacity={style==='transparent-edges'?.35:1}
      depthTest={!preview} depthWrite={!preview}/>}
  </mesh>)}</>;
}
export function SharedWireTwists({wires,displayStyle='shaded',preview=false,showSite,time,offsetY=0}:{wires:readonly PhysicalWire[];displayStyle?:AssemblyDisplayStyle;preview?:boolean;time?:number;offsetY?:number;showSite?:(anchor:PhysicalWire['start'])=>boolean}){
 const sites=useMemo(()=>sharedWireEnds(wires),[wires]);
 return <>{sites.filter(site=>!showSite||showSite(site.anchor)).map(site=><group key={site.key} position={[site.point[0],site.point[1]+offsetY,site.point[2]]} raycast={()=>null}>
   <Twist height={site.height} sign={site.sign} style={displayStyle} preview={preview} time={time}/>
 </group>)}</>;
}
