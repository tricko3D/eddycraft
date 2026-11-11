import type {
  KiCadComponent, PhysicalFootprint, PhysicalGraphic, PhysicalPad,
} from './document';

export type FootprintLegendFace = 'component'|'solder';
export const FOOTPRINT_SURFACE_OFFSET_MM=0.075;

/** Local Y is measured outward from the mounted component side. The
 * componentFrame normal mirrors the two faces for underside mounting. */
export function footprintLegendLocalY(
  thicknessMm:number,face:FootprintLegendFace,
):number {
  return face==='component'
    ?FOOTPRINT_SURFACE_OFFSET_MM
    :-thicknessMm-FOOTPRINT_SURFACE_OFFSET_MM;
}

export type LegendTextRole = 'reference'|'value'|'number'|'net';
export type LegendTextAlign = 'left'|'center'|'right';

export interface LegendText {
  text:string;
  x:number;
  z:number;
  fontMm:number;
  align:LegendTextAlign;
  role:LegendTextRole;
}

export interface LegendStroke {
  /** Source footprint local X/Z in millimetres, not world-space. */
  points:[number,number][];
  widthMm:number;
}

export interface BacksideFootprintLegend {
  bounds:[number,number,number,number];
  outlines:LegendStroke[];
  pads: { x:number;z:number;rx:number;rz:number;rotationDeg:number }[];
  labels:LegendText[];
  sourceLayer:'F.SilkS'|'B.SilkS'|'F.Fab'|'B.Fab'|'bounds';
}

const TEXT_SIZE={reference:1.55,value:1.1,number:1.05,net:1.0};
const MAX_NET_LABEL=20;

function lineWidth(graphic:PhysicalGraphic):number {
  return Math.max(0.10,Math.min(0.35,graphic.strokeMm||0.13));
}

function arcPoints(start:[number,number],through:[number,number],end:[number,number]):[number,number][] {
  const [ax,ay]=start,[bx,by]=through,[cx,cy]=end;
  const twice=2*(ax*(by-cy)+bx*(cy-ay)+cx*(ay-by));
  if(Math.abs(twice)<1e-6) return [start,through,end];
  const aa=ax*ax+ay*ay,bb=bx*bx+by*by,cc=cx*cx+cy*cy;
  const ox=(aa*(by-cy)+bb*(cy-ay)+cc*(ay-by))/twice;
  const oy=(aa*(cx-bx)+bb*(ax-cx)+cc*(bx-ax))/twice;
  const r=Math.hypot(ax-ox,ay-oy);
  if(!Number.isFinite(r)||r<0.01||r>1000) return [start,through,end];
  const twoPi=Math.PI*2;
  const modulo=(v:number)=>(v%twoPi+twoPi)%twoPi;
  const from=Math.atan2(ay-oy,ax-ox);
  const throughAngle=Math.atan2(by-oy,bx-ox);
  const to=Math.atan2(cy-oy,cx-ox);
  const ccw=modulo(to-from);
  const throughCcW=modulo(throughAngle-from);
  const sweep=throughCcW<=ccw+0.0001 ? ccw : ccw-twoPi;
  const segments=Math.max(8,Math.min(60,Math.ceil(Math.abs(sweep)*r*2)));
  return Array.from({length:segments+1},(_,i)=>{
    const theta=from+sweep*i/segments;
    return [ox+Math.cos(theta)*r,oy+Math.sin(theta)*r] as [number,number];
  });
}

function outlineFromGraphic(graphic:PhysicalGraphic):LegendStroke|null {
  const pts=graphic.pointsMm;
  if(pts.length<2) return null;
  let points:[number,number][];
  switch(graphic.kind) {
    case 'rect': {
      const [a,b]=pts;
      points=[a,[b[0],a[1]],b,[a[0],b[1]],a];
      break;
    }
    case 'circle': {
      const [a,b]=pts;
      const r=Math.hypot(a[0]-b[0],a[1]-b[1]);
      points=Array.from({length:65},(_,i)=>{
        const theta=i*Math.PI/32;
        return [a[0]+Math.cos(theta)*r,a[1]+Math.sin(theta)*r] as [number,number];
      });
      break;
    }
    case 'arc': points=pts.length>=3?arcPoints(pts[0],pts[1],pts[2]):pts;break;
    case 'poly': points=[...pts,pts[0]];break;
    default:points=pts;
  }
  return {points,widthMm:lineWidth(graphic)};
}

