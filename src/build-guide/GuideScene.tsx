import {Fragment,useMemo} from 'react';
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
export function GuideScene({project,guide,plan,focus,step,showAll}:{project:ProjectDocument;guide:BuildGuideState;
  plan:GuidePlan;focus:GuideReference;step?:GuideSubstep;showAll:boolean}){
  const records=useModelAssets(s=>s.records),boards=assemblyBoards(project);
  const completed=new Set(guide.completed);
  const visibleWires=useMemo(()=>{
    const ids=new Set(focus.wireIds);
    for(const slide of plan.slides)for(const sub of slide.substeps)if(sub.kind==='insert'&&guide.completed.includes(sub.id))sub.wireIds.forEach(id=>ids.add(id));
    return project.wires.filter(w=>showAll||ids.has(w.id));
  },[project,focus,plan,guide.completed,showAll]);
  const wireProject=useMemo(()=>({...project,wires:[]}),[project.board,project.boardInstances,project.placements,project.kicad,project.junctions,project.netColors]);
  return <group>
    {boards.map(board=><Fragment key={board.id}>
      <mesh position={boardDot(board)}><sphereGeometry args={[.65,16,12]}/><meshBasicMaterial color="#17242d" depthTest={false}/></mesh>
      <Label point={boardDot(board)}>{board.name} · DOT · component face</Label>
    </Fragment>)}
    {(project.placements??[]).map(pl=>{
      const current=focus.componentIds.includes(pl.componentId),done=completed.has(`place:${pl.componentId}`);
      if(!showAll&&!current&&!done)return null;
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
        <group position={[x,frame.position[1],z]} rotation={[0,frame.rotationY+board.rotationQuarterTurns*Math.PI/2,0]}>
          <group scale={[1,frame.normal,1]}><group position={[-frame.anchor[0],0,-frame.anchor[1]]}>
            <ComponentGeometry footprint={g.footprint} record={record} selected={current} preview={false} showFootprint={false}/>
          </group></group>
        </group>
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
    <AutoRoutePreview project={wireProject} wires={visibleWires}/>
    {project.wires.filter(w=>focus.wireIds.includes(w.id)).map(w=>{
      const prep=prepareWire(w,guide.allowances[w.id]);
      return <Fragment key={w.id}>
        <Line points={[...w.points]} color="#f38b35" lineWidth={4} transparent opacity={.65} depthTest={false}/>
        {step&&<><Label point={w.points[0]}>Wire {project.wires.indexOf(w)+1} · MARKED END</Label>
        <Label point={w.points.at(-1)!}>Other end</Label>
        {step.kind==='bend'&&prep.bends.map((bend,i)=><Fragment key={i}>
          <mesh position={bend.point}><sphereGeometry args={[step?.bendIndex===i?.8:.45,12,8]}/><meshBasicMaterial color="#f38b35" depthTest={false}/></mesh>
          <Label point={bend.point}>{i+1} · {mm(bend.angleDeg)}° · {mm(bend.atMm)} mm</Label>
          {step?.bendIndex===i&&<Dimension a={bend.point} b={bend.point.map((v,k)=>v+bend.direction[k]*5) as unknown as Vec3} label="Bend towards arrow"/>}
        </Fragment>)}</>}
      </Fragment>;
    })}
    {focus.point&&<mesh position={focus.point}><sphereGeometry args={[.8,16,12]}/><meshBasicMaterial color="#f38b35" transparent opacity={.6} depthTest={false}/></mesh>}
  </group>;
}
