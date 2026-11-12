import {afterEach,describe,it,expect} from 'vitest';
import {useEditor} from './store';
import {guideFixture} from '../domain/build-guide/fixture';
import {newGuide,designSnapshot} from '../domain/build-guide/plan';
afterEach(()=>useEditor.getState().setDocument(guideFixture()));
describe('physical build edit protection',()=>{
  it('blocks a geometry edit until acknowledged and retains the original build reference',()=>{
    const p=guideFixture();p.buildGuide={...newGuide(p),started:true};useEditor.getState().setDocument(p);
    useEditor.getState().clearAllWires();expect(useEditor.getState().document.wires).toHaveLength(2);expect(useEditor.getState().buildEditWarning).toBe(true);
    useEditor.getState().resolveBuildEdit(false);expect(useEditor.getState().document.wires).toHaveLength(2);
    useEditor.getState().clearAllWires();useEditor.getState().resolveBuildEdit(true);
    expect(useEditor.getState().document.wires).toHaveLength(0);expect(useEditor.getState().document.buildGuide!.baseline).toBe(designSnapshot(p));
  });
  it('keeps guide mode read-only and persists completion outside edit history',()=>{
    const p=guideFixture();useEditor.getState().setDocument(p);useEditor.getState().setBuildGuideMode(true);
    useEditor.getState().clearAllWires();expect(useEditor.getState().document.wires).toHaveLength(2);
    const guide={...newGuide(p),completed:['dot:board-primary']};useEditor.getState().updateBuildGuide(guide);
    expect(useEditor.getState().document.buildGuide?.completed).toEqual(guide.completed);expect(useEditor.getState().history).toHaveLength(0);
  });
  it('preserves the build record through edit history and resets transient mode on project load',()=>{
    const p=guideFixture();useEditor.getState().setDocument(p);useEditor.getState().clearAllWires();
    useEditor.getState().updateBuildGuide({...newGuide(useEditor.getState().document),started:true});
    useEditor.getState().undo();expect(useEditor.getState().buildEditWarning).toBe(true);
    useEditor.getState().resolveBuildEdit(true);expect(useEditor.getState().document.buildGuide?.started).toBe(true);
    useEditor.getState().setBuildGuideMode(true);useEditor.getState().setDocument(guideFixture());expect(useEditor.getState().buildGuideMode).toBe(false);
  });
});
