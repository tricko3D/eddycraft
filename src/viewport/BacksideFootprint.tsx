import { useEffect, useMemo } from 'react';
import { Line } from '@react-three/drei';
import type {ThreeEvent} from '@react-three/fiber';
import * as THREE from 'three';
import {
  type BoardDefinition, type ComponentPlacement,
  type KiCadComponent, type PhysicalFootprint,
} from '../domain/document';
import { componentFrame } from '../domain/physical-placement';
import {footprintBodyRaycast} from './footprint-picking';
import {footprintOutlineSegmentPoints} from './footprint-outline-segments';

import { buildBacksideFootprintLegend, footprintLegendLocalY,
  type BacksideFootprintLegend } from '../domain/backside-footprint';

const COLOR={
  outline:'#f4fbff',
  pad:'#e1faff',
  number:'#ffffff',
  net:'#d2f7ff',
  reference:'#fff59e',
  value:'#f3fbff',
};

/** Render the same KiCad-derived footprint art used by components placed
 * in the workspace. Place All reuses this raster, never a fake rectangle
 * or a separately approximated pad-only illustration. */
export function renderFootprintLegendCanvas(legend:BacksideFootprintLegend):HTMLCanvasElement {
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
    // A dark halo separates light silk from copper/green substrate.
    const weight=Math.max(1.15,Math.max(.12,outline.widthMm)*density*.8);
    ctx.strokeStyle='rgba(8,42,50,0.97)';
    ctx.globalAlpha=1;
    ctx.lineWidth=weight+Math.max(1.1,.06*density);
    ctx.stroke();
    ctx.strokeStyle=COLOR.outline;
    ctx.lineWidth=weight;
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
    const ringWidth=Math.max(1.3,0.13*density);
    ctx.strokeStyle='rgba(8,42,50,0.92)';ctx.globalAlpha=.96;
    ctx.lineWidth=ringWidth+Math.max(1,.06*density);
    ctx.stroke();
    ctx.strokeStyle=COLOR.pad;ctx.globalAlpha=.98;
    ctx.lineWidth=ringWidth;
    ctx.stroke();ctx.restore();
  }

  for(const label of legend.labels) {
    if(!label.text) continue;
    const [x,y]=xy(label.x,label.z);
    const fontPx=Math.max(9,label.fontMm*density);
    ctx.font=`600 ${fontPx}px Arial, Helvetica, sans-serif`;
    ctx.textAlign=label.align;
    ctx.textBaseline='middle';
    ctx.globalAlpha=1;
    ctx.lineWidth=Math.max(1.6,0.14*density);
    ctx.strokeStyle='rgba(8,42,50,0.98)';
    ctx.strokeText(label.text,x,y);
    ctx.fillStyle=COLOR[label.role];
    ctx.fillText(label.text,x,y);
  }

  return canvas;
}

function legendTexture(legend:BacksideFootprintLegend):THREE.CanvasTexture {
  const texture=new THREE.CanvasTexture(renderFootprintLegendCanvas(legend));
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.anisotropy=16;
  return texture;
}

function FootprintOutlineLines({points,selected}:{
  points:[number,number,number][];selected:boolean;
}) {
  if(!points.length) return null;
  return <>
    <Line points={points} segments color="#123442" lineWidth={3.8}
      depthTest depthWrite={false} renderOrder={4} raycast={()=>{}}/>
    <Line points={points} segments color={selected?'#00e58f':'#f6fcff'}
      lineWidth={selected?2.9:2.0}
      depthTest depthWrite={false} renderOrder={5} raycast={()=>{}}/>
  </>;
}

/** Virtual silkscreen for either or both physical board sides.
 * Solder side (opposite the mounted component) is on by default.
 * Neither overlay changes KiCad's actual footprint or intercepts Wiring. */
