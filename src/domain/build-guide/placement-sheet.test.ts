import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,holePosition} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import {boardReferenceMark} from './reference-mark';
import {deriveBuildSource} from './source';
import {placementPdf,placementSheets} from './placement-sheet';

describe('placement sheet print scale',()=>{
  it('preserves board dimensions, hole coordinates and the orientation mark',()=>{
    const project=createDocument();
    const board=assemblyBoards(project)[0];
    const [width,height]=boardPhysicalSize(board.definition);
    const [sheet]=placementSheets(deriveBuildSource(project));
    expect(sheet.marks).toContainEqual({kind:'rect',x:(sheet.width-width)/2,y:28,width,height,stroke:0.3});
    const [x,,z]=holePosition(board.definition,{column:0,row:0});
    expect(sheet.marks).toContainEqual({kind:'circle',x:sheet.width/2+x,y:28+height/2+z,
      radius:board.definition.holeRadiusMm,stroke:0.13});
    const {position:[mx,,mz],radius}=boardReferenceMark(board);
    expect(sheet.marks).toContainEqual({kind:'circle',x:sheet.width/2+mx,y:28+height/2+mz,
      radius,stroke:0,filled:true});
    expect(sheet.marks).toContainEqual({kind:'line',x:12,y:42+height,x2:62,y2:42+height,stroke:0.25});
  });

  it('converts millimetres to PDF points without fit-to-page scaling',()=>{
    const pdf=new TextDecoder().decode(Uint8Array.from(placementPdf([{
      title:'Test',width:210,height:297,marks:[{kind:'rect',x:20,y:20,width:50,height:10,stroke:0.3}],
    }])));
    expect(pdf).toContain('/MediaBox [0 0 595.27559 841.88976]');
    expect(pdf).toContain('/PrintScaling /None');
    expect(pdf).toContain('141.73228 28.34646 re S');
  });
});
