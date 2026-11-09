import type {Vec3} from '../../domain/geometry';

export const EPS=1e-5;
export const length=(v:readonly number[])=>Math.hypot(...v);
export function delta(a:Vec3,b:Vec3):Vec3 {
  return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
}
export function equal(a:Vec3,b:Vec3,epsilon=EPS):boolean {
  return length(delta(a,b))<=epsilon;
}
export function orthogonal(a:Vec3,b:Vec3):boolean {
  const d=delta(a,b);
  return d.filter(n=>Math.abs(n)>EPS).length===1;
}
export function simplify(points:readonly Vec3[]):Vec3[] {
  const clean:Vec3[]=[];
  for(const point of points){
    if(clean.length&&equal(clean.at(-1)!,point))continue;
    clean.push([point[0],point[1],point[2]]);
    while(clean.length>=3){
      const a=clean.at(-3)!,b=clean.at(-2)!,c=clean.at(-1)!;
      if(!orthogonal(a,b)||!orthogonal(b,c))break;
      const ab=delta(b,a),bc=delta(c,b);
      const i=ab.findIndex(n=>Math.abs(n)>EPS);
      const j=bc.findIndex(n=>Math.abs(n)>EPS);
      if(i!==j||ab[i]*bc[j]<0)break;
      clean.splice(clean.length-2,1);
    }
  }
  return clean;
}
export function closestSegmentDistance(a:Vec3,b:Vec3,c:Vec3,d:Vec3):number {
  const u=delta(b,a),v=delta(d,c),w=delta(a,c);
  const dot=(x:Vec3,y:Vec3)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
  const aa=dot(u,u),bb=dot(u,v),cc=dot(v,v),dd=dot(u,w),ee=dot(v,w);
  if(aa<EPS*EPS||cc<EPS*EPS)return Infinity;
  const den=aa*cc-bb*bb;
  let s=den>EPS?Math.max(0,Math.min(1,(bb*ee-cc*dd)/den)):0;
  let t=Math.max(0,Math.min(1,(bb*s+ee)/cc));
  s=Math.max(0,Math.min(1,(bb*t-dd)/aa));
  t=Math.max(0,Math.min(1,(bb*s+ee)/cc));
  const p:Vec3=[a[0]+s*u[0],a[1]+s*u[1],a[2]+s*u[2]];
  const q:Vec3=[c[0]+t*v[0],c[1]+t*v[1],c[2]+t*v[2]];
  return length(delta(p,q));
}
export function onSegment(point:Vec3,a:Vec3,b:Vec3,epsilon=.001):boolean {
  const ab=delta(b,a),ap=delta(point,a);
  const ab2=ab.reduce((v,n)=>v+n*n,0);
  if(ab2<EPS*EPS)return false;
  const t=Math.max(0,Math.min(1,ap.reduce((v,n,i)=>v+n*ab[i],0)/ab2));
  const projection:Vec3=[a[0]+t*ab[0],a[1]+t*ab[1],a[2]+t*ab[2]];
  return length(delta(point,projection))<=epsilon;
}
