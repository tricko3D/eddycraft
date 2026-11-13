import type {Vec3} from '../../domain/geometry';
import type {PhysicalWire} from '../model/wire';
import {wireVisualSpans} from './stripping';
import {terminalLeadLayout,wireArcLengths} from './terminal-leads';

type Range={start:number;end:number};

/** Standard CAD copper tips, independent of saved Strip-tool intervals. */
export function conductorSpans(wire:PhysicalWire, layout = wireArcLengths(wire.points)){
  const {lengths,total}=layout;
  const strip=Math.min(.7,total/4);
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

export function wireInsulationRanges(wire:PhysicalWire,layout=terminalLeadLayout(wire)){
  const {offsets}=layout;
  const insulated:Range[]=[];
  if(wire.construction!=='bareWire'){
    for(const span of conductorSpans(wire,layout)){
      if(span.exposed)continue;
      const a=wire.points[span.segmentIndex],b=wire.points[span.segmentIndex+1];
      const length=layout.lengths[span.segmentIndex],offset=offsets[span.segmentIndex];
      const fraction=(p:Vec3)=>length<1e-7?0:Math.max(0,Math.min(1,
        ((p[0]-a[0])*(b[0]-a[0])+
         (p[1]-a[1])*(b[1]-a[1])+
         (p[2]-a[2])*(b[2]-a[2]))/(length*length)));
      const start=Math.max(layout.insulationStart,offset+length*fraction(span.start));
      const end=Math.min(layout.insulationEnd,offset+length*fraction(span.end));
      if(end-start>1e-4)insulated.push({start,end});
    }
  }
  insulated.sort((a,b)=>a.start-b.start);
  const merged:Range[]=[];
  for(const range of insulated){
    const prev=merged.at(-1);
    if(prev&&range.start<=prev.end+1e-4)prev.end=Math.max(prev.end,range.end);
    else merged.push({...range});
  }
  return merged;
}
