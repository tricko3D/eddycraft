import {useMemo} from 'react';
import * as THREE from 'three';
import {sharedWireEnds} from './wire-appearance';
import {COPPER_METALNESS,COPPER_ROUGHNESS,COPPER_WIRE_COLOR,
  COPPER_TWIST_HIGHLIGHT_COLOR} from './copper-material';
import type {PhysicalWire} from '../wiring/model/wire';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';
function Twist({height,sign,style,preview}:{height:number;sign:number;style:AssemblyDisplayStyle;preview:boolean}){
  const curves=useMemo(()=>[0,Math.PI].map(phase=>new THREE.CatmullRomCurve3(
    Array.from({length:33},(_,i)=>{const t=i/32,angle=phase+t*Math.PI*2.4;
      return new THREE.Vector3(.15*Math.cos(angle),sign*(.08+t*height),.15*Math.sin(angle));}))),[height,sign]);
  return <>{curves.map((curve,i)=><mesh key={i} raycast={()=>null} renderOrder={preview?302:0}>
    <tubeGeometry args={[curve,40,.095,8,false]}/>
    {style==='shaded'?<meshStandardMaterial color={i?COPPER_TWIST_HIGHLIGHT_COLOR:COPPER_WIRE_COLOR}
      metalness={COPPER_METALNESS} roughness={COPPER_ROUGHNESS}
      depthTest={!preview} depthWrite={!preview}/>:<meshBasicMaterial color="#D79A60"
      wireframe={style==='wireframe'} transparent={style==='transparent-edges'} opacity={style==='transparent-edges'?.35:1}
      depthTest={!preview} depthWrite={!preview}/>}
  </mesh>)}</>;
}
export function SharedWireTwists({wires,displayStyle='shaded',preview=false,showSite}:{wires:readonly PhysicalWire[];displayStyle?:AssemblyDisplayStyle;preview?:boolean;showSite?:(anchor:PhysicalWire['start'])=>boolean}){
 const sites=useMemo(()=>sharedWireEnds(wires),[wires]);
 return <>{sites.filter(site=>!showSite||showSite(site.anchor)).map(site=><group key={site.key} position={site.point} raycast={()=>null}>
   <Twist height={site.height} sign={site.sign} style={displayStyle} preview={preview}/>
 </group>)}</>;
}
