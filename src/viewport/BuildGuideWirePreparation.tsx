import {Html, Line} from '@react-three/drei';
import {Quaternion, Vector3} from 'three';
import {useMemo} from 'react';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';
import type {deriveBuildSource} from '../domain/build-guide/source';
import {finishedWireDimensions, wirePreparationFrame, type WirePreparationView} from '../domain/build-guide/wire-preparation';
import {add, scaled, subtract, type Vec3} from '../domain/geometry';
import {BuildGuideSharpie} from './BoardReferenceMark';
import {ContinuousWireBody} from './Wires';

export interface WirePreparationPreview {
  part: ReturnType<typeof deriveBuildSource>['wires'][number];
  kind: WirePreparationView;
  time: number;
  bendVertex?: number;
}

const NO_SEGMENTS: readonly number[] = [];
const mm = (distance:number) => `${Number(distance.toFixed(2))} mm`;

function Measurement({path, label, offset=[0,0,3], labelAt}:{
  path:readonly Vec3[]; label:string; offset?:Vec3; labelAt?:Vec3;
}) {
  const first=path[0], last=path.at(-1)!;
  const points=path.map(point=>add(point,offset));
  const arrows=[points[0],points.at(-1)!].map((point,index)=>{
    const adjacent=index===0 ? points[1] : points.at(-2)!;
    const delta=subtract(adjacent,point);
    const length=Math.hypot(...delta);
    const wing=add(point,scaled(delta,Math.min(0.9,length/3)/(length||1)));
    const side=scaled(offset,0.35/(Math.hypot(...offset)||1));
    return [subtract(wing,side),point,add(wing,side)];
  });
  const midpoint=path.length===2 ? scaled(add(first,last),0.5) : path[Math.floor(path.length/2)];
  return <group>
    {[points,[first,points[0]],[last,points.at(-1)!],...arrows].map((line,index)=>
      <Line key={index} points={line.map(point=>[...point] as [number,number,number])}
        color="#15191e" lineWidth={1.2} depthTest={false} raycast={()=>null}/>)}
    <Html position={add(labelAt ?? midpoint,scaled(offset,1.3))} center style={{pointerEvents:'none'}}>
      <span style={{background:'#16212a',color:'#fff1ac',padding:'2px 4px',fontSize:12,whiteSpace:'nowrap'}}>{label}</span>
    </Html>
  </group>;
}

