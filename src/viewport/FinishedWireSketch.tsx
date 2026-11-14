import {Vector3} from 'three';
import {useMemo, useRef, useState} from 'react';
import {wirePreparationFrame, type deriveWirePreparation, type finishedWireDimensions} from '../domain/build-guide/wire-preparation';
import type {Vec3} from '../domain/geometry';

type Point = [number,number];
const mm=(value:number)=>`${Number(value.toFixed(2))} mm`;
const pointList=(points:Point[])=>points.map(point=>point.join(',')).join(' ');

export function FinishedWireSketch({preparation,dimensions}:{
  preparation:ReturnType<typeof deriveWirePreparation>;
  dimensions:ReturnType<typeof finishedWireDimensions>;
}) {
  const [rotation,setRotation]=useState({yaw:0,pitch:0});
  const drag=useRef<{pointerId:number;x:number;y:number}|null>(null);
  const rotate=(dx:number,dy:number)=>setRotation(previous=>({
    yaw:previous.yaw+dx*0.01,
    pitch:Math.max(-Math.PI/2,Math.min(Math.PI/2,previous.pitch+dy*0.01)),
  }));
  const sketch=useMemo(()=>{
    const frame=wirePreparationFrame(preparation,'finished',1);
    // Normal to the dominant bend plane, with an oblique view for spatial routes.
    const bend=preparation.bends.find(turn=>!turn.terminal && turn.axis);
    const normal=new Vector3(...(bend?.axis ?? [0,1,0]));
    if (normal.y<0 || (normal.y===0 && normal.z<0)) normal.negate();
    if (preparation.bends.some(turn=>!turn.terminal && turn.axis &&
      Math.abs(normal.dot(new Vector3(...turn.axis)))<0.99)) normal.set(0.35,1,0.65).normalize();
    const first=new Vector3(...frame.points[dimensions[0]?.vertex ?? 1]);
    const x=first.addScaledVector(normal,-first.dot(normal)).normalize();
    if (x.lengthSq()<0.1) {
      if (Math.abs(normal.x)<0.9) x.set(1,0,0);
      else x.set(0,0,1);
      x.addScaledVector(normal,-x.dot(normal)).normalize();
    }
    const y=new Vector3().crossVectors(normal,x).normalize();
    x.applyAxisAngle(y,rotation.yaw);
    y.applyAxisAngle(x,rotation.pitch);
    const raw=(point:Vec3):Point=>{
      const v=new Vector3(...point);
      return [v.dot(x),-v.dot(y)];
    };
    const points=frame.points.map(raw);
    const bounds=(axis:0|1)=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))];
    const [left,right]=bounds(0),[top,bottom]=bounds(1);
    const scale=Math.min(650/Math.max(1,right-left),365/Math.max(1,bottom-top));
    const project=(point:Vec3):Point=>{
      const [u,v]=raw(point);
      return [480+(u-(left+right)/2)*scale,300+(v-(top+bottom)/2)*scale];
    };
    const labels:{x:number;y:number;width:number}[]=[];
    const place=(point:Point,width:number,normal:Point):Point=>{
      const overlaps=(x:number,y:number)=>labels.some(label=>
        Math.abs(x-label.x)<(width+label.width)/2+8 && Math.abs(y-label.y)<22);
      for (const offset of [0,22,-22,44,-44,66,-66,88,-88]) {
        const x=Math.max(width/2+14,Math.min(946-width/2,point[0]+normal[0]*offset));
        const y=Math.max(20,Math.min(580,point[1]+normal[1]*offset));
        if (!overlaps(x,y)) {labels.push({x,y,width});return [x,y];}
      }
      return point;
    };
    const linear=dimensions.map((dimension,index)=>{
      const start=project(dimension.path[0]),end=project(dimension.path.at(-1)!);
      const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
      const side=index%2===0?1:-1;
      const offset:Point=length>0.1?[-dy/length*side,dx/length*side]:[0,side];
      const distance=length<28 ? 49 : 30;
      const from:Point=[start[0]+offset[0]*distance,start[1]+offset[1]*distance];
      const to:Point=[end[0]+offset[0]*distance,end[1]+offset[1]*distance];
      const center:Point=[(from[0]+to[0])/2+offset[0]*12,(from[1]+to[1])/2+offset[1]*12];
      const label=mm(dimension.lengthMm);
      const text=place(center,label.length*8,offset);
      return {start,end,from,to,text,label};
    });
    const angular=dimensions.flatMap(dimension=>{
      if (dimension.angleDeg===null) return [];
      const i=dimension.vertex;
      const point=new Vector3(...frame.points[i]);
      const incoming=point.clone().sub(new Vector3(...frame.points[i-1])).normalize();
      const outgoing=new Vector3(...frame.points[i+1]).sub(point).normalize();
      const axis=new Vector3().crossVectors(incoming,outgoing).normalize();
      const angle=dimension.angleDeg*Math.PI/180;
      const radius=22/scale;
      const arc=Array.from({length:17},(_,index)=>{
        const ray=incoming.clone().applyAxisAngle(axis,angle*index/16).multiplyScalar(radius).add(point);
        return project([ray.x,ray.y,ray.z]);
      });
      const pivot=project(frame.points[i]);
      const mid=arc[8];
      const length=Math.hypot(mid[0]-pivot[0],mid[1]-pivot[1])||1;
      const offset:Point=[(mid[0]-pivot[0])/length,(mid[1]-pivot[1])/length];
      const label=`${Number(dimension.angleDeg.toFixed(1))}°`;
      const text=place([mid[0]+offset[0]*13,mid[1]+offset[1]*13],label.length*8,offset);
      return [{arc,pivot,text,label}];
    });
    return {wire:frame.points.map(project),linear,angular,mark:frame.markMm===null?null:project(frame.pointAt(frame.markMm))};
  },[preparation,dimensions,rotation]);
  return <svg className="finished-wire-sketch" viewBox="0 0 960 600" role="img" tabIndex={0}
    aria-label="Finished wire sketch with dimensions. Drag or use arrow keys to rotate."
    onPointerDown={event=>{
      if (event.button!==0 || drag.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current={pointerId:event.pointerId,x:event.clientX,y:event.clientY};
    }}
    onPointerMove={event=>{
      const previous=drag.current;
      if (!previous || previous.pointerId!==event.pointerId) return;
      rotate(event.clientX-previous.x,event.clientY-previous.y);
      drag.current={pointerId:event.pointerId,x:event.clientX,y:event.clientY};
    }}
    onLostPointerCapture={event=>{
      if (drag.current?.pointerId===event.pointerId) drag.current=null;
    }}
    onKeyDown={event=>{
      const directions:Record<string,Point>={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]};
      const direction=directions[event.key];
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      rotate(...direction);
    }}>
    <defs><marker id="wire-sketch-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7"
      markerHeight="7" orient="auto-start-reverse"><path d="M0 1L8 4L0 7Z" fill="currentColor"/></marker></defs>
    <polyline className="wire-sketch-profile" points={pointList(sketch.wire)}/>
    {sketch.mark && <circle className="wire-sketch-mark" cx={sketch.mark[0]} cy={sketch.mark[1]} r="3"/>}
    {sketch.linear.map(({start,end,from,to,text,label},index)=><g key={index}>
      <polyline points={pointList([start,from])}/><polyline points={pointList([end,to])}/>
      <polyline points={pointList([from,to])} markerStart="url(#wire-sketch-arrow)" markerEnd="url(#wire-sketch-arrow)"/>
      <text x={text[0]} y={text[1]}>{label}</text>
    </g>)}
    {sketch.angular.map(({arc,pivot,text,label},index)=><g key={index}>
      <polyline points={pointList([pivot,arc[0]])}/><polyline points={pointList([pivot,arc.at(-1)!])}/>
      <polyline points={pointList(arc)} markerStart="url(#wire-sketch-arrow)" markerEnd="url(#wire-sketch-arrow)"/>
      <text x={text[0]} y={text[1]}>{label}</text>
    </g>)}
  </svg>;
}
