import {create} from 'zustand';

/** One transient app-wide loading registry, not persisted with a project.
 * Every operation owns a unique token so concurrent operations cannot clear
 * one another's progress or hide the indicator prematurely.
 */
export interface LoadingTask {
  id:number;
  label:string;
  current?:number;
  total?:number;
  priority:number;
  /** Blur and temporarily gate the viewport for foreground operations. */
  blocking?:boolean;
}
interface LoadingState {
  tasks:Record<number,LoadingTask>;
  put:(task:LoadingTask)=>void;
  update:(id:number,current:number,total?:number)=>void;
  label:(id:number,label:string)=>void;
  finish:(id:number)=>void;
}
export const useLoadingTasks=create<LoadingState>(set=>({
  tasks:{},
  put:task=>set(s=>({tasks:{...s.tasks,[task.id]:task}})),
  update:(id,current,total)=>set(s=>{
    const old=s.tasks[id];
    if(!old)return s;
    return {tasks:{...s.tasks,[id]:{
      ...old,current:Math.max(0,current),
      total:total??old.total,
    }}};
  }),
  label:(id,label)=>set(s=>{
    const old=s.tasks[id];
    if(!old||old.label===label)return s;
    return {tasks:{...s.tasks,[id]:{...old,label}}};
  }),
  finish:id=>set(s=>{
    if(!s.tasks[id])return s;
    const tasks={...s.tasks};
    delete tasks[id];
    return {tasks};
  }),
}));
let nextTaskId=0;
export interface LoadingSession {
  readonly id:number;
  progress:(current:number,total?:number)=>void;
  setLabel:(label:string)=>void;
  finish:()=>void;
}
export function beginLoading(label:string,options?:{
  total?:number;priority?:number;blocking?:boolean;
}):LoadingSession {
  const id=++nextTaskId;
  useLoadingTasks.getState().put({id,label,
    priority:options?.priority??0,total:options?.total,
    blocking:options?.blocking});
  let ended=false;
  return {
    id,
    progress:(current,total)=>{
      if(!ended)useLoadingTasks.getState().update(id,current,total);
    },
    setLabel:label=>{
      if(!ended)useLoadingTasks.getState().label(id,label);
    },
    finish:()=>{
      if(ended)return;
      ended=true;
      useLoadingTasks.getState().finish(id);
    },
  };
}
export function visibleLoadingTasks(tasks:Record<number,LoadingTask>):LoadingTask[] {
  return Object.values(tasks).sort((a,b)=>b.priority-a.priority||a.id-b.id);
}
