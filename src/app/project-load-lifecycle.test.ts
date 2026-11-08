import {beforeEach,describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {beginLoading,useLoadingTasks} from './loading-tasks';
import {cancelProjectLoad,finishProjectLoad,handOffProjectLoad,
  placedModelReadiness,projectLoadAssets,projectLoadEpoch} from './project-load-lifecycle';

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
  it('waits for every unique placed footprint but not unrelated background models',()=>{
    const document=createDocument();
    document.kicad={
      sourcePath:'test.kicad_pro',schematicPath:'test.kicad_sch',cliVersion:'10',
      netCount:0,sheets:[],components:[
        {id:'U1',reference:'U1',value:'A',footprint:'Foot:A',libraryId:'',sheetPath:'',pins:{}},
        {id:'U2',reference:'U2',value:'B',footprint:'Foot:B',libraryId:'',sheetPath:'',pins:{}},
        {id:'U3',reference:'U3',value:'C',footprint:'Foot:Unused',libraryId:'',sheetPath:'',pins:{}},
      ],
    };
    document.placements=[
      {componentId:'U1',anchorHole:{column:1,row:1},rotationQuarterTurns:0,side:'top'},
      {componentId:'U2',anchorHole:{column:2,row:2},rotationQuarterTurns:0,side:'top'},
    ];
    expect(placedModelReadiness(document,{'Foot:A':{status:'ready'}}))
      .toEqual({done:1,total:2});
    expect(placedModelReadiness(document,{'Foot:A':{status:'ready'},
      'Foot:B':{status:'failed'}})).toEqual({done:2,total:2});
    // A missing unrelated component model never gates an existing document.
    expect(placedModelReadiness(document,{'Foot:A':{status:'ready'},
      'Foot:B':{status:'missing'}})).toEqual({done:2,total:2});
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
