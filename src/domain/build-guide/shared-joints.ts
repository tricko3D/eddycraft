import type {BuildPlan} from './planner';
import {buildJointKey} from './source';

export function sharedBuildJoints(plan: BuildPlan) {
  const components = new Map(plan.source.components.map(part=>[part.placement.componentId,part]));
  const wires = new Map(plan.source.wires.map(part=>[part.wire.id,part]));
  const tasks = new Map(plan.tasks.map(task=>[task.id,task]));
  const boards = new Map(plan.source.boards.map(board=>[board.id,board.name]));
  const componentInstalls = new Map<string,string>();
  const wireInstalls = new Map<string,string>();
  const twists = new Map<string,string>();
  const finishByJoint = new Map<string,{id:string; taskId:string; index:number; label:string}>();

  plan.operations.forEach((operation,index)=>{
    const {id,kind,componentId,wireIds,jointKey,taskId}=operation;
    if (kind==='install-component' && componentId) componentInstalls.set(componentId,id);
    if (kind==='install-wires') for(const wireId of wireIds ?? []) wireInstalls.set(wireId,id);
    if (kind==='twist' && jointKey) twists.set(jointKey,id);
    const step={id,taskId,index,label:kind==='make-bridge'?'Make bridge':'Solder'};
    if (kind==='solder' && jointKey) finishByJoint.set(jointKey,step);
    if (kind==='make-bridge') {
      const bridge=wires.get(wireIds?.[0] ?? '');
      for(const site of [bridge?.bridgeStart,bridge?.end]) {
        if (!site?.located || finishByJoint.get(site.faceKey)?.label==='Solder') continue;
        finishByJoint.set(site.faceKey,step);
      }
    }
  });

  return [...plan.source.contactsByHole.values()].flatMap(contacts=>{
    const {boardId,hole}=contacts[0];
    const key=buildJointKey(boardId,hole,'bottom');
    const finish=finishByJoint.get(key);
    const sourceKeys=new Set<string>();
    const requirements=new Map<string,{label:string; operationId?:string}>();
    let bridgeContacts=0;
    for (const contact of contacts) {
      if (contact.kind==='pin') {
        const part=components.get(contact.componentId);
        if (!part || part.placement.side!=='top') continue;
        sourceKeys.add(part.key);
        const lead=part.leads.find(item=>item.padIndex===contact.padIndex);
        requirements.set(lead?.key ?? part.key,{
          label:lead ? `${lead.reference} pin ${lead.padNumber}` : part.component?.reference ?? contact.componentId,
          operationId:componentInstalls.get(contact.componentId),
        });
        continue;
      }

      if (contact.kind==='wire' ? contact.face!=='bottom' : !contact.faces.includes('bottom')) continue;
      const part=wires.get(contact.wireId);
      if (!part) continue;
      sourceKeys.add(part.key);
      if (part.wire.solderBridgeStart && !wireInstalls.has(contact.wireId)) {
        bridgeContacts++;
        continue;
      }
      requirements.set(part.key,{
        label:contact.kind==='wire'
          ? `Wire end: ${part.start.displayLabel} → ${part.end?.displayLabel ?? 'open end'}`
          : `Wire at tap: ${part.start.displayLabel} → ${part.end?.displayLabel ?? 'open end'}`,
        operationId:wireInstalls.get(contact.wireId),
      });
    }
    if (requirements.size+bridgeContacts<2) return [];
    const twist=twists.get(key);
    if (twist) requirements.set(twist,{label:'Twist the shared wire ends',operationId:twist});
    return [{
      key, sourceKeys,
      location:`${boards.get(boardId) ?? boardId}, hole ${hole.column+1}, ${hole.row+1}`,
      requirements:[...requirements.values()],
      finish:finish && {...finish,taskLabel:tasks.get(finish.taskId)?.label ?? finish.label},
    }];
  });
}
