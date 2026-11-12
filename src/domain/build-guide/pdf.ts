import {assemblyBoards,holePosition,type ProjectDocument} from '../document';
import {boardPhysicalSize} from '../board-assembly';
import {worldToBoardXZ} from '../geometry/board-frames';
import {placementGeometry,mm} from './plan';
/** Small vector PDF writer: no canvas rasterization, no print-to-fit conversion.
 * A4 tiles overlap 5 mm; every geometry coordinate is converted exactly once. */
const PT=72/25.4;
const num=(n:number)=>(n*PT).toFixed(5);
const text=(s:string)=>s.replace(/[^\x20-\x7e]/g,'?').replace(/[\\()]/g,'\\$&');
export function placementPdf(project:ProjectDocument):Uint8Array {
  const streams:string[]=[];
  for(const board of assemblyBoards(project)){
    const [width,depth]=boardPhysicalSize(board.definition);
    const placements=(project.placements??[]).filter(p=>(p.boardId??assemblyBoards(project)[0].id)===board.id);
    for(const face of ['top','bottom'] as const){
      if(face==='bottom'&&!placements.some(p=>p.side==='bottom'))continue;
      const cols=Math.max(1,Math.ceil((width-5)/165)),rows=Math.max(1,Math.ceil((depth-5)/215));
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        let out='0.15 w\n';
        const label=(x:number,y:number,s:string,size=3)=>{out+=`BT /F1 ${num(size)} Tf ${num(x)} ${num(297-y)} Td (${text(s)}) Tj ET\n`;};
        const point=(x:number,z:number):[number,number]=>[20+(face==='bottom'?width/2-x:x+width/2)-col*165,50+z+depth/2-row*215];
        const line=(pts:[number,number][],close=false)=>{if(!pts.length)return;out+=`${num(pts[0][0])} ${num(297-pts[0][1])} m\n`;for(const p of pts.slice(1))out+=`${num(p[0])} ${num(297-p[1])} l\n`;out+=close?'h S\n':'S\n';};
        const circle=(x:number,y:number,r:number)=>line(Array.from({length:25},(_,i)=>[x+Math.cos(i*Math.PI/12)*r,y+Math.sin(i*Math.PI/12)*r]),true);
        label(20,16,`Protobo | ${project.name.slice(0,65)}`,4);
        label(20,24,`${board.name.slice(0,45)} | ${face==='top'?'COMPONENT FACE':'SOLDER FACE - MIRRORED'} | tile ${col+1},${row+1} of ${cols},${rows}`);
        label(20,31,'Print ACTUAL SIZE / 100%. Disable fit-to-page. Verify the scale below.',2.7);
        label(20,38,'Dot is on the component face. Align holes; tiles overlap by 5 mm.',2.7);
        out+=`q ${num(19)} ${num(27)} ${num(172)} ${num(221)} re W n\n`;
        line([point(-width/2,-depth/2),point(width/2,-depth/2),point(width/2,depth/2),point(-width/2,depth/2)],true);
        out+='0.65 G\n';
        for(let r=0;r<board.definition.rows;r++)for(let c=0;c<board.definition.columns;c++){
          const [x,,z]=holePosition(board.definition,{column:c,row:r});const [px,py]=point(x,z);
          if(px>=19&&px<=191&&py>=49&&py<=270)circle(px,py,board.definition.holeRadiusMm);
        }
        out+='0 G\n';
        const [dx,dy]=point(-width/2+1,-depth/2+1);circle(dx,dy,.6);label(dx+1,dy+1,face==='top'?'DOT':'DOT ON REVERSE',2);
        for(const pl of placements.filter(p=>p.side===face)){
          const g=placementGeometry(project,pl);if(!g)continue;
          for(const outline of g.outlines)line(outline.map(pt=>point(...worldToBoardXZ(board,pt[0],pt[2]))));
          for(const pad of g.pads){const [px,py]=point(...worldToBoardXZ(board,pad.point[0],pad.point[2]));circle(px,py,.35);label(px+.6,py-.6,pad.number,1.8);}
          const [ax,ay]=point(...worldToBoardXZ(board,g.anchor[0],g.anchor[2]));label(ax+1,ay+3,g.component.reference,2.2);
        }
        out+='Q\n';
        line([[20,280],[70,280]]);line([[20,278],[20,282]]);line([[70,278],[70,282]]);
        label(77,281,'This line must measure 50 mm',2.8);
        label(20,290,`Board ${mm(width)} x ${mm(depth)} mm. Placement aid only; review the complete 3D build guide.`,2.5);
        streams.push(out);
      }
    }
  }
  const objects:string[]=['',''];
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pages:number[]=[];
  for(const stream of streams){const content=objects.length+1;objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const page=objects.length+1;pages.push(page);objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(210)} ${num(297)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`);}
  objects[0]='<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>';
  objects[1]=`<< /Type /Pages /Kids [${pages.map(p=>`${p} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  let pdf='%PDF-1.4\n',offsets=[0];objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
  const xref=pdf.length;pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('');
  pdf+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