function pinNet(component:KiCadComponent,number:string):string|null {
  const net=component.pins[number]?.trim();
  if(!net || /^unconnected[-_(]|^not connected$|^no net$/i.test(net)) return null;
  const displayed=net.replace(/^[/]+/, '');
  return displayed.length>MAX_NET_LABEL
    ?displayed.slice(0,MAX_NET_LABEL-1)+'…':displayed;
}
function textWidth(text:string,fontMm:number):number {
  // Conservative Arial/sans-serif estimate for crop bounds.
  return Math.max(fontMm,text.length*fontMm*0.65);
}
function labelBounds(label:LegendText):[number,number,number,number] {
  const w=textWidth(label.text,label.fontMm),h=label.fontMm*1.35;
  const x0=label.align==='left'?label.x:label.align==='right'?label.x-w:label.x-w/2;
  return [x0,label.z-h/2,x0+w,label.z+h/2];
}

/** Generated from the imported footprint, without mutating its native KiCad
 * silkscreen. Positioned on the component's OPPOSITE board face for wiring. */
export function buildBacksideFootprintLegend(
  footprint:PhysicalFootprint, component:KiCadComponent,
):BacksideFootprintLegend {
  const layers=['F.SilkS','B.SilkS','F.Fab','B.Fab'] as const;
  const chosen=layers.find(layer=>footprint.graphics.some(g=>g.layer===layer));
  const graphics=chosen
    ?footprint.graphics.filter(g=>g.layer===chosen)
    :[];
  const outlines=graphics.map(outlineFromGraphic).filter(
    (stroke):stroke is LegendStroke=>stroke!==null,
  );
  if(!outlines.length) {
    const [l,t,r,b]=footprint.boundsMm;
    outlines.push({
      widthMm:0.13,
      points:[[l,t],[r,t],[r,b],[l,b],[l,t]],
    });
  }
  const pads=footprint.pads.map((pad:PhysicalPad)=>({
    x:pad.atMm[0],z:pad.atMm[1],
    rx:pad.sizeMm[0]/2,rz:pad.sizeMm[1]/2,
    rotationDeg:pad.rotationDeg,
  }));
  const labels:LegendText[]=[];
  const [left,top,right,bottom]=footprint.boundsMm;
  const midpointX=(left+right)/2,midpointZ=(top+bottom)/2;
  for(const pad of footprint.pads) {
    const number=pad.number.trim();
    if(!number) continue;
    // Number both electrical and mechanical pad instances, but put the text
    // beside rather than over the actual drilled hole or solder fillet.
    const x=pad.atMm[0],z=pad.atMm[1];
    const horizontal=Math.abs(x-midpointX)>=0.75;
    const side=horizontal?(x<midpointX?-1:1):0;
    const vertical=side===0?(z<midpointZ?-1:1):0;
    const offset=Math.max(0.8,Math.min(1.1,pad.sizeMm[0]/2+0.3));
    if(side) {
      labels.push({
        text:number,x:x+side*offset,z,
        fontMm:TEXT_SIZE.number,align:side<0?'right':'left',role:'number',
      });
      const net=pinNet(component,number);
      if(net) labels.push({
        text:net,x:x+side*(offset+textWidth(number,TEXT_SIZE.number)+0.42),
        z,fontMm:TEXT_SIZE.net,align:side<0?'right':'left',role:'net',
      });
    } else {
      labels.push({
        text:number,x,z:z+vertical*offset,
        fontMm:TEXT_SIZE.number,align:'center',role:'number',
      });
      const net=pinNet(component,number);
      if(net) labels.push({
        text:net,x,z:z+vertical*(offset+1.03),
        fontMm:TEXT_SIZE.net,align:'center',role:'net',
      });
    }
  }

  // Footprint reference and value remain outside the body outline, keeping
  // the hole coordinates unobscured even for a small two-pin resistor.
  labels.push({
    text:component.reference,x:midpointX,z:top-1.45,
    fontMm:TEXT_SIZE.reference,align:'center',role:'reference',
  });
  if(component.value.trim() && component.value!==component.reference) labels.push({
    text:component.value.length>25?component.value.slice(0,24)+'…':component.value,
    x:midpointX,z:bottom+1.45,
    fontMm:TEXT_SIZE.value,align:'center',role:'value',
  });

  let minX=left,minZ=top,maxX=right,maxZ=bottom;
  const include=(x:number,z:number)=>{
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);
    minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  };
  for(const stroke of outlines) for(const [x,z] of stroke.points) include(x,z);
  for(const pad of pads) {
    const e=Math.max(pad.rx,pad.rz);
    include(pad.x-e,pad.z-e);include(pad.x+e,pad.z+e);
  }
  for(const label of labels) {
    const [l,t,r,b]=labelBounds(label);
    include(l,t);include(r,b);
  }
  const margin=0.65;
  return {
    bounds:[minX-margin,minZ-margin,maxX+margin,maxZ+margin],
    outlines,pads,labels,
    sourceLayer:chosen??'bounds',
  };
}
