import {Html, Line} from '@react-three/drei';
import {Quaternion, Vector3} from 'three';
import {useMemo} from 'react';
import type {AssemblyDisplayStyle} from '../app/assembly-view-settings';
import type {deriveBuildSource} from '../domain/build-guide/source';
import {wirePreparationFrame, type WirePreparationKind} from '../domain/build-guide/wire-preparation';
import {add, scaled, subtract, type Vec3} from '../domain/geometry';
import {BuildGuideSharpie} from './BoardReferenceMark';
import {ContinuousWireBody} from './Wires';

export interface WirePreparationPreview {
  part: ReturnType<typeof deriveBuildSource>['wires'][number];
  kind: WirePreparationKind;
  time: number;
  bendVertex?: number;
}

const NO_SEGMENTS: readonly number[] = [];
const mm = (distance:number) => `${Number(distance.toFixed(2))} mm`;
const lift = (point:Vec3, amount:number):Vec3 => add(point,[0,0,amount]);

function Measurement({path, label, offset=3, labelAt}:{
  path:readonly Vec3[]; label:string; offset?:number; labelAt?:Vec3;
}) {
  const first=path[0], last=path.at(-1)!;
  const points=path.map(point=>lift(point,offset));
  const arrows=[points[0],points.at(-1)!].map((point,index)=>{
    const adjacent=index===0 ? points[1] : points.at(-2)!;
    const delta=subtract(adjacent,point);
    const length=Math.hypot(...delta);
    const wing=add(point,scaled(delta,Math.min(0.9,length/3)/(length||1)));
    return [add(wing,[0,0,-0.35]),point,add(wing,[0,0,0.35])];
  });
  const midpoint=path.length===2 ? scaled(add(first,last),0.5) : path[Math.floor(path.length/2)];
  return <group>
    {[points,[first,points[0]],[last,points.at(-1)!],...arrows].map((line,index)=>
      <Line key={index} points={line.map(point=>[...point] as [number,number,number])}
        color="#15191e" lineWidth={1.2} depthTest={false} raycast={()=>null}/>)}
    <Html position={lift(labelAt ?? midpoint,offset+1)} center style={{pointerEvents:'none'}}>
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
  const markShown=mark && (kind==='bend' || (kind==='mark' && time>0.52));
  const bend=kind==='bend' ? frame.bend : undefined;
  const pivot=bend && frame.points[bend.vertexIndex];
  const markDistance=frame.markMm ?? 0;
  const bendPath=bend && [frame.pointAt(markDistance),
    ...frame.points.slice(1,bend.vertexIndex).filter((_,index)=>preparation.vertexOffsetsMm[index+1]>markDistance),
    frame.points[bend.vertexIndex]];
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
    {bend && pivot && bendPath && <>
      {Math.abs(bend.distanceMm-markDistance)>1e-5 && <Measurement path={bendPath} labelAt={pivot}
        label={`${mm(Math.abs(bend.distanceMm-markDistance))} from ${mark?'mark':'start'}`}/>}
      <Html position={add(pivot,[0,0,-2.5])} center style={{pointerEvents:'none'}}>
        <span style={{background:'#16212a',color:'#fff1ac',padding:'2px 4px',fontSize:12,whiteSpace:'nowrap'}}>
          {Number((bend.angleRad*180/Math.PI).toFixed(1))}°
        </span>
      </Html>
    </>}
  </group>;
}
