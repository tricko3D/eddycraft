import {useEffect, useMemo, useRef} from 'react';
import {Line} from '@react-three/drei';
import {useFrame} from '@react-three/fiber';
import {CanvasTexture, SRGBColorSpace, Vector3, type Sprite} from 'three';
import type {BoardHole, BoardInstance} from '../domain/document';
import {add, scaled, subtract, type Vec3} from '../domain/geometry';
import {placementDimensions, type PlacementOutline} from '../domain/build-guide/placement-dimensions';

const labelInk = '#fff1ac';
const lineInk = '#000000';
const tuple = (point: Vec3): [number, number, number] => [...point];

function DimensionLabel({label, position, compact}: {label:string; position:Vec3; compact?:boolean}) {
  const sprite = useRef<Sprite>(null);
  const worldPosition = useMemo(() => new Vector3(), []);
  useFrame(({camera, size}) => {
    if (!compact || !sprite.current || !size.height) return;
    sprite.current.getWorldPosition(worldPosition).applyMatrix4(camera.matrixWorldInverse);
    const depth = camera.type === 'PerspectiveCamera' ? Math.max(0.01, -worldPosition.z) : 1;
    const height = 2 * depth / camera.projectionMatrix.elements[5];
    // Keep the backing around 20 CSS pixels high as the builder zooms.
    const labelHeight = height * 28 / size.height;
    sprite.current.scale.set(labelHeight * 512 / 80, labelHeight, 1);
  });
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.font = '600 34px system-ui';
    const width = Math.min(512, ctx.measureText(label).width + 24);
    ctx.fillStyle = '#16212a';
    ctx.fillRect((512-width)/2, 12, width, 56);
    ctx.fillStyle = labelInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 40, 488);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    return map;
  }, [label]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture && <sprite ref={sprite} position={tuple(position)} scale={compact ? [1,1,1] : [34,5.3,1]} renderOrder={24} raycast={()=>null}>
    <spriteMaterial map={texture} transparent depthTest={false} depthWrite={false} toneMapped={false}/>
  </sprite>;
}

export function PlacementDimensions({board,target,bottom,pinLabel,edgePins,nearestEdges,compactLabels}: {
  board: BoardInstance; target: BoardHole | PlacementOutline; bottom?: boolean; pinLabel?: string;
  nearestEdges?: boolean;
  compactLabels?: boolean;
  edgePins?: Parameters<typeof placementDimensions>[3];
}) {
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
    {layout.target && label && <DimensionLabel label={label} position={add(layout.target,[0,0,4])}/>}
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
        <DimensionLabel compact={compactLabels} label={`${Number(mm.toFixed(2))} mm${gap<0?' overhang':''}${pitches===undefined?'':` · ${pitches} ${pitches===1?'hole spacing':'hole spacings'}`}`}
          position={compactLabels ? add(from,scaled(subtract(to,from),0.25)) :
            add(scaled(add(from,to),0.5),axis==='x'?[0,0,-3]:[4,0,0])}/>
      </group>;
    })}
  </group>;
}
