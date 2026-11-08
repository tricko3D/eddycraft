import {type ProjectDocument} from './document';
import {electricalForProject,type ElectricalGraph} from './electrical';
import {isRoutableKiCadNet} from './kicad-nets';

export interface NetBrowserPin {
  componentId:string;
  reference:string;
  number:string;
  physical:boolean;
}
export interface NetBrowserItem {
  id:string;
  pins:NetBrowserPin[];
  missingPins:number;
  missingLinks:number;
}

/** Include every named KiCad net, even if no component is placed yet.
 * Physical completion is derived from the same graph as the airwire overlay. */
export function netsForBrowser(project:ProjectDocument,
  graph:ElectricalGraph=electricalForProject(project)):NetBrowserItem[]{
  const byId=new Map<string,NetBrowserItem>();
  const physicallyResolved=new Set(graph.pins.map(pin=>
    pin.componentId+'\0'+pin.padNumber));
  for(const source of project.kicad?.components??[]){
    for(const [number,id] of Object.entries(source.pins)){
      if(!isRoutableKiCadNet(id))continue;
      let item=byId.get(id);
      if(!item){
        item={id,pins:[],missingPins:0,missingLinks:0};
        byId.set(id,item);
      }
      const physical=physicallyResolved.has(source.id+'\0'+number);
      item.pins.push({componentId:source.id,reference:source.reference,
        number,physical});
      if(!physical)item.missingPins++;
    }
  }
  for(const air of graph.airwires){
    const item=byId.get(air.netId);
    if(item)item.missingLinks++;
  }
  const items=[...byId.values()];
  for(const item of items)item.pins.sort((a,b)=>
    a.reference.localeCompare(b.reference,undefined,{numeric:true})||
    a.number.localeCompare(b.number,undefined,{numeric:true}));
  return items.sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
}
