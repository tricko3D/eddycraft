import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {beginLoading,useLoadingTasks} from './loading-tasks';
import {cancelProjectLoad,finishProjectLoad,handOffProjectLoad,
  projectLoadAssets,projectLoadEpoch} from './project-load-lifecycle';

beforeEach(()=>useLoadingTasks.setState({tasks:{}}));
describe('document load lifecycle',()=>{
  it('holds a single task through file hydration, models and rendering',()=>{
    const document=createDocument();
    const task=beginLoading('Opening project',{priority:25,blocking:true});
    handOffProjectLoad(document,task);
    expect(projectLoadEpoch(document)).toBe(task.id);
    projectLoadAssets(document,1,3);
    expect(useLoadingTasks.getState().tasks[task.id]).toMatchObject({
      label:'Loading placed component models',current:1,total:3,
    });
    projectLoadAssets(document,3,3);
    expect(useLoadingTasks.getState().tasks[task.id].label)
      .toBe('Rendering 3D workspace');
    expect(finishProjectLoad(document)).toBe(true);
    expect(useLoadingTasks.getState().tasks[task.id]).toBeUndefined();
  });
  it('cannot finish a new open from stale render callbacks',()=>{
    const old=createDocument(),newer=createDocument();
    const first=beginLoading('Opening A',{blocking:true});
    const second=beginLoading('Opening B',{blocking:true});
    handOffProjectLoad(old,first);
    handOffProjectLoad(newer,second);
    expect(useLoadingTasks.getState().tasks[first.id]).toBeUndefined();
    expect(finishProjectLoad(old)).toBe(false);
    expect(projectLoadEpoch(newer)).toBe(second.id);
    cancelProjectLoad(second);
    expect(projectLoadEpoch(newer)).toBe(0);
    expect(useLoadingTasks.getState().tasks[second.id]).toBeUndefined();
  });
});
