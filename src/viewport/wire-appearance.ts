import type {PhysicalWire} from '../wiring/model/wire';
import {wireVisualSpans} from '../wiring/engine/stripping';

/** Display-only end stripping; saved insulation and electrical geometry stay intact. */
export function conductorSpans(wire:PhysicalWire){
  const lengths=wire.points.slice(1).map((p,i)=>Math.hypot(...p.map((v,k)=>v-wire.points[i][k])));
  const total=lengths.reduce((a,b)=>a+b,0),strip=Math.min(.7,total/4);
  const intervals=[...(wire.exposedIntervals??[])];let offset=0;
  lengths.forEach((length,segmentIndex)=>{
    if(length>1e-6){
      const head=Math.min(length,strip-offset);
      if(head>0)intervals.push({segmentIndex,startT:0,endT:head/length});
      const tail=Math.max(0,total-strip-offset);
      if(tail<length)intervals.push({segmentIndex,startT:tail/length,endT:1});
    }
    offset+=length;
  });
  return wireVisualSpans({...wire,exposedIntervals:intervals});
}
export function sharedWireEnds(wires:readonly PhysicalWire[]){
  const sites=new Map<string,{point:PhysicalWire['points'][number];sign:number;height:number;ids:Set<string>}>();
  for(const wire of wires){
    if(wire.solderBridgeStart&&wire.points.length===2)continue;
    const ends=[{anchor:wire.start,point:wire.points[0],next:wire.points[1]}];
    if(wire.end.kind==='connected')ends.push({anchor:wire.end.anchor,point:wire.points.at(-1)!,next:wire.points.at(-2)!});
    for(const {anchor,point,next} of ends){
      if(!point||!next)continue;
      const key=[anchor.boardId,anchor.face,anchor.hole.column,anchor.hole.row].join(':');
      const height=Math.min(.65,Math.max(.25,Math.abs(next[1]-point[1])));
      const entry=sites.get(key)??{point,sign:anchor.face==='top'?1:-1,height,ids:new Set<string>()};
      entry.ids.add(wire.id);entry.height=Math.min(entry.height,height);sites.set(key,entry);
    }
  }
  return [...sites.entries()].filter(([,s])=>s.ids.size>=2).map(([key,s])=>({key,...s}));
}
