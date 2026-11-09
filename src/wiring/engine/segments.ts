import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {equal,orthogonal,simplify,onSegment} from './geometry';
import {validateWireProposal} from './collisions';
import type {ProjectDocument} from '../../domain/document';

/** Adjacent elbows are reconstructed from their original outer vertices.
 * This avoids diagonal stretches caused by translating the two ends alone. */
export function displaceSegment(
  wire:PhysicalWire,
  index:number,
  displacement:Vec3,
  _others:readonly PhysicalWire[],
):PhysicalWire|null {
  if(!Number.isInteger(index)||index<1||index>=wire.points.length-1 ||
    !displacement.every(Number.isFinite))return null;
  const a=wire.points[index],b=wire.points[index+1];
  if(!orthogonal(a,b))return null;
  const newA:Vec3=[a[0]+displacement[0],a[1]+displacement[1],a[2]+displacement[2]];
  const newB:Vec3=[b[0]+displacement[0],b[1]+displacement[1],b[2]+displacement[2]];
  // Only one axis may be moved per drag, and not along the segment itself.
  const axis=[0,1,2].find(k=>Math.abs(a[k]-b[k])>1e-5)!;
  if(Math.abs(displacement[axis])>1e-5 ||
    displacement.filter(n=>Math.abs(n)>1e-5).length!==1)return null;
  const previous=wire.points[index-1];
  const following=wire.points[index+2];
  // A last segment has no following elbow when its endpoint is open.
  // That free tip is allowed to translate; only a connected end is fixed.
  if(!previous||(!following&&wire.end.kind==='connected'))return null;

  // Preserve the *original* elevated elbows when a perpendicular drag would
  // otherwise make a diagonal with an anchored lead. Connecting at the pad
  // surface instead would create a new wire section through the substrate.
  // In a straight lead-run-lead wire this yields:
  // pad -> original elbow -> offset elbow -> offset run ->
  // original elbow -> pad.
  // Existing aligned neighbours still extend/contract without extra bends.
  const needsLeadingElbow=!orthogonal(previous,newA)&&!equal(previous,newA);
  const needsTrailingElbow=following!==undefined&&
    !orthogonal(newB,following)&&!equal(newB,following);
  const points:Vec3[]=[
    ...wire.points.slice(0,index),
    ...(needsLeadingElbow?[a]:[]),
    newA,newB,
    ...(needsTrailingElbow?[b]:[]),
    ...wire.points.slice(index+2),
  ];
  const normalized=simplify(points);
  if(normalized.length<2)return null;
  if(!equal(normalized[0],wire.points[0]))return null;
  if(wire.end.kind==='connected'&&!equal(normalized.at(-1)!,wire.points.at(-1)!))
    return null;
  const result={...wire,points:normalized};
  return result.points.some((p,i)=>i>0&&!orthogonal(result.points[i-1],p))?null:result;
}
/** Translate several selected sections as one rigid shape. Unselected
 * sections keep their positions; only boundary elbows are reconstructed.
 * Disjoint selections use descending span order so original section indices
 * remain stable while later boundary joints are inserted.
 */
export function displaceSegmentGroup(
  wire:PhysicalWire,
  selectedIndices:readonly number[],
  displacement:Vec3,
  _others:readonly PhysicalWire[],
):PhysicalWire|null {
  const indices=[...new Set(selectedIndices)].sort((a,b)=>a-b);
  if(!indices.length||!displacement.every(Number.isFinite)||
    displacement.filter(n=>Math.abs(n)>1e-5).length!==1)return null;
  if(indices.some(index=>!Number.isInteger(index)||index<1||
    index>=wire.points.length-1 ||
    (wire.end.kind==='connected'&&index===wire.points.length-2)))return null;
  if(indices.length===1)return displaceSegment(wire,indices[0],displacement,_others);

  const spans:{first:number;last:number}[]=[];
  for(const index of indices){
    const previous=spans.at(-1);
    if(previous&&previous.last===index-1)previous.last=index;
    else spans.push({first:index,last:index});
  }
  let points:Vec3[]=[...wire.points];
  for(const {first,last} of spans.reverse()){
    const translated=points.slice(first,last+2).map((p):Vec3=>[
      p[0]+displacement[0],p[1]+displacement[1],p[2]+displacement[2],
    ]);
    const previous=points[first-1],following=points[last+2];
    if(!previous||(wire.end.kind==='connected'&&!following))return null;
    const originalFirst=points[first],originalLast=points[last+1];
    const leading=(!orthogonal(previous,translated[0])&&
      !equal(previous,translated[0]))?[originalFirst]:[];
    const trailing=following&&!orthogonal(translated.at(-1)!,following)&&
      !equal(translated.at(-1)!,following)?[originalLast]:[];
    points=[...points.slice(0,first),...leading,...translated,
      ...trailing,...points.slice(last+2)];
  }
  points=simplify(points);
  if(points.length<2||!equal(points[0],wire.points[0])||
    (wire.end.kind==='connected'&&!equal(points.at(-1)!,wire.points.at(-1)!))||
    points.some((point,i)=>i>0&&!orthogonal(points[i-1],point)))return null;
  return {...wire,points};
}

