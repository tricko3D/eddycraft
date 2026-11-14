import {useEffect, useMemo, useRef} from 'react';
import {Line} from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import {BufferGeometry, CanvasTexture, Line as LeaderLine, LineBasicMaterial, SRGBColorSpace, Vector3, type Sprite} from 'three';
import {layoutDimensionLabels} from './dimension-label-layout';
import type {BoardHole, BoardInstance} from '../domain/document';
import {add, scaled, subtract, type Vec3} from '../domain/geometry';
import {placementDimensions, type PlacementOutline} from '../domain/build-guide/placement-dimensions';

const labelInk = '#fff1ac';
const lineInk = '#000000';
const tuple = (point: Vec3): [number, number, number] => [...point];

interface LabelEntry {sprite:Sprite; anchor:Vector3; width:number; height:number; leader:LeaderLine}
type LabelRegistry = Map<string,LabelEntry>;

function DimensionLabel({id,label,position,registry}: {
  id:string; label:string; position:Vec3; registry:LabelRegistry;
}) {
  const sprite = useRef<Sprite>(null);
  const artwork = useMemo(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.font = '500 24px system-ui';
    const width = Math.ceil(ctx.measureText(label).width + 16);
    canvas.width = width;
    canvas.height = 36;
    ctx.font = '500 24px system-ui';
    ctx.fillStyle = '#16212a';
    ctx.fillRect(0,0,width,36);
    ctx.fillStyle = labelInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label,width/2,18);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return {map,width:width/2,height:18};
  }, [label]);
  const leader = useMemo(()=>new LeaderLine(
    new BufferGeometry().setFromPoints([new Vector3(),new Vector3()]),
    new LineBasicMaterial({color:lineInk,depthTest:false,depthWrite:false})),[]);
  useEffect(() => {
    if(!artwork || !sprite.current) return;
    registry.set(id,{sprite:sprite.current,anchor:new Vector3(...position),
      width:artwork.width,height:artwork.height,leader});
    return ()=>{registry.delete(id);};
  },[id,artwork,registry,position[0],position[1],position[2],leader]);
  useEffect(() => () => artwork?.map.dispose(), [artwork]);
  useEffect(() => () => {leader.geometry.dispose();leader.material.dispose();}, [leader]);
  return artwork && <>
    <sprite ref={sprite} position={tuple(position)} renderOrder={24} raycast={()=>null}>
      <spriteMaterial map={artwork.map} transparent depthTest={false} depthWrite={false} toneMapped={false}/>
    </sprite>
    <primitive object={leader} renderOrder={23} raycast={()=>null}/>
  </>;
}

export function PlacementDimensions({board,target,bottom,pinLabel,edgePins,nearestEdges,compactLabels}: {
  board: BoardInstance; target: BoardHole | PlacementOutline; bottom?: boolean; pinLabel?: string;
  nearestEdges?: boolean;
  compactLabels?: boolean;
  edgePins?: Parameters<typeof placementDimensions>[3];
}) {
  const registry = useMemo<LabelRegistry>(()=>new Map(),[]);
  useFrame(({camera,size})=>{
    if(!size.height || !size.width) return;
    const entries=[...registry.values()];
    const anchors=entries.map(entry=>entry.sprite.parent!.localToWorld(entry.anchor.clone()));
    const projected=anchors.map(point=>point.clone().project(camera));
    const labels=layoutDimensionLabels(entries.map((entry,index)=>({
      x:(projected[index].x+1)*size.width/2,
      y:(1-projected[index].y)*size.height/2,
      width:entry.width,height:entry.height,
    })),size.width,size.height);
    entries.forEach((entry,index)=>{
      const {sprite,leader}=entry;
      // Fixed 12px type / 18px backing for every placement and pin label,
      // in perspective and orthographic views, independent of zoom.
      const depth=camera.type==='PerspectiveCamera'
        ? Math.max(0.01,-anchors[index].clone().applyMatrix4(camera.matrixWorldInverse).z) : 1;
      const perPixel=2*depth/camera.projectionMatrix.elements[5]/size.height;
      sprite.scale.set(entry.width*perPixel,entry.height*perPixel,1);
      const label=labels[index];
      const world=new Vector3(label.x/size.width*2-1,1-label.y/size.height*2,projected[index].z).unproject(camera);
      sprite.position.copy(sprite.parent!.worldToLocal(world));
      sprite.visible=projected[index].z>=-1 && projected[index].z<=1;
      leader.visible=sprite.visible && sprite.position.distanceTo(entry.anchor)>perPixel*5;
      const vertices=leader.geometry.getAttribute('position');
      vertices.setXYZ(0,...entry.anchor.toArray());
      vertices.setXYZ(1,...sprite.position.toArray());
      vertices.needsUpdate=true;
      leader.geometry.computeBoundingSphere();
    });
  });
  const layout = placementDimensions(board,target,bottom,edgePins,nearestEdges);
  const label = layout.padNumber ? `Pin ${layout.padNumber}` : pinLabel;
  const stroke = (points: Vec3[]) => <Line points={points.map(tuple)} color={lineInk}
    lineWidth={1.35} depthTest={false} depthWrite={false} renderOrder={23} raycast={()=>null}/>;
  return <group position={[board.positionMm[0],0,board.positionMm[1]]}
    rotation={[0,board.rotationQuarterTurns*Math.PI/2,0]}>
    {layout.target && <mesh position={tuple(layout.target)} rotation={[-Math.PI/2,0,0]} renderOrder={22} raycast={()=>null}>
      <ringGeometry args={[0.68,0.96,24]}/>
      <meshBasicMaterial color={lineInk} side={2} depthTest={false} depthWrite={false}/>
    </mesh>}
    {layout.target && label && <DimensionLabel id="pin" registry={registry} label={label} position={add(layout.target,[0,0,4])}/>}
    {layout.axes.map(({axis,from,to,mm,gap,pitches})=>{
      const direction=scaled(subtract(to,from),1/mm);
      const size=Math.min(2,mm/4);
      const perpendicular:Vec3=[direction[2]*size*0.42,0,-direction[0]*size*0.42];
      const startWing=add(from,scaled(direction,size)), endWing=add(to,scaled(direction,-size));
      return <group key={axis}>
        {stroke([subtract(from,scaled(perpendicular,1.5)),add(from,scaled(perpendicular,1.5))])}
        {stroke([from,to])}
        {stroke([add(startWing,perpendicular),from,subtract(startWing,perpendicular)])}
        {stroke([add(endWing,perpendicular),to,subtract(endWing,perpendicular)])}
        <DimensionLabel id={axis} registry={registry} label={`${Number(mm.toFixed(2))} mm${gap<0?' overhang':''}${pitches===undefined?'':` · ${pitches} ${pitches===1?'hole spacing':'hole spacings'}`}`}
          position={compactLabels ? add(from,scaled(subtract(to,from),0.25)) :
            add(scaled(add(from,to),0.5),axis==='x'?[0,0,-3]:[4,0,0])}/>
      </group>;
    })}
  </group>;
}

