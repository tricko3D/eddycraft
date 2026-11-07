import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../document';
import {projectRayToBoard} from './board-projector';

function assembly(){
  const p=createDocument();
  const primary=assemblyBoards(p)[0];
  const other={...primary,id:'secondary',name:'Thinner board',
    definition:{...primary.definition,thicknessMm:1.2},
    positionMm:[200,0] as [number,number],rotationQuarterTurns:1 as const};
  p.boardInstances=[primary,other];
  return p;
}
describe('board-specific camera ray projection',()=>{
  it('maps a rotated, thinner board from below using its own face',()=>{
    const project=assembly();
    const hit=projectRayToBoard(project,[200,-60,0],[0,1,0],
      'board-primary');
    expect(hit).toEqual({x:0,z:0,side:'bottom',boardId:'secondary'});
  });
  it('respects each board surface and rotated local coordinates',()=>{
    const project=assembly();
    const hit=projectRayToBoard(project,[200,70,-2.54],[0,-1,0],'board-primary');
    expect(hit?.boardId).toBe('secondary');
    expect(hit?.side).toBe('top');
    expect(hit?.x).toBeCloseTo(2.54);
    expect(hit?.z).toBeCloseTo(0);
  });
  it('preserves off-board staging on the selected board plane',()=>{
    const project=assembly();
    const hit=projectRayToBoard(project,[240,70,0],[0,-1,0],'board-primary');
    expect(hit?.boardId).toBe('board-primary');
    expect(hit?.x).toBeCloseTo(240);
  });
  it('rejects parallel, backwards and nonfinite rays without throwing',()=>{
    const project=assembly();
    expect(projectRayToBoard(project,[0,70,0],[1,0,0],'board-primary')).toBeNull();
    expect(projectRayToBoard(project,[0,70,0],[0,1,0],'board-primary')).toBeNull();
    expect(projectRayToBoard(project,[0,NaN,0],[0,-1,0],'board-primary')).toBeNull();
  });
});
