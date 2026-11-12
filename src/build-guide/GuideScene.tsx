import {Fragment,useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {Html,Line} from '@react-three/drei';
import {assemblyBoards,holePosition,type ProjectDocument} from '../domain/document';
import {componentFrame} from '../domain/physical-placement';
import {boardToWorldXZ,boardHoleWorld,worldToBoardXZ} from '../domain/geometry/board-frames';
import {boardDot,placementGeometry,mm,prepareWire} from '../domain/build-guide/plan';
import type {BuildGuideState,GuidePlan,GuideReference,GuideSubstep} from '../domain/build-guide/types';
import type {Vec3} from '../domain/geometry';
import {ComponentGeometry} from '../viewport/PhysicalComponent';
import {BacksideFootprint} from '../viewport/BacksideFootprint';
import {trimmedComponentRecord} from '../viewport/model-pin-trimming';
import {useModelAssets} from '../viewport/model-assets';
import {AutoRoutePreview} from '../viewport/AutoRoutePreview';
import {BoardsScene} from '../viewport/BoardsScene';
import type {AssemblyVisibility} from '../app/assembly-view-settings';
import type {PhysicalWire} from '../wiring/model/wire';
function Label({point,children}:{point:Vec3;children:React.ReactNode}){
  return <Html position={point} center style={{pointerEvents:'none'}}><span className="guide-scene-label">{children}</span></Html>;
}
function Dimension({a,b,label}:{a:Vec3;b:Vec3;label:string}){
  const delta=b.map((v,k)=>v-a[k]),length=Math.hypot(...delta);if(length<.001)return null;
  const direction=delta.map(x=>x/length),side:Vec3=[-direction[2],0,direction[0]];
  const head=(p:Vec3,sign:number)=>[p.map((v,k)=>v+direction[k]*sign*1.2+side[k]*.5),p,p.map((v,k)=>v+direction[k]*sign*1.2-side[k]*.5)] as unknown as [Vec3,Vec3,Vec3];
  return <><Line points={[a,b]} color="#176b82" lineWidth={1.5} depthTest={false}/>
    <Line points={head(a,1)} color="#176b82" lineWidth={1.5} depthTest={false}/>
    <Line points={head(b,-1)} color="#176b82" lineWidth={1.5} depthTest={false}/>
    <Label point={a.map((v,k)=>(v+b[k])/2) as unknown as Vec3}>{label}</Label></>;
}

/** The pen animation is purely visual and never changes the document. */
function Sharpie({point}:{point:Vec3}){
  const ref=useRef<THREE.Group>(null),elapsed=useRef(0);
  useFrame((_,delta)=>{
    elapsed.current+=delta;
    const t=elapsed.current%3.5;
    const drop=t<.75?1-t/.75:t<1.9?0:Math.min(1,(t-1.9)/.65);
    const draw=t<.75?0:t<1.9?(t-.75)/1.15:1;
    ref.current?.position.set(point[0]+draw*.95,point[1]+.45+drop*4,point[2]);
  });
  return <group ref={ref} rotation={[0,0,.2]}>
    <mesh position={[0,3.3,0]}><cylinderGeometry args={[.57,.57,5,14]}/><meshStandardMaterial color="#252a2d" roughness={.5}/></mesh>
    <mesh position={[0,5.9,0]}><cylinderGeometry args={[.58,.58,.3,14]}/><meshStandardMaterial color="#a6a9ac" metalness={.5}/></mesh>
    <mesh position={[0,.6,0]}><coneGeometry args={[.36,1.1,14]}/><meshStandardMaterial color="#181d20" roughness={.8}/></mesh>
  </group>;
}
function PlacementMotion({side,active,children}:{side:'top'|'bottom';active:boolean;children:React.ReactNode}){
  const ref=useRef<THREE.Group>(null),elapsed=useRef(0);
  useFrame((_,delta)=>{
    if(!active||!ref.current)return;
    elapsed.current+=delta;
    const t=elapsed.current%4.5;
    const travel=active?(t<1.8?Math.pow(1-t/1.8,2):t<3.8?0:Math.min(1,(t-3.8)/.7))*12:0;
    ref.current.position.y=(side==='top'?1:-1)*travel;
  });
  return <group ref={ref}>{children}</group>;
}
function BendMotion({wire,bendIndex,color}:{wire:PhysicalWire;bendIndex:number;color:string}){
  const pivotIndex=bendIndex+1;
  const prefix=wire.points.slice(0,pivotIndex+1);
  const pivot=wire.points[pivotIndex],previous=wire.points[pivotIndex-1],next=wire.points[pivotIndex+1];
  const ref=useRef<THREE.Group>(null),elapsed=useRef(0);
  const incoming=new THREE.Vector3(pivot[0]-previous[0],pivot[1]-previous[1],pivot[2]-previous[2]).normalize();
  const outgoing=new THREE.Vector3(next[0]-pivot[0],next[1]-pivot[1],next[2]-pivot[2]).normalize();
  const from=new THREE.Quaternion().setFromUnitVectors(outgoing,incoming);
  const rest=new THREE.Quaternion(),remaining=wire.points.slice(pivotIndex+1).reduce((len,p,i)=>{
    const prior=wire.points[pivotIndex+i];return len+Math.hypot(p[0]-prior[0],p[1]-prior[1],p[2]-prior[2]);
  },0);
  useFrame((_,delta)=>{
    elapsed.current+=delta;
    const t=elapsed.current%4.2,amount=t<2?Math.min(1,t/2):t<3.3?1:0;
    ref.current?.quaternion.slerpQuaternions(from,rest,amount*amount*(3-2*amount));
  });
  return <group>
    <Line points={prefix} color={color} lineWidth={7}/>
    <group ref={ref} position={pivot}>
      <Line points={[[0,0,0],outgoing.toArray().map(v=>v*remaining) as Vec3]} color={color} lineWidth={7}/>
    </group>
    <mesh position={pivot}><sphereGeometry args={[.8,16,12]}/><meshStandardMaterial color="#d69a59" metalness={.6} roughness={.28}/></mesh>
  </group>;
}
function SolderMotion({point}:{point:Vec3}){
  const bead=useRef<THREE.Mesh>(null),tip=useRef<THREE.Group>(null),elapsed=useRef(0);
  useFrame((_,delta)=>{
    elapsed.current+=delta;const t=elapsed.current%4.4;
    const scale=t<1.8?0.05:t<2.9?(t-1.8)/1.1:1;
    bead.current?.scale.setScalar(Math.max(.05,scale));
    tip.current?.position.set(point[0]+(t<1.8?3:Math.max(0,(t-3.1)*3)),point[1]+(t<1.8?4:1.8),point[2]);
  });
  return <group>
    <mesh ref={bead} position={point}><sphereGeometry args={[1.05,20,12]}/><meshStandardMaterial color="#bfc4c9" metalness={.75} roughness={.22}/></mesh>
    <group ref={tip} rotation={[0,0,-.65]}>
      <mesh position={[0,2,0]}><cylinderGeometry args={[.45,.45,4,12]}/><meshStandardMaterial color="#303439"/></mesh>
      <mesh position={[0,-.4,0]}><coneGeometry args={[.43,1.1,12]}/><meshStandardMaterial color="#bd935c" metalness={.6}/></mesh>
    </group>
  </group>;
}

function FlipAssembly({enabled,pivot,children}:{enabled:boolean;pivot:Vec3;children:React.ReactNode}){
  const assembly=useRef<THREE.Group>(null),elapsed=useRef(0);
  useFrame((_,delta)=>{
    if(!enabled){elapsed.current=0;return;}
    if(!assembly.current)return;
    elapsed.current+=delta;
    const t=Math.min(1,elapsed.current/2.5);
    const smooth=t*t*(3-2*t);
    assembly.current.rotation.x=Math.PI*smooth;
  });
  if(!enabled)return <>{children}</>;
  return <group position={pivot}><group ref={assembly}><group position={[-pivot[0],-pivot[1],-pivot[2]]}>
    {children}
  </group></group></group>;
}

export function GuideScene({project,guide,plan,focus,step,showAll,visibility,preparationOnly=false,referenceMark=false,prepColor}:{project:ProjectDocument;guide:BuildGuideState;
  plan:GuidePlan;focus:GuideReference;step?:GuideSubstep;showAll:boolean;visibility:AssemblyVisibility;preparationOnly?:boolean;referenceMark?:boolean;prepColor?:string}){
  const records=useModelAssets(s=>s.records),boards=assemblyBoards(project);
  const completed=new Set(guide.completed);
  const visibleWires=useMemo(()=>{
    const ids=new Set(focus.wireIds);
    for(const slide of plan.slides)for(const sub of slide.substeps)if(sub.kind==='insert'&&guide.completed.includes(sub.id))sub.wireIds.forEach(id=>ids.add(id));
    return project.wires.filter(w=>visibility.wires&&(showAll||step?.kind==='flip'||ids.has(w.id)));
  },[project,focus,plan,guide.completed,showAll,visibility.wires,step?.kind]);
  const wireProject=useMemo(()=>({...project,wires:[]}),[project.board,project.boardInstances,project.placements,project.kicad,project.junctions,project.netColors]);
  const prepWire=preparationOnly&&step?project.wires.find(w=>w.id===step.wireIds[0]):undefined;
  const demoColor=prepWire?.construction==='bareWire'?'#d79a60':prepColor??'#54708c';
  const wirePrep=prepWire?prepareWire(prepWire,guide.allowances[prepWire.id]):undefined;
  const demoCenter:Vec3=focus.point??prepWire?.points[0]??[0,0,0];
  const demoStart:Vec3=wirePrep?[demoCenter[0]-wirePrep.cutMm/2,demoCenter[1],demoCenter[2]]:demoCenter;
  const demoEnd:Vec3=wirePrep?[demoCenter[0]+wirePrep.cutMm/2,demoCenter[1],demoCenter[2]]:demoCenter;
  const flipping=step?.kind==='flip';
  const center:Vec3=boards.length?[
    boards.reduce((s,b)=>s+b.positionMm[0],0)/boards.length,
    -boards[0].definition.thicknessMm/2,
    boards.reduce((s,b)=>s+b.positionMm[1],0)/boards.length]:[0,0,0];
  return <FlipAssembly enabled={flipping} pivot={center}>
    {flipping&&<BoardsScene displayStyle="shaded" showCopper={visibility.copper} showHoles={visibility.holes}/>}
    {!preparationOnly&&(visibility.board||flipping)&&boards.map(board=><Fragment key={board.id}>
      <mesh position={boardDot(board)}><sphereGeometry args={[.65,16,12]}/><meshBasicMaterial color="#17242d" depthTest={false}/></mesh>
      {referenceMark&&focus.boardId===board.id&&<><Sharpie point={boardDot(board)}/><Label point={boardDot(board)}>{board.name} · MARK HERE · component face, forward corner</Label></>}
    </Fragment>)}
    {!preparationOnly&&visibility.components&&(project.placements??[]).map(pl=>{
      const current=focus.componentIds.includes(pl.componentId),done=completed.has(`place:${pl.componentId}`);
      if(!showAll&&!flipping&&!current&&!done)return null;
      const g=placementGeometry(project,pl);if(!g)return null;
      const frame=componentFrame(g.board.definition,pl,g.footprint);
      const board=g.board,record=trimmedComponentRecord(records[g.component.footprint],g.footprint,board.definition,pl);
      const [x,z]=boardToWorldXZ(board,frame.position[0],frame.position[2]);
      const origin=boardHoleWorld(board,{column:0,row:0});
      const local=worldToBoardXZ(board,g.anchor[0],g.anchor[2]);
      const first=holePosition(board.definition,{column:0,row:0});
      const [mx,mz]=boardToWorldXZ(board,local[0],first[2]);
      const y=pl.side==='top'?.3:-board.definition.thicknessMm-.3;
      const a:Vec3=[origin[0],y,origin[2]],b:Vec3=[mx,y,mz],c:Vec3=[x,y,z];
      return <Fragment key={pl.componentId}>
        <PlacementMotion active={step?.kind==='place'&&current} side={pl.side}><group position={[x,frame.position[1],z]} rotation={[0,frame.rotationY+board.rotationQuarterTurns*Math.PI/2,0]}>
          <group scale={[1,frame.normal,1]}><group position={[-frame.anchor[0],0,-frame.anchor[1]]}>
            <ComponentGeometry footprint={g.footprint} record={record} selected={Boolean(step?.kind==='place'&&current)} preview={false} showFootprint={false}/>
          </group></group>
        </group></PlacementMotion>
        {step?.kind==='place'&&current&&<group position={[board.positionMm[0],0,board.positionMm[1]]} rotation={[0,board.rotationQuarterTurns*Math.PI/2,0]}>
          <BacksideFootprint board={board.definition} placement={pl} component={g.component} footprint={g.footprint}
            showComponentSide showSolderSide selected={current}/>
        </group>}
        {current&&step?.kind==='place'&&<>
          <Dimension a={a} b={b} label={`${mm(local[0]-first[0])} mm · ${mm((local[0]-first[0])/board.definition.pitchMm)} holes`}/>
          <Dimension a={b} b={c} label={`${mm(local[1]-first[2])} mm · ${mm((local[1]-first[2])/board.definition.pitchMm)} holes`}/>
          {g.pads.map((pad,i)=><Fragment key={i}><mesh position={pad.point}><sphereGeometry args={[pad.number==='1'?.7:.4,12,8]}/><meshBasicMaterial color={pad.number==='1'?'#e57126':'#237c9a'} depthTest={false}/></mesh>
            <Label point={[pad.point[0],pad.point[1]+(pl.side==='top'?1:-1),pad.point[2]]}>{g.component.reference} · pin {pad.number}</Label></Fragment>)}
        </>}
      </Fragment>;
    })}
    {!preparationOnly&&<AutoRoutePreview project={wireProject} wires={visibleWires}/>}
    {prepWire&&wirePrep&&step&&<group>
      {step.kind==='bend'&&step.bendIndex!==undefined?
        <BendMotion key={step.id} wire={prepWire} bendIndex={step.bendIndex} color={demoColor}/>:
        <><Line points={[demoStart,demoEnd]} color={demoColor} lineWidth={9}/>
          {step.kind==='mark'&&<Sharpie point={demoStart}/>}
          {step.kind==='strip'&&<><mesh position={demoStart}><sphereGeometry args={[.72,14,10]}/><meshStandardMaterial color="#d79a60" metalness={.65}/></mesh>
            <mesh position={demoEnd}><sphereGeometry args={[.72,14,10]}/><meshStandardMaterial color="#d79a60" metalness={.65}/></mesh></>}
        </>}
      {step.kind==='mark'&&<Label point={demoStart}>MARK THIS END WITH SHARPIE</Label>}
      {step.kind==='bend'&&<><mesh position={prepWire.points[0]}><sphereGeometry args={[.95,12,8]}/><meshBasicMaterial color="#181d20"/></mesh><Label point={prepWire.points[0]}>SHARPIE-MARKED END</Label></>}
      {step.kind==='cut'&&<Label point={demoCenter}>{mm(wirePrep.cutMm)} mm total cut length</Label>}
      {step.kind==='bend'&&step.bendIndex!==undefined&&<Label point={wirePrep.bends[step.bendIndex]?.point??demoCenter}>
        Bend {step.bendIndex+1} · {mm(wirePrep.bends[step.bendIndex]?.angleDeg??0)}° · {mm(wirePrep.bends[step.bendIndex]?.atMm??0)} mm from marked end
      </Label>}
    </group>}
    {!preparationOnly&&step&&project.wires.filter(w=>focus.wireIds.includes(w.id)).map(w=>{
      const prep=prepareWire(w,guide.allowances[w.id]);
      return <Fragment key={w.id}>
        {['insert','twist'].includes(step.kind)&&<Line points={[...w.points]} color="#f38b35" lineWidth={3} transparent opacity={.45} depthTest={false}/>}
        {step.kind==='insert'&&<><Label point={w.points[0]}>Wire {project.wires.indexOf(w)+1} · MARKED END</Label>
        <Label point={w.points.at(-1)!}>Other end</Label>
        {step.kind==='bend'&&prep.bends.map((bend,i)=><Fragment key={i}>
          <mesh position={bend.point}><sphereGeometry args={[step?.bendIndex===i?.8:.45,12,8]}/><meshBasicMaterial color="#f38b35" depthTest={false}/></mesh>
          <Label point={bend.point}>{i+1} · {mm(bend.angleDeg)}° · {mm(bend.atMm)} mm</Label>
          {step?.bendIndex===i&&<Dimension a={bend.point} b={bend.point.map((v,k)=>v+bend.direction[k]*5) as unknown as Vec3} label="Bend towards arrow"/>}
        </Fragment>)}</>}
      </Fragment>;
    })}
    {!preparationOnly&&step?.kind==='solder'&&focus.point&&<SolderMotion key={step.id} point={focus.point}/>}
    {!preparationOnly&&step?.kind==='flip'&&focus.point&&<Label point={focus.point}>FLIP TO SOLDER FACE</Label>}
  </FlipAssembly>;
}
