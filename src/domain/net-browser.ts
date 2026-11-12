import {type ProjectDocument} from './document';
import {electricalForProject,type ElectricalGraph} from './electrical';
import {isRoutableKiCadNet} from './kicad-nets';

export interface NetBrowserPin {
  componentId:string;
  reference:string;
  number:string;
  physical:boolean;
}
export interface NetBrowserWire {
  id:string;
  index:number;
  pins:NetBrowserPin[];
}
export interface NetBrowserItem {
  id:string;
  kind:'net'|'unassigned';
  pins:NetBrowserPin[];
  /** Physically unresolved pins retained under their actual KiCad net. */
  unconnectedPins:NetBrowserPin[];
  wires:NetBrowserWire[];
  missingPins:number;
  missingLinks:number;
}
const sorted=(a:NetBrowserPin,b:NetBrowserPin)=>
  a.reference.localeCompare(b.reference,undefined,{numeric:true})||
  a.number.localeCompare(b.number,undefined,{numeric:true});

/** One hierarchy from the same derived graph as the airwire overlay and
 * Properties. No independent "Wires" inventory and no persisted wire net ID.
 */
export function netsForBrowser(project:ProjectDocument,
  graph:ElectricalGraph=electricalForProject(project)):NetBrowserItem[]{
  const byId=new Map<string,NetBrowserItem>();
  const physical=new Map(graph.pins.map(pin=>
    [pin.componentId+'\0'+pin.padNumber,pin]));
  const connectedRoots=new Set<string>();
  const pinRoots=new Map<string,number>();
  for(const wire of project.wires){
    const root=graph.groups['wire:'+wire.id];
    if(root)connectedRoots.add(root);
  }
  // A group may also be physically connected by a shared soldered hole
  // without having a discrete wire segment. Do not mark those pins OPEN.
  for(const pin of graph.pins){
    const root=graph.groups[pin.id];
    if(!root||!pin.hole)continue;
    const key=pin.netId+'\0'+root;
    pinRoots.set(key,(pinRoots.get(key)??0)+1);
  }
  for(const source of project.kicad?.components??[]){
    for(const [number,id] of Object.entries(source.pins)){
      if(!isRoutableKiCadNet(id))continue;
      let item=byId.get(id);
      if(!item){
        item={id,kind:'net',pins:[],unconnectedPins:[],wires:[],missingPins:0,missingLinks:0};
        byId.set(id,item);
      }
      const physicalPin=physical.get(source.id+'\0'+number);
      const pin:NetBrowserPin={componentId:source.id,
        reference:source.reference,number,physical:Boolean(physicalPin)};
      item.pins.push(pin);
      if(!pin.physical)item.missingPins++;
      const root=physicalPin?graph.groups[physicalPin.id]:undefined;
      if(!root||(!connectedRoots.has(root)&&
        (pinRoots.get(id+'\0'+root)??0)<2))item.unconnectedPins.push(pin);
    }
  }
  for(const air of graph.airwires){
    const item=byId.get(air.netId);
    if(item)item.missingLinks++;
  }
  const unassigned:NetBrowserWire[]=[];
  let index=0;
  for(const wire of project.wires){
    // A solder bridge is a copper joint, not a discrete physical wire.
    if(wire.solderBridgeStart)continue;
    const wireIndex=index++;
    const net=graph.wireNets[wire.id]??null;
    const root=graph.groups['wire:'+wire.id];
    const pins=root?graph.pins.filter(pin=>
      graph.groups[pin.id]===root&&(!net||pin.netId===net)).map(pin=>({
        componentId:pin.componentId,reference:pin.reference,
        number:pin.padNumber,physical:true,
      })).sort(sorted):[];
    const entry={id:wire.id,index:wireIndex,pins};
    const item=net?byId.get(net):undefined;
    if(item)item.wires.push(entry);
    else unassigned.push(entry);
  }
  const items=[...byId.values()].sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
  for(const item of items){item.pins.sort(sorted);item.unconnectedPins.sort(sorted);}
  if(unassigned.length)items.push({
    id:'__unassigned__',kind:'unassigned',pins:[],unconnectedPins:[],
    wires:unassigned,missingPins:0,missingLinks:0,
  });
  return items;
}
