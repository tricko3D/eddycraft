import type {KiCadComponent, KiCadImport, ProjectDocument} from './document';
import {isRoutableKiCadNet} from './kicad-nets';
import {analyzeElectrical} from './electrical';

/** A source-only comparison. The editable physical assembly is never touched
 * while a proposal is prepared or reviewed. */
export type KiCadChangeKind = 'added' | 'removed' | 'modified';
export type KiCadChangeEntity = 'component' | 'pad' | 'footprint' | 'net' | 'sheet';
export interface KiCadSourceChange {
  id: string;
  entity: KiCadChangeEntity;
  kind: KiCadChangeKind;
  label: string;
  detail: string;
  /** A loss of identity/physical contact that requires manual resolution. */
  conflict?: string;
  /** Specific physical components the user can explicitly unplace to resolve. */
  affectedComponentIds?: string[];
}
export interface KiCadSourceDiff {
  changes: KiCadSourceChange[];
  conflicts: KiCadSourceChange[];
}

function mapped<T extends {id:string}>(items:readonly T[]):Map<string,T>{
  return new Map(items.map(item=>[item.id,item]));
}
function equality(a:unknown,b:unknown):boolean{
  return JSON.stringify(a)===JSON.stringify(b);
}
function sortedKeys<T>(a:Map<string,T>,b:Map<string,T>):string[]{
  return [...new Set([...a.keys(),...b.keys()])].sort();
}
function pins(component:KiCadComponent|undefined):Map<string,string>{
  return new Map(Object.entries(component?.pins??{}));
}
function netMembers(source:KiCadImport):Map<string,string[]>{
  const members=new Map<string,string[]>();
  for(const component of source.components)for(const [pad,net] of Object.entries(component.pins)){
    if(!isRoutableKiCadNet(net))continue;
    const group=members.get(net)??[];
    group.push(component.id+':'+pad);
    members.set(net,group);
  }
  for(const list of members.values())list.sort();
  return members;
}
/** Compare physical pad geometry, independent of importer's SVG sheet order. */
function footprintSignature(source:KiCadImport,id:string):string|null{
  const footprint=source.footprints?.[id];
  return footprint?JSON.stringify(footprint):null;
}
/** Stable KiCad component UUIDs, not references, are the only basis for matching.
 * A reused reference (R1) is NOT the same part after a UUID changes. */
export function compareKiCadSources(
  previous:KiCadImport, next:KiCadImport, project:ProjectDocument,
):KiCadSourceDiff{
  const changes:KiCadSourceChange[]=[];
  const placed=new Set((project.placements??[]).map(item=>item.componentId));
  const assigned=new Set(Object.keys(project.componentBoardAssignments??{}));
  const oldComponents=mapped(previous.components),newComponents=mapped(next.components);
  const duplicate=(items:KiCadComponent[])=>
    items.length!==new Set(items.map(c=>c.id)).size;
  if(duplicate(previous.components)||duplicate(next.components)){
    const change:KiCadSourceChange={
      id:'identity:duplicate',entity:'component',kind:'modified',
      label:'Ambiguous KiCad component identities',
      detail:'Two components share the same instance ID.',
      conflict:'KiCad instance UUIDs must be unique before synchronization.',
    };
    return {changes:[change],conflicts:[change]};
  }
  if(previous.sourcePath!==next.sourcePath){
    const change:KiCadSourceChange={
      id:'identity:source',entity:'component',kind:'modified',
      label:'Different KiCad source',
      detail:'The refreshed import points to a different source project.',
      conflict:'Source replacement requires an explicit relink, not synchronization.',
    };
    return {changes:[change],conflicts:[change]};
  }
  for(const id of sortedKeys(oldComponents,newComponents)){
    const old=oldComponents.get(id),current=newComponents.get(id);
    if(!old||!current){
      const removed=Boolean(old),component=old??current!;
      changes.push({
        id:'component:'+id,entity:'component',kind:removed?'removed':'added',
        label:component.reference+' ('+component.value+')',
        detail:removed?'Removed from KiCad':'Added to KiCad',
        ...(removed&&(placed.has(id)||assigned.has(id))?{
          conflict:'This component has a physical placement or board assignment. Unplacing it is an explicit, undoable choice.',
          affectedComponentIds:[id],
        }:{}),
      });
      continue;
    }
    const fields=(['reference','value','footprint','libraryId','sheetPath'] as const)
      .filter(field=>old[field]!==current[field]);
    if(fields.length){
      const unsafe=old.footprint!==current.footprint&&placed.has(id);
      changes.push({
        id:'component:'+id,entity:'component',kind:'modified',
        label:old.reference+(old.reference===current.reference?'':' → '+current.reference),
        detail:'Changed: '+fields.join(', '),
        ...(unsafe?{conflict:'A placed component changed footprint identity. Unplace it to accept the new footprint.',affectedComponentIds:[id]}:{}),
      });
    }
    const oldPins=pins(old),newPins=pins(current);
    for(const number of sortedKeys(oldPins,newPins)){
      const a=oldPins.get(number),b=newPins.get(number);
      if(a===b)continue;
      // Net reassignment does not destroy physical geometry; Phase 5 DRC
      // must re-evaluate the assembled contacts against the new netlist.
      changes.push({
        id:'pad:'+id+':'+number,entity:'pad',
        kind:a===undefined?'added':b===undefined?'removed':'modified',
        label:current.reference+' pad '+number,
        detail:(a??'Unconnected')+' → '+(b??'Unconnected'),
      });
    }
  }

  const oldFootprints=new Map(Object.entries(previous.footprints??{}));
  const newFootprints=new Map(Object.entries(next.footprints??{}));
  for(const id of sortedKeys(oldFootprints,newFootprints)){
    const a=footprintSignature(previous,id),b=footprintSignature(next,id);
    if(a===b)continue;
    const impacted=next.components.filter(c=>c.footprint===id&&placed.has(c.id))
      .concat(previous.components.filter(c=>c.footprint===id&&placed.has(c.id)));
    changes.push({
      id:'footprint:'+id,entity:'footprint',
      kind:a===null?'added':b===null?'removed':'modified',
      label:id,
      detail:'Physical footprint geometry or 3D model data changed.',
      ...(impacted.length?{
        conflict:'Placed components use this footprint. Unplace them explicitly to adopt the new geometry.',
        affectedComponentIds:[...new Set(impacted.map(c=>c.id))],
      }:{}),
    });
  }

  const oldNets=netMembers(previous),newNets=netMembers(next);
  for(const id of sortedKeys(oldNets,newNets)){
    const a=oldNets.get(id),b=newNets.get(id);
    if(equality(a,b))continue;
    changes.push({
      id:'net:'+id,entity:'net',
      kind:!a?'added':!b?'removed':'modified',
      label:id,
      detail:!a?'Net added':!b?'Net removed':'Pin membership changed',
    });
  }

  const oldSheets=mapped(previous.sheets),newSheets=mapped(next.sheets);
  for(const id of sortedKeys(oldSheets,newSheets)){
    const a=oldSheets.get(id),b=newSheets.get(id);
    if(equality(a,b))continue;
    changes.push({
      id:'sheet:'+id,entity:'sheet',
      kind:!a?'added':!b?'removed':'modified',
      label:b?.name??a!.name,
      detail:!a?'Schematic sheet added':!b?'Schematic sheet removed':
        'Schematic artwork or symbol positions changed',
    });
  }
  return {changes,conflicts:changes.filter(change=>Boolean(change.conflict))};
}

