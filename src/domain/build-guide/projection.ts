import type {BuildPlan} from './planner';
import type {BuildSession} from './session';

export function projectBuild(plan: BuildPlan, session: BuildSession, previewOperationId?: string) {
  const recorded = new Set(session.completedOperationIds);
  const completed = new Set<string>();
  const installedComponentIds = new Set<string>();
  const installedWireIds = new Set<string>();
  const completedBridges = new Map<string, 'thin-wire' | 'solder-only'>();
  const completedTwistJointIds = new Set<string>();
  const completedSolderJointIds = new Set<string>();

  for (const step of plan.operations) {
    if (!recorded.has(step.id) || step.prerequisites.some(id => !completed.has(id))) continue;
    completed.add(step.id);
    if (step.kind === 'install-component') installedComponentIds.add(step.componentId!);
    if (step.kind === 'install-wires') for (const id of step.wireIds!) installedWireIds.add(id);
    if (step.kind === 'make-bridge') {
      const [id] = step.wireIds!;
      completedBridges.set(id, step.bridgeMethod!);
      if (step.bridgeMethod === 'thin-wire') installedWireIds.add(id);
    }
    if (step.kind === 'twist') completedTwistJointIds.add(step.jointKey!);
    if (step.kind === 'solder') completedSolderJointIds.add(step.jointKey!);
  }

  return {installedComponentIds, installedWireIds, completedBridges, completedTwistJointIds, completedSolderJointIds,
    preview: plan.operations.find(step => step.id === previewOperationId)};
}
