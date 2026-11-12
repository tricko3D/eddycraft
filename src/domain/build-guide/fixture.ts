import {createDocument,holePosition,type ProjectDocument} from '../document';
import type {PhysicalWire} from '../../wiring/model/wire';
export function guideFixture():ProjectDocument {
  const p=createDocument();p.name='Build guide acceptance fixture';
  p.board={...p.board,columns:12,rows:10,outlineWidthMm:34,outlineDepthMm:29,holeRadiusMm:.6};
  p.boardInstances=[{id:'board-primary',name:'Main board',definition:p.board,positionMm:[0,0],rotationQuarterTurns:0}];
  p.kicad={sourcePath:'fixture',schematicPath:'fixture',cliVersion:'test',sheets:[],netCount:1,
    components:[{id:'part-a',reference:'J1',value:'2-pin header',footprint:'Header',libraryId:'',sheetPath:'',pins:{'1':'GND','2':'GND'}}],
    footprints:{Header:{id:'Header',anchorPad:'1',models:[],boundsMm:[-1,-1,3.54,1],
      graphics:[{kind:'rect',layer:'F.SilkS',pointsMm:[[-1,-1],[3.54,1]],strokeMm:.15}],
      pads:[0,1].map(i=>({number:String(i+1),kind:'thru_hole',shape:'circle',atMm:[i*2.54,0],rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[.8,.8],layers:['*.Cu']}))}}};
  p.placements=[{componentId:'part-a',boardId:'board-primary',anchorHole:{column:2,row:2},rotationQuarterTurns:0,side:'top'}];
  const wire=(id:string,endCol:number,endRow:number,height:number):PhysicalWire=>{
    const start={column:2,row:2},end={column:endCol,row:endRow};const a=holePosition(p.board,start),b=holePosition(p.board,end);
    return {id,diameterMm:.54,start:{boardId:'board-primary',hole:start,face:'bottom'},end:{kind:'connected',anchor:{boardId:'board-primary',hole:end,face:'bottom'}},
      points:[[a[0],-p.board.thicknessMm-.06,a[2]],[a[0],height,a[2]],[b[0],height,a[2]],[b[0],height,b[2]],[b[0],-p.board.thicknessMm-.06,b[2]]],
      exposedIntervals:[{segmentIndex:0,startT:0,endT:.7},{segmentIndex:3,startT:.5,endT:1}]};
  };
  p.wires=[wire('wire-a',7,6,-2.5),wire('wire-b',9,8,-3.3)];return p;
}
