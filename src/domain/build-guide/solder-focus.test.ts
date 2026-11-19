import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument} from '../document';
import {boardHoleWorld} from '../geometry/board-frames';
import {solderGuideFocusBounds,solderGuideFocusPoint} from './solder-focus';

describe('Build Guide solder joint camera targeting',()=>{
  const initial=assemblyBoards(createDocument())[0];
  const board={...initial,positionMm:[13,-7] as [number,number],
    rotationQuarterTurns:1 as const};
  const hole={column:3,row:5};
  const [x,,z]=boardHoleWorld(board,hole);
  const solderY=-board.definition.thicknessMm-0.08;
  it('focuses the exact solder pad on a translated and rotated board',()=>{
    expect(solderGuideFocusPoint(board,hole,false)).toEqual([x,solderY,z]);
  });
  it('tracks the target pad when component soldering flips the complete board',()=>{
    expect(solderGuideFocusPoint(board,hole,true)).toEqual([x,-solderY,-z]);
  });
  it.each([false,true])('frames the pad, not board edges (flipped %s)',flipped=>{
    const [a,b]=solderGuideFocusBounds(board,hole,flipped);
    const target=solderGuideFocusPoint(board,hole,flipped);
    target.forEach((coordinate,i)=>expect((a[i]+b[i])/2).toBeCloseTo(coordinate));
    expect(b[0]-a[0]).toBeCloseTo(6);
    expect(b[2]-a[2]).toBeCloseTo(6);
  });
});
