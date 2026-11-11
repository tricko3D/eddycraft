import type {ProjectDocument} from '../../domain/document';
import {componentWorldMeshes} from '../../domain/mesh-collisions';
import {useModelAssets} from '../../viewport/model-assets';
import type {ComponentObstacle} from '../engine/collisions';

/** Model-space AABBs converted to world-space millimetres by the same
 * transform engine that draws component collision overlays. The expensive
 * traversal is cached for each immutable project and model-record snapshot,
 * keeping pointer previews and final commits on one consistent obstacle set.
 */
let previous: {
  project:ProjectDocument;
  records:ReturnType<typeof useModelAssets.getState>['records'];
  obstacles:ComponentObstacle[];
}|null=null;

export function componentObstacles(project:ProjectDocument):readonly ComponentObstacle[] {
  const records=useModelAssets.getState().records;
  if(previous?.project===project&&previous.records===records)return previous.obstacles;
  const obstacles:ComponentObstacle[]=[];
  for(const placement of project.placements??[]){
    const component=componentWorldMeshes(project,placement,records);
    if(!component||component.bounds.isEmpty())continue;
    // Never replace an entire multi-part component with one giant AABB.
    // Such a box marks the real air gaps between header pins, heatsinks and
    // modules as solid, even when a wire fits through those gaps. Each mesh
    // remains conservatively enclosed by its own world-space bounding box.
    for(const mesh of component.meshes){
      if(mesh.bounds.isEmpty())continue;
      // Keep the pin cutouts in a combined body/pin mesh. Replacing these
      // pieces with one enclosing box would fill the cutouts back in.
      for(const bounds of mesh.wireBounds??[mesh.bounds]){
        if(bounds.isEmpty())continue;
        obstacles.push({
          componentId:component.id,
          min:[bounds.min.x,bounds.min.y,bounds.min.z],
          max:[bounds.max.x,bounds.max.y,bounds.max.z],
        });
      }
    }
  }
  previous={project,records,obstacles};
  return obstacles;
}

