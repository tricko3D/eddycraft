import type {BuildPlan} from './planner';
import type {BuildSession} from './session';

export function projectBuild(plan: BuildPlan, session: BuildSession, previewOperationId?: string, includeEarlier = false) {
  const recorded = new Set(session.completedOperationIds);
  const previewIndex=plan.operations.findIndex(step=>step.id===previewOperationId);
  const unconfirmed = {
    componentIds:new Set<string>(), wireIds:new Set<string>(),
    bridgeIds:new Set<string>(), solderJointIds:new Set<string>(),
  };
  const wireById = new Map(plan.source.wires.map(part=>[part.wire.id,part]));
  const installedComponentIds = new Set<string>();
  const installedWireIds = new Set<string>();
  const completedBridges = new Map<string, 'thin-wire' | 'solder-only'>();
  const completedTwistJointIds = new Set<string>();
  const completedSolderJointIds = new Set<string>();

  const confirmedJoints = new Set<string>();
  for (const [index,step] of plan.operations.entries()) {
    const confirmed=recorded.has(step.id);
    // Historical playback is strictly a prefix, even when future work is checked.
    // Without a cursor, retain the ledger projection used for final inspection.
    if (includeEarlier ? index >= previewIndex : !confirmed) continue;
    if (step.kind === 'install-component') {
      installedComponentIds.add(step.componentId!);
      if (!confirmed) unconfirmed.componentIds.add(step.componentId!);
    }
    if (step.kind === 'install-wires') for (const id of step.wireIds!) {
      installedWireIds.add(id);
      if (!confirmed) unconfirmed.wireIds.add(id);
    }
    if (step.kind === 'make-bridge') {
      const [id] = step.wireIds!;
      completedBridges.set(id, step.bridgeMethod!);
      const bridge=wireById.get(id);
      if (!confirmed) unconfirmed.bridgeIds.add(id);
      for (const site of [bridge?.bridgeStart,bridge?.end]) {
        if (!site) continue;
        completedSolderJointIds.add(site.faceKey);
        if (confirmed) confirmedJoints.add(site.faceKey);
      }
      if (step.bridgeMethod === 'thin-wire') {
        installedWireIds.add(id);
        if (!confirmed) unconfirmed.wireIds.add(id);
      }
    }
    if (step.kind === 'twist') completedTwistJointIds.add(step.jointKey!);
    if (step.kind === 'solder') {
      completedSolderJointIds.add(step.jointKey!);
      if (confirmed) confirmedJoints.add(step.jointKey!);
    }
  }

  for (const key of completedSolderJointIds) {
    if (!confirmedJoints.has(key)) unconfirmed.solderJointIds.add(key);
  }
  return {unconfirmed,installedComponentIds, installedWireIds, completedBridges, completedTwistJointIds, completedSolderJointIds,
    preview: previewIndex>=0 ? plan.operations[previewIndex] : undefined};
}

