import {describe,it,expect} from 'vitest';
import {createDocument,assemblyBoards} from './document';
import {
  alignJoinedBoard,boardCollisionPairs,boardPhysicalSize,boardBounds,
  createAdditionalBoard,FREE_BOARD_GAP_MM,boardsOverlap,reflowFloatingBoards,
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
  it('reports overlapping independently positioned boards',()=>{
    const doc=createDocument();
    const first=assemblyBoards(doc)[0];
    const second={...createAdditionalBoard(doc,PERFBOARD_PRESETS[0]),positionMm:[0,0] as [number,number]};
    expect(boardCollisionPairs({...doc,boardInstances:[first,second]})).toEqual([[first.id,second.id]]);
  });
});
