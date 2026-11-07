import type { BoardDefinition, BoardEdge } from './document';

/** Pad-per-hole through-hole prototyping boards. Dimension labels are nominal
 * market names: sellers' edge margins vary, so geometry is hole-grid-driven. */
const PITCH = 2.54;
export const PERFBOARD_PRESETS: readonly BoardDefinition[] = [
  // 5×7 and larger 9×15 / 10×15 nominal sizes are approximate grid fits,
  // not claims about a particular vendor's drilling pattern.
  {id:'perfboard-5x7',label:'Perfboard 5 × 7 cm',columns:16,rows:24,pitchMm:PITCH,
    thicknessMm:1.6,holeRadiusMm:0.5,padOuterRadiusMm:0.95,
    outlineWidthMm:50,outlineDepthMm:70,edgeTabs:false},
  // BRD-7X9-DS supplier specification: 31×26 = 806 holes, 4×Ø3 mm fixing bores,
  // https://abra-electronics.com/boards/printed-circuit-boards/brd-7x9-ds-bk-black-7cm-x-9cm-universal-prototype-pcb-experimental-double-sided-circuit-board-806-solder-holes.html
  // 24 solid solder fingers on each side, 90×70 mm FR4, 1.2 mm thick.
  {id:'perfboard-7x9',label:'Perfboard 7 × 9 cm',columns:31,rows:26,pitchMm:PITCH,
    thicknessMm:1.2,holeRadiusMm:0.5,padOuterRadiusMm:1.0,
    outlineWidthMm:90,outlineDepthMm:70,edgeTabs:false},
  {id:'perfboard-9x15',label:'Perfboard 9 × 15 cm',columns:31,rows:55,pitchMm:PITCH,
    thicknessMm:1.6,holeRadiusMm:0.5,padOuterRadiusMm:0.95,
    outlineWidthMm:90,outlineDepthMm:150,edgeTabs:false},
  {id:'perfboard-10x15',label:'Perfboard 10 × 15 cm',columns:35,rows:55,pitchMm:PITCH,
    thicknessMm:1.6,holeRadiusMm:0.5,padOuterRadiusMm:0.95,
    outlineWidthMm:100,outlineDepthMm:150,edgeTabs:false},
];
export const PERFBOARD_MAX_HOLES = 100;
export function makeCustomBoard(input:{
  columns:number;rows:number; pitchMm:number; thicknessMm:number;
  holeDiameterMm:number; padDiameterMm:number; edgeTabs:boolean;
  fingerEdges?:BoardEdge[];
}):BoardDefinition {
  const {columns,rows,pitchMm,thicknessMm,holeDiameterMm,padDiameterMm,edgeTabs}=input;
  if(!Number.isInteger(columns)||!Number.isInteger(rows)||columns<2||rows<2||
    columns>PERFBOARD_MAX_HOLES||rows>PERFBOARD_MAX_HOLES||
    !Number.isFinite(pitchMm)||pitchMm<1||pitchMm>10||
    !Number.isFinite(thicknessMm)||thicknessMm<0.5||thicknessMm>5||
    !Number.isFinite(holeDiameterMm)||holeDiameterMm<=0||
    !Number.isFinite(padDiameterMm)||padDiameterMm<=holeDiameterMm||
    padDiameterMm>=pitchMm||holeDiameterMm>=pitchMm)
    throw new Error('Invalid board dimensions, drill or pad size.');
  return {
    id:'custom',label:`Custom ${columns} × ${rows}`,
    columns,rows,pitchMm,thicknessMm,
    holeRadiusMm:holeDiameterMm/2,padOuterRadiusMm:padDiameterMm/2,edgeTabs,
    fingerEdges:input.fingerEdges,
  };
}
export function boardSizeMm(board:BoardDefinition):[number,number] {
  const margin=board.edgeTabs?Math.max(board.pitchMm*2.7,6.8):board.pitchMm;
  return [board.outlineWidthMm??(board.columns-1)*board.pitchMm+2*margin,
    board.outlineDepthMm??(board.rows-1)*board.pitchMm+2*margin];
}
export function boardHasHole(board:BoardDefinition,column:number,row:number):boolean {
  return Number.isInteger(column)&&Number.isInteger(row)
    &&column>=0&&row>=0&&column<board.columns&&row<board.rows;
}
