import {describe,it,expect} from 'vitest';
import {createDocument,assemblyBoards} from './document';
import {
  alignJoinedBoard,boardCollisionPairs,boardPhysicalSize,boardBounds,
  createAdditionalBoard,FREE_BOARD_GAP_MM,boardsOverlap,reflowFloatingBoards,
  boardMountingHoles,boardSolderFingers,defaultFingerEdges,boardFingerEdges,boardWorldEdge,
} from './board-assembly';
import {PERFBOARD_PRESETS} from './perfboard-library';

describe('multiple perfboard assembly',()=>{
  it('adds separate boards at the prescribed empty edge gap',()=>{
    const project=createDocument();
    const next=createAdditionalBoard(project,PERFBOARD_PRESETS[0]);
    const first=assemblyBoards(project)[0];
    expect(boardBounds(next).left-boardBounds(first).right)
      .toBeCloseTo(FREE_BOARD_GAP_MM);
    expect(boardsOverlap(first,next)).toBe(false);
    expect(boardCollisionPairs({...project,boardInstances:[first,next]})).toEqual([]);
  });
  it('rotates a board size only in 90 degree increments',()=>{
    const project=createDocument();
    const first=assemblyBoards(project)[0];
    const rotated={...first,rotationQuarterTurns:1 as const};
    const [width,depth]=boardPhysicalSize(first.definition);
    expect(boardBounds(rotated).right-boardBounds(rotated).left).toBeCloseTo(depth);
    expect(boardBounds(rotated).bottom-boardBounds(rotated).top).toBeCloseTo(width);
  });
  it('maintains the fixed edge gap after a 90 degree rotation',()=>{
    const project=createDocument();
    const primary=assemblyBoards(project)[0];
    const second=createAdditionalBoard(project,PERFBOARD_PRESETS[0]);
    const rotated={...second,rotationQuarterTurns:1 as const};
    const [first,next]=reflowFloatingBoards([primary,rotated]);
    expect(boardBounds(next).left-boardBounds(first).right)
      .toBeCloseTo(FREE_BOARD_GAP_MM);
    expect(boardsOverlap(first,next)).toBe(false);
  });
  it('uses real fixing bores and solid copper fingers, not drilled edge slots',()=>{
    const board={...PERFBOARD_PRESETS[1],edgeTabs:true};
    const mounting=boardMountingHoles(board);
    const fingers=boardSolderFingers(board);
    expect(mounting).toHaveLength(4);
    expect(fingers).toHaveLength(48);
    const gridLimitX=(board.columns-1)*board.pitchMm/2+board.padOuterRadiusMm;
    for(const finger of fingers) {
      // Default 90 × 70 board has contacts ONLY on the short (east/west)
      // ends, leaving the long north/south edges and all corners clear.
      expect(Math.abs(finger.x)-finger.rx).toBeGreaterThan(gridLimitX);
      expect(Math.abs(finger.z)).toBeLessThan(70/2-6.5);
    }
    const [width,height]=boardPhysicalSize(board);
    expect([width,height]).toEqual([90,70]);
    for(const [x,z] of mounting){
      expect(Math.abs(x)).toBeLessThan(width/2);
      expect(Math.abs(z)).toBeLessThan(height/2);
    }
    expect(boardSolderFingers({...board,edgeTabs:false})).toEqual([]);
    expect(boardMountingHoles({...board,edgeTabs:false})).toEqual([]);
  });
  it('defaults to short ends and permits independent side choices with no corners',()=>{
    const shortHorizontal={...PERFBOARD_PRESETS[0],edgeTabs:true};
    expect(defaultFingerEdges(shortHorizontal)).toEqual(['north','south']);
    expect(defaultFingerEdges({...PERFBOARD_PRESETS[1],edgeTabs:true}))
      .toEqual(['west','east']);
    const onlyNorth={...shortHorizontal,fingerEdges:['north' as const]};
    expect(boardFingerEdges(onlyNorth)).toEqual(['north']);
    const contacts=boardSolderFingers(onlyNorth);
    expect(contacts.length).toBeGreaterThan(0);
    expect(contacts.every(contact=>contact.z<0)).toBe(true);
    const [w]=boardPhysicalSize(onlyNorth);
    expect(contacts.every(contact=>Math.abs(contact.x)<w/2-6)).toBe(true);
    expect(boardSolderFingers({...onlyNorth,fingerEdges:[]})).toEqual([]);
  });
  it('joins two different compatible edges without board overlap',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second=createAdditionalBoard(doc,PERFBOARD_PRESETS[1]);
    expect(alignJoinedBoard([first,second],first.id,'east',first.id,'west')).toBeNull();
    const joined=alignJoinedBoard([first,second],first.id,'east',second.id,'west');
    expect(joined).not.toBeNull();
    expect(joined?.[1].joinedTo?.boardId).toBe(first.id);
    expect(boardsOverlap(joined![0],joined![1])).toBe(false);
  });
  it('finds one shared-edge midpoint from either joined board',()=>{
    const doc=createDocument();
    const parent=assemblyBoards(doc)[0];
    const child=createAdditionalBoard(doc,PERFBOARD_PRESETS[0]);
    const joined=alignJoinedBoard([parent,child],parent.id,'east',child.id,'west');
    expect(joined).not.toBeNull();
    const shared=joined![1].joinedTo!;
    const a=boardWorldEdge(joined![0],shared.otherEdge);
    const b=boardWorldEdge(joined![1],shared.ownEdge);
    const midpoint:[number,number]=[
      (a.center[0]+b.center[0])/2,(a.center[1]+b.center[1])/2,
    ];
    // The edges still meet normally, but the centers may shift tangentially
    // by half a pitch to align the nearest drilled lanes.
    expect(Math.abs(a.center[0]-b.center[0])).toBeCloseTo(0.15);
    const nearSource=27,nearTarget=11;
    const sourceHoleZ=(nearSource-(parent.definition.rows-1)/2)*parent.definition.pitchMm;
    const targetHoleZ=(nearTarget-(child.definition.rows-1)/2)*child.definition.pitchMm+
      joined![1].positionMm[1];
    expect(sourceHoleZ).toBeCloseTo(targetHoleZ);
    expect(midpoint[0]).toBeGreaterThan(0);
  });
  it('offsets joined board grids when even/odd rows differ, preserving edge clearance',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second=createAdditionalBoard(doc,{...PERFBOARD_PRESETS[1],edgeTabs:true});
    const joined=alignJoinedBoard([first,second],first.id,'east',second.id,'west')!;
    expect(joined).not.toBeNull();
    const firstCenterRow=Math.floor((first.definition.rows-1)/2);
    const otherCenterRow=Math.floor((second.definition.rows-1)/2);
    const firstZ=(firstCenterRow-(first.definition.rows-1)/2)*first.definition.pitchMm;
    const secondZ=joined[1].positionMm[1]+
      (otherCenterRow-(second.definition.rows-1)/2)*second.definition.pitchMm;
    expect(secondZ).toBeCloseTo(firstZ);
    const src=boardWorldEdge(joined[0],'east');
    const dst=boardWorldEdge(joined[1],'west');
    expect(dst.center[0]-src.center[0]).toBeCloseTo(0.15);
  });
  it('reports overlapping independently positioned boards',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second={...createAdditionalBoard(doc,PERFBOARD_PRESETS[0]),positionMm:[0,0] as [number,number]};
    expect(boardCollisionPairs({...doc,boardInstances:[first,second]})).toEqual([[first.id,second.id]]);
  });
});
