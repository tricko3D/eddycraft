import type {PhysicalWire} from '../model/wire';

export function sharedWireEnds(wires:readonly PhysicalWire[]){
  const sites=new Map<string,{anchor:PhysicalWire['start'];point:PhysicalWire['points'][number];sign:number;height:number;ids:Set<string>}>();
  for(const wire of wires){
    if(wire.solderBridgeStart&&wire.points.length===2)continue;
    const ends=[{anchor:wire.start,point:wire.points[0],next:wire.points[1]}];
    if(wire.end.kind==='connected')ends.push({anchor:wire.end.anchor,point:wire.points.at(-1)!,next:wire.points.at(-2)!});
    for(const {anchor,point,next} of ends){
      if(!point||!next)continue;
      const key=[anchor.boardId,anchor.face,anchor.hole.column,anchor.hole.row].join(':');
      const height=Math.min(.65,Math.max(.25,Math.abs(next[1]-point[1])));
      const entry=sites.get(key)??{anchor,point,sign:anchor.face==='top'?1:-1,height,ids:new Set<string>()};
      entry.ids.add(wire.id);entry.height=Math.min(entry.height,height);sites.set(key,entry);
    }
  }
  return [...sites.entries()].filter(([,s])=>s.ids.size>=2).map(([key,s])=>({key,...s}));
}