export function BacksideFootprint({
  board,placement,component,footprint,preview=false,
  showComponentSide=false,showSolderSide=true,selected=false,onSelect,onContextMenu,
}:{
  board:BoardDefinition;
  placement:ComponentPlacement;
  component:KiCadComponent;
  footprint:PhysicalFootprint;
  preview?:boolean;
  showComponentSide?:boolean;
  showSolderSide?:boolean;
  selected?:boolean;
  /** Picking this footprint selects its parent component, never a second object. */
  onSelect?:(additive:boolean,event:MouseEvent)=>void;
  onContextMenu?:(x:number,y:number)=>void;
}) {
  const legend=useMemo(()=>buildBacksideFootprintLegend(footprint,component),
    [footprint,component]);
  const texture=useMemo(()=>legendTexture(legend),[legend]);
  useEffect(()=>()=>texture.dispose(),[texture]);

  const frame=componentFrame(board,placement,footprint);
  // Off-board staging still has a real footprint. Draw its virtual silk at
  // the staged model pose instead of suppressing it until board placement.
  const [left,top,right,bottom]=legend.bounds;
  const centerX=(left+right)/2,centerZ=(top+bottom)/2;
  const width=right-left,height=bottom-top;
  const [pickLeft,pickTop,pickRight,pickBottom]=footprint.boundsMm;
  const pickWidth=Math.max(.35,Math.abs(pickRight-pickLeft));
  const pickHeight=Math.max(.35,Math.abs(pickBottom-pickTop));
  const pickCenterX=(pickLeft+pickRight)/2;
  const pickCenterZ=(pickTop+pickBottom)/2;
  // A plain invisible rectangle still receives raycasts through pads.
  // Filter only the pad regions. This also works for edge-touching pads.
  const pickRaycast=useMemo(()=>footprintBodyRaycast(
    footprint,pickCenterX,pickCenterZ),
    [footprint,pickCenterX,pickCenterZ]);
  const pick=(event:ThreeEvent<MouseEvent>)=>{
    event.stopPropagation();
    onSelect?.(event.nativeEvent.ctrlKey||event.nativeEvent.metaKey,event.nativeEvent);
  };
  const context=(event:ThreeEvent<MouseEvent>)=>{
    event.stopPropagation();
    event.nativeEvent.preventDefault();
    onContextMenu?.(event.nativeEvent.clientX,event.nativeEvent.clientY);
  };

  // Frame's local +Y is the physical component side. Local -Y is the
  // opposite (solder) face. The negative frame scale mirrors both surfaces
  // automatically for a component mounted on the bottom of the board.
  const componentY=footprintLegendLocalY(board.thicknessMm,'component');
  const solderY=footprintLegendLocalY(board.thicknessMm,'solder');
  const solderOutline=useMemo(()=>footprintOutlineSegmentPoints(
    legend.outlines,solderY+0.006),[legend,solderY]);
  const componentOutline=useMemo(()=>footprintOutlineSegmentPoints(
    legend.outlines,componentY+0.006),[legend,componentY]);
  const sharedMaterial=<meshBasicMaterial map={texture} transparent
    opacity={preview?0.48:0.92} depthWrite={false}
    side={THREE.DoubleSide} toneMapped={false}/>;
  return <group position={frame.position} rotation={[0,frame.rotationY,0]}
    scale={[1,frame.normal,1]}>
    <group position={[-frame.anchor[0],0,-frame.anchor[1]]}>
      {/* Screen-width contour stays readable when zoomed out over large boards.
          The source path remains the exact imported KiCad outline. All
          outlines of a face share one segments line per pass, keeping a
          footprint at two draw calls per face instead of two per outline. */}
      {showSolderSide&&<FootprintOutlineLines points={solderOutline}
        selected={selected}/>}
      {showComponentSide&&<FootprintOutlineLines points={componentOutline}
        selected={selected}/>}
      {/* Invisible footprint-body pick surfaces share the component selection.
          Custom raycasts ignore pad areas so the board hole picker remains
          reachable even when the footprint overlay itself is visible. */}
      {onSelect && ([
        ...(showComponentSide?[componentY+0.16]:[]),
        ...(showSolderSide?[solderY-0.16]:[]),
      ]).map(y=><mesh key={'pick-'+y} visible={false}
        position={[pickCenterX,y,pickCenterZ]}
        rotation={[-Math.PI/2,0,0]}
        raycast={pickRaycast}
        userData={{cadPick:{kind:'component',id:component.id}}}
        onClick={pick}
        onContextMenu={onContextMenu?context:undefined}
        onPointerOver={event=>{
          event.stopPropagation();
          document.body.style.cursor='pointer';
        }}
        onPointerOut={event=>{
          event.stopPropagation();
          if(document.body.style.cursor==='pointer')document.body.style.cursor='';
        }}>
        <planeGeometry args={[pickWidth,pickHeight]}/>
        <meshBasicMaterial transparent opacity={0} depthWrite={false}
          side={THREE.DoubleSide}/>
      </mesh>)}
      {showSolderSide && <mesh
        position={[centerX,solderY,centerZ]}
        rotation={[Math.PI/2,0,0]} renderOrder={2} raycast={()=>null}>
        <planeGeometry args={[width,height]}/>
        {sharedMaterial}
      </mesh>}
      {showComponentSide && <mesh
        position={[centerX,componentY,centerZ]}
        rotation={[-Math.PI/2,0,0]} renderOrder={2} raycast={()=>null}>
        <planeGeometry args={[width,height]}/>
        <meshBasicMaterial map={texture} transparent
          opacity={preview?0.48:0.92} depthWrite={false}
          side={THREE.DoubleSide} toneMapped={false}/>
      </mesh>}
    </group>
  </group>;
}
