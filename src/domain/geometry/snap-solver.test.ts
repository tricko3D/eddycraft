import {describe, expect, it} from 'vitest';
import {assemblyBoards,createDocument,holePosition,type ComponentPlacement,
  type PhysicalFootprint, type ProjectDocument} from '../document';
import {createAdditionalBoard} from '../board-assembly';
import {PERFBOARD_PRESETS} from '../perfboard-library';
import {boardToWorldXZ,drilledHoleAtLocalXZ} from './board-frames';
import {solvePlacement} from './snap-solver';

const footprint:PhysicalFootprint={
  id:'Test:Header',anchorPad:'1',graphics:[],models:[],boundsMm:[0,0,10.16,0],
  pads:[
    {number:'1',kind:'thru_hole',shape:'circle',atMm:[0,0],
      rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[0.8,0.8],layers:['*.Cu']},
    {number:'2',kind:'thru_hole',shape:'circle',atMm:[10.16,0],
      rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[0.8,0.8],layers:['*.Cu']},
  ],
};
function setup(){
  const project=createDocument();
  project.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'10',
    sheets:[],netCount:0,
    components:['A','B'].map(id=>({
      id,reference:id,value:'Header',footprint:'Test:Header',libraryId:'Test:Header',
      sheetPath:'/',pins:{},
    })),footprints:{'Test:Header':footprint}};
  const placement:ComponentPlacement={componentId:'A',boardId:assemblyBoards(project)[0].id,
    anchorHole:{column:10,row:7},side:'top',rotationQuarterTurns:0};
  return {project,placement};
}
function member(initial:ComponentPlacement,x:number,z:number,yaw=0){
  return {original:initial,worldPosition:[x,z] as const,worldYawDeg:yaw,side:initial.side};
}
describe('shared pad-aware world snap solver',()=>{
  it('keeps snapping after the anchor leaves, while a real through-hole pin is over the drilled grid',()=>{
    const {project,placement}=setup();
    const board=project.board;
    const [lastX,,z]=holePosition(board,{column:board.columns-1,row:7});
    // Facing backwards: pad 2 is inside the substrate, although anchor is outside.
    const anchorX=lastX+9.9;
    const result=solvePlacement({document:project,members:[member(placement,anchorX,z,180)]});
    expect(result.state).toBe('snapped');
    expect(result.snappedVia).toEqual(expect.objectContaining({componentId:'A',padIndex:1}));
    expect(result.placements[0].freePositionMm).toBeDefined();
    expect(result.placements[0].freePositionMm![0]).toBeGreaterThan(lastX);
  });

  it('releases without pullback as soon as every eligible pad leaves the drilled grid',()=>{
    const {project,placement}=setup();
    const [lastX,,z]=holePosition(project.board,{column:project.board.columns-1,row:7});
    const anchorX=lastX+13.4;
    const result=solvePlacement({document:project,members:[member(placement,anchorX,z,180)]});
    expect(result.state).toBe('free');
    expect(result.placements[0].freePositionMm?.[0]).toBeCloseTo(anchorX);
  });

  it('snaps when a freely staged component re-enters, even from beyond the board',()=>{
    const {project,placement}=setup();
    const [lastX,,z]=holePosition(project.board,{column:project.board.columns-1,row:7});
    const staged={...placement,freePositionMm:[150,z] as [number,number]};
    const result=solvePlacement({document:project,members:[member(staged,lastX-0.17,z)]});
    expect(result.state).toBe('snapped');
    expect(result.placements[0].anchorHole.column).toBe(project.board.columns-1);
    expect(result.placements[0].freePositionMm).toBeUndefined();
  });

  it('applies exactly one common pad-to-hole delta without deforming group spacing',()=>{
    const {project,placement}=setup();
    const other={...placement,componentId:'B'};
    const [hx,,z]=holePosition(project.board,{column:6,row:7});
    const result=solvePlacement({document:project,members:[
      member(placement,hx+0.24,z),member(other,hx+20.24,z+0.3),
    ]});
    expect(result.state).toBe('snapped');
    const a=result.placements[0],b=result.placements[1];
    const ax=a.freePositionMm?.[0] ?? holePosition(project.board,a.anchorHole)[0];
    const bx=b.freePositionMm?.[0] ?? holePosition(project.board,b.anchorHole)[0];
    expect(bx-ax).toBeCloseTo(20);
  });

  it('uses rotated board frames for a cross-board transfer and keeps world yaw',()=>{
    const {project,placement}=setup();
    const original=assemblyBoards(project)[0];
    const second={...createAdditionalBoard(project,PERFBOARD_PRESETS[0]),
      rotationQuarterTurns:1 as const};
    project.boardInstances=[original,second];
    const [hx,,hz]=holePosition(second.definition,{column:5,row:6});
    const [wx,wz]=boardToWorldXZ(second,hx,hz);
    const result=solvePlacement({document:project,members:[member(placement,wx+0.1,wz)]});
    expect(result.state).toBe('snapped');
    expect(result.ownerBoardIds).toEqual([second.id]);
    expect(result.placements[0].rotationQuarterTurns).toBe(3);
    expect(result.placements[0].side).toBe('top');
  });

  it('does not mistake blank substrate rails for drilled cells',()=>{
    const {project}=setup();
    const board={...project.board,edgeTabs:true};
    const beyond=(board.columns*board.pitchMm)/2+2;
    expect(drilledHoleAtLocalXZ(board,beyond,0)).toBeNull();
  });
});
