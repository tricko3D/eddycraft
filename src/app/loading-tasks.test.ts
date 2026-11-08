import {beforeEach,describe,expect,it} from 'vitest';
import {beginLoading,useLoadingTasks,visibleLoadingTasks} from './loading-tasks';
beforeEach(()=>useLoadingTasks.setState({tasks:{}}));
describe('shared loading feedback',()=>{
  it('keeps concurrent tasks visible until each owner finishes',()=>{
    const importTask=beginLoading('Importing KiCad',{priority:10});
    const models=beginLoading('Preparing models',{priority:5,total:4});
    models.progress(2);
    let tasks=visibleLoadingTasks(useLoadingTasks.getState().tasks);
    expect(tasks.map(t=>t.label)).toEqual(['Importing KiCad','Preparing models']);
    expect(tasks[1].current).toBe(2);
    expect(tasks[1].total).toBe(4);
    importTask.finish();
    expect(visibleLoadingTasks(useLoadingTasks.getState().tasks))
      .toHaveLength(1);
    models.finish();
    models.finish();
    expect(visibleLoadingTasks(useLoadingTasks.getState().tasks))
      .toHaveLength(0);
  });
  it('ignores stale asynchronous progress after a task has finished',()=>{
    const op=beginLoading('Old model');
    op.finish();
    op.progress(50,60);
    const next=beginLoading('New model');
    expect(visibleLoadingTasks(useLoadingTasks.getState().tasks))
      .toEqual([{id:next.id,label:'New model',priority:0}]);
    next.finish();
  });
});
