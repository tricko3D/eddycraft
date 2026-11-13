import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition} from '../document';
import {placementDimensions} from './placement-dimensions';

describe('placement dimensions',()=>{
  it('measures from the reference corner grid and uses the selected pad face',()=>{
    const board=assemblyBoards(createDocument())[0];
    const hole={column:3,row:4};
    const [x,,z]=holePosition(board.definition,hole);
    const top=placementDimensions(board,hole);
    expect(top.axes.map(axis=>axis.pitches)).toEqual([3,4]);
    expect(top.axes.map(axis=>axis.mm)).toEqual([3,4].map(count=>count*board.definition.pitchMm));
    expect(top.target).toEqual([x,0.08,z]);
    expect(placementDimensions(board,hole,true).target).toEqual([x,-board.definition.thicknessMm-0.08,z]);
    expect(placementDimensions(board,{column:0,row:0}).axes).toEqual([]);
  });
});
