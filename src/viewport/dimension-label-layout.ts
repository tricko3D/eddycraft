export interface ScreenLabel {x:number; y:number; width:number; height:number}

/** Place the small set of dimension labels at the nearest free screen lane.
 * Recompute from anchors, not last frame's displacement, so orbit is stable. */
export function layoutDimensionLabels(labels:readonly ScreenLabel[], width:number, height:number):ScreenLabel[] {
  const placed:ScreenLabel[]=[];
  const gap=5, margin=5;
  for (const label of labels) {
    const clamp=(x:number,y:number):ScreenLabel=>({...label,
      x:Math.max(label.width/2+margin,Math.min(width-label.width/2-margin,x)),
      y:Math.max(label.height/2+margin,Math.min(height-label.height/2-margin,y))});
    const overlaps=(a:ScreenLabel,b:ScreenLabel)=>
      Math.abs(a.x-b.x)<(a.width+b.width)/2+gap &&
      Math.abs(a.y-b.y)<(a.height+b.height)/2+gap;
    const candidates=[clamp(label.x,label.y)];
    for(let lane=1;lane<=labels.length+1;lane++) {
      for(const sign of [-1,1]) candidates.push(clamp(label.x,label.y+sign*lane*(label.height+gap)));
    }
    placed.push(candidates.find(candidate=>placed.every(other=>!overlaps(candidate,other))) ?? candidates[0]);
  }
  return placed;
}
