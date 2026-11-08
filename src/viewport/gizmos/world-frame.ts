import type {BoardInstance} from '../../domain/document';
import {boardToWorldXZ} from '../../domain/geometry/board-frames';
import type {GizmoLayout} from '../component-gizmo-layout';

type Vec3=[number,number,number];

/** Editor manipulators exist in assembly-world coordinates. Rendered models
 * remain children of their owning board; gizmos are NOT board children. */
export function worldGizmoLayout(board:BoardInstance,layout:GizmoLayout):GizmoLayout {
  const world=(position:Vec3):Vec3=>{
    const [x,z]=boardToWorldXZ(board,position[0],position[2]);
    return [x,position[1],z];
  };
  return {...layout,center:world(layout.center),base:world(layout.base),
    top:world(layout.top)};
}

/** Every group uses one compact handle layout regardless of component count
 * or spread. Its location is the world-space centroid, with vertical
 * affordances above the tallest selected model. */
export function groupGizmoLayout(members:readonly GizmoLayout[]):GizmoLayout|null {
  if(!members.length)return null;
  const avg=(coordinate:0|2)=>members.reduce((sum,l)=>
    sum+l.center[coordinate],0)/members.length;
  const x=avg(0),z=avg(2);
  // A mixed selection inherits the first member's reference board face.
  // Ring and translation controls must stay coplanar, including in groups.
  const centerY=members[0].center[1];
  const topY=Math.max(...members.map(m=>m.top[1]));
  return {center:[x,centerY,z],base:[x,centerY,z],top:[x,topY+1,z],
    radius:8};
}
