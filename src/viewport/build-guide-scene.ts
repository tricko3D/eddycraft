import {sharedWireEnds} from '../wiring/engine/shared-wire-ends';
import type {ProjectDocument} from '../domain/document';
import {planBuild} from '../domain/build-guide/planner';
import {projectBuild} from '../domain/build-guide/projection';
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

export type BuildPreviewMode = 'empty' | 'partial' | 'complete';

export function buildGuidePreview(project: ProjectDocument, mode: BuildPreviewMode) {
  const bridgeMethods = new Map(project.wires.filter(wire => wire.solderBridgeStart)
    .map(wire => [wire.id, 'solder-only'] as const));
  const plan = planBuild(project, {bridgeMethods});
  const firstWire = plan.operations.findIndex(step => step.kind === 'install-wires');
  const firstInstallation = firstWire >= 0 ? firstWire :
    plan.operations.findIndex(step => step.kind === 'install-component');
  const operations = mode === 'empty' ? [] :
    mode === 'partial' ? plan.operations.slice(0, firstInstallation + 1) : plan.operations;
  return projectBuild(plan, {completedOperationIds: operations.map(step => step.id)});
}

export function buildGuideWireLayers(project: ProjectDocument, build: BuildProjection) {
  return {
    installed: project.wires.filter(wire => build.installedWireIds.has(wire.id)),
    solderBridges: project.wires.filter(wire => build.completedBridges.get(wire.id) === 'solder-only'),
  };
}

/** Design review exposes the saved scene without recording construction. */
export function buildGuideReview(source: ReturnType<typeof deriveBuildSource>): BuildProjection {
  const installedWireIds = new Set<string>();
  const completedBridges: BuildProjection['completedBridges'] = new Map();
  for (const {wire} of source.wires) {
    if (wire.solderBridgeStart) completedBridges.set(wire.id, 'solder-only');
    else installedWireIds.add(wire.id);
  }
  return {
    installedComponentIds: new Set(source.components.map(item => item.placement.componentId)),
    installedWireIds, completedBridges,
    completedTwistJointIds: new Set(sharedWireEnds(source.wires.map(item => item.wire))
      .map(({anchor}) => buildJointKey(anchor.boardId, anchor.hole, anchor.face))),
    completedSolderJointIds: new Set([...source.contactsByHole.values()].map(([contact]) =>
      buildJointKey(contact.boardId, contact.hole, 'bottom'))),
    unconfirmed: {componentIds:new Set<string>(),wireIds:new Set<string>(),
      bridgeIds:new Set<string>(),solderJointIds:new Set<string>()},
    preview: undefined,
  };
}
