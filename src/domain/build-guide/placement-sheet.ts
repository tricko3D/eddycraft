import {boardMountingHoles, boardPhysicalSize, MOUNTING_HOLE_RADIUS_MM} from '../board-assembly';
import {holePosition} from '../document';
import {isStagedOffBoard, placementExtent} from '../placement-validation';
import {boardReferenceMark} from './reference-mark';
import type {deriveBuildSource} from './source';

export type SheetMark =
  | {kind:'rect'; x:number; y:number; width:number; height:number; stroke:number}
  | {kind:'circle'; x:number; y:number; radius:number; stroke:number; filled?:boolean}
  | {kind:'line'; x:number; y:number; x2:number; y2:number; stroke:number}
  | {kind:'text'; x:number; y:number; text:string; size:number};

export interface PlacementSheet {
  title: string;
  width: number;
  height: number;
  marks: SheetMark[];
}

export function placementSheets(source: ReturnType<typeof deriveBuildSource>): PlacementSheet[] {
  return source.boards.flatMap(board => {
    const [boardWidth,boardHeight]=boardPhysicalSize(board.definition);
    const parts=source.components.filter(part=>part.board?.id===board.id &&
      !isStagedOffBoard(board.definition,part.placement,part.footprint));
    const faces: ('top'|'bottom')[] = parts.some(part=>part.placement.side==='bottom') ? ['top','bottom'] : ['top'];
    return faces.map(face=>{
      const width=Math.max(210,boardWidth+24);
      const height=Math.max(297,boardHeight+60);
      const left=(width-boardWidth)/2;
      const top=28;
      const x=(worldX:number)=>width/2+(face==='bottom' ? -worldX : worldX);
      const y=(worldZ:number)=>top+boardHeight/2+worldZ;
      const title=board.name+' - '+(face==='top' ? 'Component side' : 'Solder side');
      const marks: SheetMark[]=[
        {kind:'text',x:12,y:15,text:title,size:4.5},
        {kind:'text',x:12,y:22,text:'Placement guide  |  Actual size (100%)  |  '+Number(boardWidth.toFixed(2))+' x '+Number(boardHeight.toFixed(2))+' mm',size:3},
        {kind:'rect',x:left,y:top,width:boardWidth,height:boardHeight,stroke:0.3},
      ];
      for(let row=0;row<board.definition.rows;row++) {
        for(let column=0;column<board.definition.columns;column++) {
          const [hx,,hz]=holePosition(board.definition,{row,column});
          marks.push({kind:'circle',x:x(hx),y:y(hz),radius:board.definition.holeRadiusMm,stroke:0.13});
        }
      }
      for(const [hx,hz] of boardMountingHoles(board.definition)) {
        marks.push({kind:'circle',x:x(hx),y:y(hz),radius:MOUNTING_HOLE_RADIUS_MM,stroke:0.25});
      }
      if(face==='top') {
        const {position:[mx,,mz],radius}=boardReferenceMark(board);
        marks.push({kind:'circle',x:x(mx),y:y(mz),radius,stroke:0,filled:true});
      }
      for(const {component,placement,footprint,leads} of parts) {
        if(placement.side!==face || !footprint) continue;
        const bounds=placementExtent(board.definition,placement,footprint);
        const minX=Math.min(x(bounds.left),x(bounds.right));
        marks.push({kind:'rect',x:minX,y:y(bounds.top),width:bounds.right-bounds.left,
          height:bounds.bottom-bounds.top,stroke:0.24});
        marks.push({kind:'text',x:minX+(bounds.right-bounds.left)*0.35,y:y((bounds.top+bounds.bottom)/2)+0.9,
          text:component?.reference ?? placement.componentId,size:2.7});
        for(const {attachment,padNumber} of leads) {
          const [hx,,hz]=holePosition(board.definition,attachment.hole);
          marks.push({kind:'circle',x:x(hx),y:y(hz),radius:board.definition.padOuterRadiusMm,stroke:0.27});
          if(padNumber==='1') marks.push({kind:'text',x:x(hx)+1.1,y:y(hz)+0.8,text:'1',size:1.8});
        }
      }
      const rulerY=top+boardHeight+14;
      marks.push({kind:'line',x:12,y:rulerY,x2:62,y2:rulerY,stroke:0.25});
      for(let i=0;i<=50;i+=10) {
        marks.push({kind:'line',x:12+i,y:rulerY-2,x2:12+i,y2:rulerY+2,stroke:0.25});
      }
      marks.push({kind:'text',x:12,y:rulerY+7,text:'50 mm - measure between the outer ticks after printing',size:3});
      return {title,width,height,marks};
    });
  });
}

const pointsPerMm = 72/25.4;
const number = (value:number) => Number((value*pointsPerMm).toFixed(5));
const pdfText = (text:string) => text.replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g,'\\$&');

/** A small vector PDF writer for the four drawing primitives in the preview.
 * Its content stays ASCII, so byte offsets match string offsets. */
export function placementPdf(sheets:readonly PlacementSheet[]): number[] {
  const objects=['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const pages:string[]=[];
  for(const {width,height,marks} of sheets) {
    const px=number;
    const py=(value:number)=>number(height-value);
    const stream=marks.map(mark=>{
      if(mark.kind==='text') return `BT /F1 ${px(mark.size)} Tf ${px(mark.x)} ${py(mark.y)} Td (${pdfText(mark.text)}) Tj ET`;
      const pen=`${px(mark.stroke)} w`;
      if(mark.kind==='rect') return `${pen} ${px(mark.x)} ${py(mark.y+mark.height)} ${px(mark.width)} ${px(mark.height)} re S`;
      if(mark.kind==='line') return `${pen} ${px(mark.x)} ${py(mark.y)} m ${px(mark.x2)} ${py(mark.y2)} l S`;
      const {x,y,radius:r}=mark;
      const k=r*0.5522847498;
      const point=(dx:number,dy:number)=>`${px(x+dx)} ${py(y+dy)}`;
      return `${pen} ${point(r,0)} m ${point(r,k)} ${point(k,r)} ${point(0,r)} c `+
        `${point(-k,r)} ${point(-r,k)} ${point(-r,0)} c ${point(-r,-k)} ${point(-k,-r)} ${point(0,-r)} c `+
        `${point(k,-r)} ${point(r,-k)} ${point(r,0)} c h ${mark.filled?'f':'S'}`;
    }).join('\n')+'\n';
    const page=objects.length+1;
    pages.push(`${page} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${px(width)} ${px(height)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page+1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  objects[1]=`<< /Type /Pages /Kids [${pages.join(' ')}] /Count ${pages.length} >>`;
  let pdf='%PDF-1.7\n';
  const offsets=objects.map((object,index)=>{
    const offset=pdf.length;
    pdf+=`${index+1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+
    offsets.map(offset=>`${String(offset).padStart(10,'0')} 00000 n \n`).join('')+
    `trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Array.from(new TextEncoder().encode(pdf));
}