/** Translate arbitrary selected bend vertices as one rigid operation.
 * Boundary jogs are inserted only where the moved selection meets fixed
 * adjacent sections. The first physical anchor and any connected endpoint
 * remain immovable.
 */
export function displaceVertices(
  wire:PhysicalWire,
  selectedIndices:readonly number[],
  delta:Vec3,
):PhysicalWire|null {
  const selected=[...new Set(selectedIndices)].sort((a,b)=>a-b);
  const axis=delta.findIndex(n=>Math.abs(n)>1e-5);
  if(axis<0||delta.filter(n=>Math.abs(n)>1e-5).length!==1||
    selected.length===0||!delta.every(Number.isFinite)||selected.some(i=>
      !Number.isInteger(i)||i<1||i>=wire.points.length-1))return null;
  // A point inserted in the middle of a straight run should reshape a
  // *broad* section of that run. The old 1 mm local jog created two extremely
  // cramped elbows at the edited cube. Keep the original outside vertices in
  // place and build a wide offset plateau spanning half of each neighbouring
  // section. Preserve the chosen vertex as an editable collinear point on
  // that plateau until Save & Merge All.
  if(selected.length===1){
    const index=selected[0];
    const left=wire.points[index-1],original=wire.points[index];
    const right=wire.points[index+1];
    const mainAxis=[0,1,2].find(k=>Math.abs(original[k]-left[k])>1e-5);
    if(mainAxis!==undefined&&mainAxis!==axis&&
      [0,1,2].every(k=>k===mainAxis||
        (Math.abs(original[k]-left[k])<1e-5&&
         Math.abs(right[k]-original[k])<1e-5))&&
      (original[mainAxis]-left[mainAxis])*
      (right[mainAxis]-original[mainAxis])>0){
      const lengthLeft=Math.abs(original[mainAxis]-left[mainAxis]);
      const lengthRight=Math.abs(right[mainAxis]-original[mainAxis]);
      const minShoulder=wire.diameterMm+.12;
      if(lengthLeft/2<minShoulder||lengthRight/2<minShoulder)return null;
      const leftShoulder:[number,number,number]=[
        original[0],original[1],original[2],
      ];
      const rightShoulder:[number,number,number]=[
        original[0],original[1],original[2],
      ];
      leftShoulder[mainAxis]-=
        Math.sign(original[mainAxis]-left[mainAxis])*lengthLeft/2;
      rightShoulder[mainAxis]+=
        Math.sign(right[mainAxis]-original[mainAxis])*lengthRight/2;
      const offset=(p:Vec3):Vec3=>[
        p[0]+delta[0],p[1]+delta[1],p[2]+delta[2],
      ];
      const moved=offset(original);
      const points=simplify([
        ...wire.points.slice(0,index),
        leftShoulder,offset(leftShoulder),moved,
        offset(rightShoulder),rightShoulder,
        ...wire.points.slice(index+1),
      ]);
      // simplify collapses the chosen point because it is on the offset
      // section. Put it back as an editable vertex at its new location.
      const segment=points.findIndex((p,i)=>
        i<points.length-1&&
        !equal(moved,p)&&!equal(moved,points[i+1])&&
        onSegment(moved,p,points[i+1]));
      if(segment<0)return null;
      points.splice(segment+1,0,moved);
      if(points.length<2||!equal(points[0],wire.points[0])||
        (wire.end.kind==='connected'&&!equal(points.at(-1)!,wire.points.at(-1)!))||
        points.some((point,i)=>i>0&&!orthogonal(points[i-1],point)))return null;
      return {...wire,points};
    }
  }
  const spans:{first:number;last:number}[]=[];
  for(const i of selected){
    const prev=spans.at(-1);
    if(prev&&prev.last+1===i)prev.last=i;
    else spans.push({first:i,last:i});
  }
  let points:Vec3[]=wire.points.map(p=>[p[0],p[1],p[2]]);
  for(const {first,last} of spans.reverse()){
    const moved=points.slice(first,last+1).map((p):Vec3=>[
      p[0]+delta[0],p[1]+delta[1],p[2]+delta[2],
    ]);
    const left=points[first-1],right=points[last+1];
    if(!left||!right)return null;
    const lead:[number,number,number]=[left[0],left[1],left[2]];
    const trail:[number,number,number]=[right[0],right[1],right[2]];
    // Retain an elevated elbow at an anchored lead boundary so a sideways
    // vertex drag never introduces a new horizontal section at board level.
    const incoming=points[first];
    const outgoing=points[last];
    const boundaryNearAnchor=first===1&&axis!==1;
    const farBoundaryNearAnchor=last===points.length-2&&axis!==1;
    lead[axis]=moved[0][axis];
    trail[axis]=moved.at(-1)![axis];
    const leadingPoint:Vec3=boundaryNearAnchor?incoming:lead;
    const trailingPoint:Vec3=farBoundaryNearAnchor?outgoing:trail;
    points=[
      ...points.slice(0,first),
      ...(!orthogonal(left,moved[0])&&!equal(left,moved[0])?[leadingPoint]:[]),
      ...moved,
      ...(!orthogonal(moved.at(-1)!,right)&&!equal(moved.at(-1)!,right)
        ?[trailingPoint]:[]),
      ...points.slice(last+1),
    ];
  }
  const normalized=simplify(points);
  if(normalized.length<2||
    !equal(normalized[0],wire.points[0])||
    (wire.end.kind==='connected'&&!equal(normalized.at(-1)!,wire.points.at(-1)!))||
    normalized.some((p,i)=>i>0&&!orthogonal(normalized[i-1],p)))return null;
  return {...wire,points:normalized};
}

