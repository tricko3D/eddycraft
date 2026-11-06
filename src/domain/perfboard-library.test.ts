import {describe,it,expect} from 'vitest';
import {PERFBOARD_PRESETS,makeCustomBoard,boardSizeMm,boardHasHole} from './perfboard-library';
import {isProjectDocument,createDocument} from './document';

describe('perfboard library',()=>{
  it('provides nominal standard sizes with validated hole-grid geometry',()=>{
    expect(PERFBOARD_PRESETS).toHaveLength(4);
    for(const board of PERFBOARD_PRESETS){
      expect(isProjectDocument({...createDocument(),board})).toBe(true);
      expect(boardSizeMm(board)).toEqual([(board.columns+1)*2.54,(board.rows+1)*2.54]);
    }
  });
  it('keeps edge tabs as a geometry-only board option',()=>{
    const board=makeCustomBoard({columns:7,rows:9,pitchMm:2.54,thicknessMm:1.6,
      holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:true});
    expect(board.edgeTabs).toBe(true);
    expect(boardHasHole(board,6,8)).toBe(true);
    expect(boardHasHole(board,7,8)).toBe(false);
    expect(isProjectDocument({...createDocument(),board})).toBe(true);
  });
  it('rejects impossible dimensions',()=>{
    expect(()=>makeCustomBoard({columns:1,rows:7,pitchMm:2.54,thicknessMm:1.6,
      holeDiameterMm:1,padDiameterMm:1.9,edgeTabs:false})).toThrow();
    expect(()=>makeCustomBoard({columns:7,rows:7,pitchMm:2.54,thicknessMm:1.6,
      holeDiameterMm:1,padDiameterMm:3.1,edgeTabs:false})).toThrow();
  });
});
