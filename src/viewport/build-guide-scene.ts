import type {ProjectDocument} from '../domain/document';
import type {projectBuild} from '../domain/build-guide/projection';
import {buildJointKey, deriveBuildSource} from '../domain/build-guide/source';

export type BuildProjection = ReturnType<typeof projectBuild>;

export function buildGuideSolderSites(project: ProjectDocument, build: BuildProjection,
  layers: {components: boolean; wires: boolean},
) {
  if (!build.completedSolderJointIds.size) return [];
  const source = deriveBuildSource(project);
  const boards = new Map(source.boards.map(board => [board.id, board]));
  return [...source.contactsByHole.values()].flatMap(contacts => {
    const {boardId, hole} = contacts[0];
    const board = boards.get(boardId);
    if (!board || !build.completedSolderJointIds.has(buildJointKey(boardId, hole, 'bottom'))) return [];
    const visible = contacts.some(contact => contact.kind === 'pin'
      ? layers.components && build.installedComponentIds.has(contact.componentId)
      : layers.wires);
    return visible ? [{board, hole}] : [];
  });
}
