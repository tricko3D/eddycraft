import type {Vec3} from '../geometry';
import type {PhysicalWire,WireAnchor} from '../../wiring/model/wire';

export const TWIST_PREVIEW_OFFSET_Y_MM=-4;

/** Frame the insulated strands held below the board before installation.
 * Limit focus to the first revealMm of each prepared wire at this joint. */
export function twistFocusPoints(wires:readonly PhysicalWire[],joint:WireAnchor,
  revealMm=12):Vec3[] {
  const atJoint=(anchor:WireAnchor)=>anchor.boardId===joint.boardId&&
    anchor.face===joint.face&&anchor.hole.column===joint.hole.column&&
    anchor.hole.row===joint.hole.row;
  const lifted=(p:readonly number[]):Vec3=>[p[0],p[1]+TWIST_PREVIEW_OFFSET_Y_MM,p[2]];
  const focus:Vec3[]=[];
  for(const wire of wires){
    const start=atJoint(wire.start);
    const end=wire.end.kind==='connected'&&atJoint(wire.end.anchor);
    if(!start&&!end)continue;
    const points=start?wire.points:[...wire.points].reverse();
    focus.push(lifted(points[0]));
    let remaining=Math.max(0,revealMm);
    for(let i=1;i<points.length&&remaining>0;i++){
      const from=points[i-1],to=points[i];
      const length=Math.hypot(to[0]-from[0],to[1]-from[1],to[2]-from[2]);
      if(length<1e-6)continue;
      const ratio=Math.min(1,remaining/length);
      focus.push(lifted([
        from[0]+(to[0]-from[0])*ratio,
        from[1]+(to[1]-from[1])*ratio,
        from[2]+(to[2]-from[2])*ratio,
      ]));
      remaining-=length;
    }
  }
  return focus;
}

export function twistDemoFrame(time:number) {
  const ease=(value:number)=>{
    const t=Math.max(0,Math.min(1,value));
    return t*t*(3-2*t);
  };
  return {separation:0.75*(1-ease((time-0.08)/0.32)),
    turns:ease((time-0.42)/0.50)};
}
