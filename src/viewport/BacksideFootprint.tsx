import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  type BoardDefinition, type ComponentPlacement,
  type KiCadComponent, type PhysicalFootprint,
} from '../domain/document';
import { componentFrame } from '../domain/physical-placement';
import { isStagedOffBoard } from '../domain/placement-validation';
import { buildBacksideFootprintLegend, type BacksideFootprintLegend } from '../domain/backside-footprint';

const COLOR={
  outline:'#dae9cf',
  pad:'#b9ebc5',
  number:'#f8faf2',
  net:'#c4eee9',
  reference:'#fff0a9',
  value:'#e2f3d8',
};

function legendTexture(legend:BacksideFootprintLegend):THREE.CanvasTexture {
  const [minX,minZ,maxX,maxZ]=legend.bounds;
  const widthMm=Math.max(0.1,maxX-minX),heightMm=Math.max(0.1,maxZ-minZ);
  // Large footprints must not generate 8K textures. A single texture for
  // all labels and paths is much cheaper than a mesh for every pin number.
  const density=Math.max(1,Math.min(52,2048/Math.max(widthMm,heightMm)));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(2,Math.ceil(widthMm*density));
  canvas.height=Math.max(2,Math.ceil(heightMm*density));
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Cannot draw the opposite-face footprint legend');
  const xy=(x:number,z:number):[number,number]=>
    [(x-minX)*density,(maxZ-z)*density];
  ctx.lineCap='round';ctx.lineJoin='round';

  for(const outline of legend.outlines) {
    if(outline.points.length<2) continue;
    const [x0,y0]=xy(...outline.points[0]);
    ctx.beginPath();ctx.moveTo(x0,y0);
    for(const point of outline.points.slice(1)) {
      const [x,y]=xy(...point);ctx.lineTo(x,y);
    }
    ctx.strokeStyle=COLOR.outline;
    ctx.globalAlpha=0.88;
    ctx.lineWidth=Math.max(1.3,outline.widthMm*density);
    ctx.stroke();
  }

  // Copper pad locations remain visible on the reverse view. Draw only
  // outlines here, never opaque fills across a drilled hole.
  for(const pad of legend.pads) {
    const [x,y]=xy(pad.x,pad.z);
    ctx.save();ctx.translate(x,y);
    ctx.rotate(-pad.rotationDeg*Math.PI/180);
    ctx.beginPath();
    ctx.ellipse(0,0,Math.max(0.1,pad.rx*density),
      Math.max(0.1,pad.rz*density),0,0,Math.PI*2);
    ctx.strokeStyle=COLOR.pad;ctx.globalAlpha=0.66;
    ctx.lineWidth=Math.max(1,0.11*density);
    ctx.stroke();ctx.restore();
  }

  for(const label of legend.labels) {
    if(!label.text) continue;
    const [x,y]=xy(label.x,label.z);
    const fontPx=Math.max(6,label.fontMm*density);
    ctx.font=`${label.role==='reference'||label.role==='number'?'bold ':''}${fontPx}px Arial, Helvetica, sans-serif`;
    ctx.textAlign=label.align;
    ctx.textBaseline='middle';
    ctx.globalAlpha=label.role==='net'?0.88:0.95;
    ctx.lineWidth=Math.max(1,0.09*density);
    ctx.strokeStyle='rgba(9,62,47,0.78)';
    ctx.strokeText(label.text,x,y);
    ctx.fillStyle=COLOR[label.role];
    ctx.fillText(label.text,x,y);
  }

  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.anisotropy=4;
  return texture;
}

/** A virtual opposite-face silkscreen derived from KiCad geometry and
 * net names. Does not modify the actual imported footprint/project and is
 * transparent to raycasts, including in Wiring mode. */
export function BacksideFootprint({board,placement,component,footprint,preview=false}:{
  board:BoardDefinition;
  placement:ComponentPlacement;
  component:KiCadComponent;
  footprint:PhysicalFootprint;
  preview?:boolean;
}) {
  const legend=useMemo(()=>buildBacksideFootprintLegend(footprint,component),
    [footprint,component]);
  const texture=useMemo(()=>legendTexture(legend),[legend]);
  useEffect(()=>()=>texture.dispose(),[texture]);

  const frame=componentFrame(board,placement,footprint);
  if(isStagedOffBoard(board,placement)) return null;
  const [left,top,right,bottom]=legend.bounds;
  const centerX=(left+right)/2,centerZ=(top+bottom)/2;
  const width=right-left,height=bottom-top;

  // Local -Y is the face opposite the placed component. The frame normal
  // mirrors this for a bottom-mounted component, moving the print to top.
  // Rotation by +π/2 faces the texture towards that opposite surface.
  return <group position={frame.position} rotation={[0,frame.rotationY,0]}
    scale={[1,frame.normal,1]}>
    <group position={[-frame.anchor[0],-board.thicknessMm-0.075,-frame.anchor[1]]}>
      <mesh position={[centerX,0,centerZ]} rotation={[Math.PI/2,0,0]}
        renderOrder={2} raycast={()=>null}>
        <planeGeometry args={[width,height]}/>
        <meshBasicMaterial map={texture} transparent
          opacity={preview?0.48:0.92} depthWrite={false}
          side={THREE.DoubleSide} toneMapped={false}/>
      </mesh>
    </group>
  </group>;
}
