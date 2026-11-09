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
    obstacles.push({
      componentId:component.id,
      min:[component.bounds.min.x,component.bounds.min.y,component.bounds.min.z],
      max:[component.bounds.max.x,component.bounds.max.y,component.bounds.max.z],
    });
  }
  previous={project,records,obstacles};
  return obstacles;
}