export function signedElevationLevels(
  deltaMm:number,diameterMm:number,clearanceMm=.12,
):number {
  const step=diameterMm+clearanceMm;
  return Math.round(deltaMm/step);
}

/** The cursor intersects the tube surface, so project it to the actual
 * conductor centreline. The returned vertex is committed immediately by
 * the S insertion action and remains editable until Save & Merge All.
 */
export function vertexAtSegment(
  wire:PhysicalWire,index:number,hit:Vec3,
):Vec3|null {
  if(!Number.isInteger(index)||index<0||index>=wire.points.length-1||
    !hit.every(Number.isFinite))return null;
  const a=wire.points[index],b=wire.points[index+1];
  const d:Vec3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
  const length=Math.hypot(...d);
  if(length<1e-5)return null;
  const projection=((hit[0]-a[0])*d[0]+(hit[1]-a[1])*d[1]+
    (hit[2]-a[2])*d[2])/(length*length);
  const minimum=Math.max(wire.diameterMm*.65,.22)/length;
  if(projection<=minimum||projection>=1-minimum)return null;
  return [
    a[0]+projection*d[0],a[1]+projection*d[1],
    a[2]+projection*d[2],
  ];
}
export function previewInsertedVertex(
  wire:PhysicalWire,index:number,point:Vec3,
):PhysicalWire|null {
  const projected=vertexAtSegment(wire,index,point);
  if(!projected||Math.hypot(
    projected[0]-point[0],projected[1]-point[1],
    projected[2]-point[2])>.04)return null;
  return {...wire,points:[
    ...wire.points.slice(0,index+1),projected,...wire.points.slice(index+1),
  ]};
}

export function insertBend(project:ProjectDocument,wire:PhysicalWire,index:number,
  others:readonly PhysicalWire[]):PhysicalWire|null {
  if(!Number.isInteger(index)||index<0||index>=wire.points.length-1)return null;
  const a=wire.points[index],b=wire.points[index+1];
  const midpoint:Vec3=[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
  const candidate={...wire,points:[...wire.points.slice(0,index+1),
    midpoint,...wire.points.slice(index+1)]};
  return validateWireProposal(project,candidate,others).length?null:candidate;
}
export function removeBend(project:ProjectDocument,wire:PhysicalWire,index:number,
  others:readonly PhysicalWire[]):PhysicalWire|null {
  const vertex=Math.min(wire.points.length-2,index+1);
  if(vertex<=0||vertex>=wire.points.length-1)return null;
  const candidate={...wire,points:wire.points.filter((_,i)=>i!==vertex)};
  if(candidate.points.some((p,i)=>i>0&&!orthogonal(candidate.points[i-1],p)))return null;
  return validateWireProposal(project,candidate,others).length?null:candidate;
}
