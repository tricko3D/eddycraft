import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition,type ComponentPlacement} from './document';
import {createAdditionalBoard,rotateBoardVector} from './board-assembly';
import {PERFBOARD_PRESETS} from './perfboard-library';
import {
  boardAtWorldXZ,boardToWorldXZ,worldToBoardXZ,
  componentPlacementAtWorldXZ,componentPlacementAtBoardXZ,
} from './component-board-transfer';

function setup(){
  const project=createDocument();
  const first=assemblyBoards(project)[0];
  const second={...createAdditionalBoard(project,PERFBOARD_PRESETS[0]),
    rotationQuarterTurns:1 as const};
  project.boardInstances=[first,second];
  const placement:ComponentPlacement={
    componentId:'U1',boardId:first.id,
    anchorHole:{column:6,row:7},rotationQuarterTurns:1,side:'top',
  };
  return {project,first,second,placement};
}

describe('component drag between physical board instances',()=>{
  it('maps world coordinates through board rotation and local hole coordinates',()=>{
    const {second}=setup();
    const [wx,wz]=boardToWorldXZ(second,5.25,-9.5);
    const [x,z]=worldToBoardXZ(second,wx,wz);
    expect(x).toBeCloseTo(5.25);
    expect(z).toBeCloseTo(-9.5);
    const [dx,dz]=rotateBoardVector(x,z,second.rotationQuarterTurns);
    expect(wx).toBeCloseTo(second.positionMm[0]+dx);
    expect(wz).toBeCloseTo(second.positionMm[1]+dz);
  });

  it('transfers to another board and keeps world-facing rotation and mounting face',()=>{
    const {project,first,second,placement}=setup();
    const [localX,,localZ]=holePosition(second.definition,{column:7,row:8});
    const [worldX,worldZ]=boardToWorldXZ(second,localX,localZ);
    expect(boardAtWorldXZ(project,worldX,worldZ,first.id)?.id).toBe(second.id);
    const next=componentPlacementAtWorldXZ(project,placement,worldX,worldZ);
    expect(next).toEqual(expect.objectContaining({
      componentId:'U1',boardId:second.id,side:'top',
      anchorHole:{column:7,row:8},
    }));
    const before=(first.rotationQuarterTurns+placement.rotationQuarterTurns)%4;
    const after=(second.rotationQuarterTurns+next!.rotationQuarterTurns)%4;
    expect(after).toBe(before);
    expect(next?.freePositionMm).toBeUndefined();
  });

  it('preserves exact free world coordinates in the gap instead of changing ownership',()=>{
    const {project,first,second,placement}=setup();
    const [w]=[first.definition.columns*first.definition.pitchMm];
    const midpoint=first.positionMm[0]+w/2+2;
    const far=-200;
    const next=componentPlacementAtWorldXZ(project,placement,midpoint,far);
    expect(next?.boardId).toBe(first.id);
    expect(next?.freePositionMm).toBeDefined();
    const [wx,wz]=boardToWorldXZ(first,...next!.freePositionMm!);
    expect(wx).toBeCloseTo(midpoint);
    expect(wz).toBeCloseTo(far);
    expect(second.id).not.toBe(first.id);
  });

  it('uses the same transfer for browser drag projections and keeps locked state',()=>{
    const {project,second,placement}=setup();
    const next=componentPlacementAtBoardXZ(project,{...placement,locked:false},
      second.id,0,0,'bottom');
    expect(next?.boardId).toBe(second.id);
    expect(next?.side).toBe('bottom');
    expect(next?.locked).toBe(false);
  });
});