/** Source synchronization is one history entry. The editor may explicitly
 * resolve specific physical conflicts by unplacing affected components.
 * No placement or assignment is dropped unless each conflicting change was
 * acknowledged in the review UI. Physical wires are never deleted.
 */
export function applyKiCadSource(
  project:ProjectDocument,refreshed:KiCadImport,unplaceForConflicts:readonly string[]=[],
):ProjectDocument{
  if(!project.kicad)throw new Error('This project has no KiCad source.');
  const proposal=compareKiCadSources(project.kicad,refreshed,project);
  const acknowledged=new Set(unplaceForConflicts);
  if(proposal.conflicts.some(change=>
    !acknowledged.has(change.id)||!change.affectedComponentIds?.length)){
    throw new Error('Resolve '+proposal.conflicts.length+
      ' physical synchronization conflict(s) before accepting the KiCad update.');
  }
  if(unplaceForConflicts.some(id=>!proposal.conflicts.some(c=>c.id===id))){
    throw new Error('The physical conflict resolution is outdated. Check KiCad again.');
  }
  if(!proposal.changes.length)return project;
  const unplaceIds=new Set(proposal.conflicts.flatMap(c=>c.affectedComponentIds??[]));
  const assignments=Object.fromEntries(Object.entries(
    project.componentBoardAssignments??{}).filter(([id])=>!unplaceIds.has(id)));
  const updated:ProjectDocument={
    ...project,kicad:refreshed,
    ...(unplaceIds.size?{
      placements:(project.placements??[]).filter(p=>!unplaceIds.has(p.componentId)),
      componentBoardAssignments:assignments,
    }:{}),
  };
  // A physical wire can remain in the assembly after its KiCad pad-net
  // expectation disappears. Flag *only* wires previously in contact with
  // changed source pins. The wires themselves are deliberately unchanged.
  const before=analyzeElectrical(project);
  const after=analyzeElectrical(updated);
  const newlyMismatched:string[]=[];
  for(const wire of project.wires){
    const oldGroup=before.groups['wire:'+wire.id];
    if(!oldGroup)continue;
    const former=before.pins.filter(pin=>before.groups[pin.id]===oldGroup)
      .map(pin=>pin.componentId+':'+pin.padNumber+'='+pin.netId);
    if(!former.length)continue;
    const newGroup=after.groups['wire:'+wire.id];
    const current=new Set(after.pins.filter(pin=>after.groups[pin.id]===newGroup)
      .map(pin=>pin.componentId+':'+pin.padNumber+'='+pin.netId));
    if(former.some(contact=>!current.has(contact)))newlyMismatched.push(wire.id);
  }
  const mismatchIds=[...new Set([
    ...(project.sourceMismatchWireIds??[]),...newlyMismatched,
  ])].filter(id=>updated.wires.some(wire=>wire.id===id));
  if(mismatchIds.length)updated.sourceMismatchWireIds=mismatchIds;
  else delete updated.sourceMismatchWireIds;
  return updated;
}