export function BuildGuideWirePreparation({preview,displayStyle}:{
  preview:WirePreparationPreview; displayStyle:AssemblyDisplayStyle;
}) {
  const {part,kind,time,bendVertex}=preview;
  const {wire,preparation,color}=part;
  const frame=useMemo(()=>wirePreparationFrame(preparation,kind,time,bendVertex),
    [preparation,kind,time,bendVertex]);
  const end=frame.points.at(-1)!;
  // The short stock tail is illustrative and excluded from the measured cut length.
  const tail=Math.min(5,preparation.lengthMm/5);
  const stock=kind==='cut' && time<0.62;
  const stockEnd=add(end,[tail,0,0]);
  const displayedWire={...wire,points:stock?[...frame.points,stockEnd]:frame.points};
  const insulation=stock && preparation.construction==='insulated'
    ? [{start:0,end:preparation.lengthMm+tail}] : frame.insulation;
  const strip=kind==='strip' ? frame.stripSpans[frame.stripIndex] : undefined;
  const mark=frame.markMm!==null ? frame.pointAt(frame.markMm) : null;
  const markTangent=frame.markMm===null ? null : subtract(
    frame.pointAt(Math.min(preparation.lengthMm,frame.markMm+0.01)),
    frame.pointAt(Math.max(0,frame.markMm-0.01)));
  const markRotation=markTangent && new Quaternion().setFromUnitVectors(new Vector3(0,1,0),
    new Vector3(...markTangent).normalize());
  const markShown=mark && (kind==='finished' || kind==='bend' || (kind==='mark' && time>0.52));
  const bend=kind==='bend' ? frame.bend : undefined;
  const pivot=bend && frame.points[bend.vertexIndex];
  const measurement=frame.bendMeasurement;
  let dimensionOffset: Vec3=[0,0,3];
  if (bend && measurement && frame.bendDirection) {
    const baseline=subtract(measurement.path.at(-1)!,measurement.path[0]);
    const normal=new Vector3(...frame.bendDirection).cross(new Vector3(...baseline)).normalize().multiplyScalar(1.7);
    dimensionOffset=[normal.x,normal.y,normal.z];
  }
  return <group>
    <ContinuousWireBody wire={displayedWire} primary={color} displayStyle={displayStyle}
      insulation={insulation} selected={false} selectedSegments={NO_SEGMENTS} selectedWhole={false}
      mismatch={false} traced={false} constructionPreview={false}/>
    {kind==='cut' && <>
      <Measurement path={[frame.points[0],end]} labelAt={frame.pointAt(Math.max(0,preparation.lengthMm-2))}
        label={`Cut at ${mm(preparation.lengthMm)}`}/>
      {time>0 && time<0.9 && <group position={end}>
        {[-1,1].map(sign=><mesh key={sign}
          position={[0,0,sign*(wire.diameterMm/3+3*Math.min(1,Math.abs(time-0.62)/0.45))]}
          rotation={[0,sign*0.25,0]} raycast={()=>null}>
          <boxGeometry args={[0.35,0.5,2.8]}/><meshStandardMaterial color="#556272" roughness={0.45}/>
        </mesh>)}
      </group>}
    </>}
    {strip && <Measurement path={[frame.pointAt(strip.startMm),frame.pointAt(strip.endMm)]}
      label={`Strip ${mm(strip.endMm-strip.startMm)}`}/>}
    {strip && time>0 && time<1 && <mesh
      position={frame.pointAt(strip.startMm===0 ? strip.endMm : strip.startMm)}
      rotation={[0,Math.PI/2,0]} raycast={()=>null}>
      <torusGeometry args={[wire.diameterMm/2+0.08,0.08,8,24]}/>
      <meshStandardMaterial color="#556272" roughness={0.45}/>
    </mesh>}
    {markShown && <mesh position={mark} quaternion={markRotation ?? undefined} raycast={()=>null}>
      <cylinderGeometry args={[wire.diameterMm/2+0.014,wire.diameterMm/2+0.014,
        Math.min(0.45,(preparation.referenceSleeve!.endMm-preparation.referenceSleeve!.startMm)/2),24]}/>
      <meshBasicMaterial color="#20212a"/>
    </mesh>}
    {kind==='mark' && mark && time>0 && time<0.92 &&
      <group position={add(mark,[0,wire.diameterMm/2+8*Math.abs(time-0.52),0])}
        rotation={[0,0,-0.34]} scale={0.55}>
        <BuildGuideSharpie/>
      </group>}
    {kind==='finished' && finishedWireDimensions(preparation).map((dimension,index)=>{
      const tip=dimension.path.at(-1)!;
      const span=new Vector3(...subtract(tip,dimension.path[0]));
      const offset=new Vector3(0.3,1,0.55).cross(span).normalize().multiplyScalar(index%2===0 ? 2.8 : -2.8);
      const label=dimension.angleDeg===null ? mm(dimension.lengthMm)
        : `${mm(dimension.lengthMm)} · ${Number(dimension.angleDeg.toFixed(1))}°`;
      return <Measurement key={dimension.vertex} path={dimension.path} offset={[offset.x,offset.y,offset.z]}
        labelAt={dimension.midpoint} label={label}/>;
    })}
    {bend && pivot && measurement && <>
      <Measurement path={measurement.path} offset={dimensionOffset} labelAt={measurement.midpoint}
        label={mm(measurement.lengthMm)}/>
      <Html position={subtract(pivot,dimensionOffset)} center style={{pointerEvents:'none'}}>
        <span style={{background:'#16212a',color:'#fff1ac',padding:'2px 4px',fontSize:12,whiteSpace:'nowrap'}}>
          {Number((bend.angleRad*180/Math.PI).toFixed(1))}°
        </span>
      </Html>
    </>}
  </group>;
}
