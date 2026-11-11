import type {ExposedWireInterval,PhysicalWire} from '../model/wire';

/** Integer/finite/bounded stripping coordinates are mandatory for loaded files. */
const clamp=(t:number)=>Number.isFinite(t)?Math.max(0,Math.min(1,t)):0;
function merge(intervals:ExposedWireInterval[]):ExposedWireInterval[]{
  const sorted=intervals.filter(i=>
    Number.isInteger(i.segmentIndex)&&i.segmentIndex>=0&&
    Number.isFinite(i.startT)&&Number.isFinite(i.endT))
    .map(i=>({...i,startT:clamp(i.startT),endT:clamp(i.endT)}))
    .filter(i=>i.endT-i.startT>1e-5)
    .sort((a,b)=>a.segmentIndex-b.segmentIndex||a.startT-b.startT);
  const result:ExposedWireInterval[]=[];
  for(const next of sorted){
    const last=result.at(-1);
    if(last&&last.segmentIndex===next.segmentIndex&&next.startT<=last.endT+1e-5)
      last.endT=Math.max(last.endT,next.endT);
    else result.push({...next});
  }
  return result;
}
export function exposedSegments(wire:PhysicalWire):ExposedWireInterval[]{
  const count=Math.max(0,wire.points.length-1);
  if(wire.construction==='bareWire')
    return Array.from({length:count},(_,segmentIndex)=>({
      segmentIndex,startT:0,endT:1,
    }));
  return merge((wire.exposedIntervals??[]).filter(i=>i.segmentIndex<count));
}
/** Toggling a complete or bounded span is reversible and never changes geometry. */
export function toggleExposedSpan(wire:PhysicalWire,segmentIndex:number,
  startT=0,endT=1):PhysicalWire{
  if(!Number.isInteger(segmentIndex)||segmentIndex<0||
    segmentIndex>=wire.points.length-1)return wire;
  const a=clamp(Math.min(startT,endT)),b=clamp(Math.max(startT,endT));
  if(b-a<1e-4)return wire;
  const all=exposedSegments(wire);
  const current=all.filter(i=>i.segmentIndex===segmentIndex);
  let cursor=a;
  for(const i of current){
    if(i.endT<=cursor)continue;
    if(i.startT>cursor+1e-5)break;
    cursor=Math.max(cursor,i.endT);
  }
  const covered=cursor>=b-1e-5;
  const untouched=all.filter(i=>i.segmentIndex!==segmentIndex);
  const updated=covered?current.flatMap(i=>{
    if(i.endT<=a||i.startT>=b)return [i];
    const pieces:ExposedWireInterval[]=[];
    if(i.startT<a)pieces.push({...i,endT:a});
    if(i.endT>b)pieces.push({...i,startT:b});
    return pieces;
  }):[...current,{segmentIndex,startT:a,endT:b}];
  return {...wire,construction:'insulated',
    exposedIntervals:merge([...untouched,...updated])};
}
