import type {ProjectDocument} from '../document';
import {sharedWireEnds} from '../../wiring/engine/shared-wire-ends';
import {buildJointKey, deriveBuildSource} from './source';

export type BuildOperationKind =
  | 'align' | 'install-component' | 'cut' | 'strip' | 'mark' | 'bend'
  | 'twist' | 'install-wires' | 'flip-to-solder' | 'solder' | 'make-bridge';

type BridgeMethod = 'thin-wire' | 'solder-only';

export interface BuildOperation {
  id: string;
  taskId: string;
  kind: BuildOperationKind;
  prerequisites: readonly string[];
  componentId?: string;
  wireIds?: readonly string[];
  jointKey?: string;
  bendVertex?: number;
  bridgeMethod?: BridgeMethod;
}

export interface BuildTask {
  id: string;
  kind: 'component' | 'wire';
  label: string;
  operationIds: readonly string[];
}

export interface BuildPlan {
  source: ReturnType<typeof deriveBuildSource>;
  tasks: readonly BuildTask[];
  operations: readonly BuildOperation[];
  blocked: readonly {sourceKey: string; reason: string}[];
}

export interface BuildPlanChoices {
  bridgeMethods?: ReadonlyMap<string, BridgeMethod>;
  earlyWires?: readonly {wireId: string; componentId: string}[];
}

export function planBuild(project: ProjectDocument, choices: BuildPlanChoices = {}): BuildPlan {
  const source = deriveBuildSource(project);
  const tasks = new Map<string, BuildTask & {operationIds: string[]}>();
  const operations: BuildOperation[] = [];
  const blocked: BuildPlan['blocked'][number][] = [];
  const componentInstall = new Map<string, BuildOperation>();
  const unsupportedHoles = new Set<string>();
  const prepared = new Map<string, BuildOperation>();
  const wireInstall = new Map<string, BuildOperation>();
  const jointTwists = new Map<string, BuildOperation>();
  const wireSource = new Map(source.wires.map(entry => [entry.wire.id, entry]));
  const bridges = new Map<string, {taskId: string; method: BridgeMethod; jointKeys: readonly string[]; cut?: BuildOperation}>();
  const bundleByWire = new Map<string, Set<string>>();

  function add(taskId: string, kind: BuildOperationKind,
    details: Omit<BuildOperation, 'id' | 'taskId' | 'kind' | 'prerequisites'>,
    after: readonly BuildOperation[] = [],
  ) {
    const operation: BuildOperation = {
      id: JSON.stringify([taskId, kind, details.jointKey ?? details.bendVertex ?? null,
        kind === 'install-wires' || kind === 'twist' ? details.wireIds : null,
        ...(details.bridgeMethod ? [details.bridgeMethod] : [])]),
      taskId, kind, ...details,
      prerequisites: [...new Set(after.map(step => step.id))],
    };
    tasks.get(taskId)!.operationIds.push(operation.id);
    operations.push(operation);
    return operation;
  }

  for (const {key, component, footprint, placement, board, unattachedPadIndices} of source.components) {
    const componentId = placement.componentId;
    tasks.set(key, {id: key, kind: 'component',
      label: component ? [component.reference, component.value].filter(Boolean).join(' ') : componentId,
      operationIds: []});
    if (!component || !footprint || !board || unattachedPadIndices.length) {
      blocked.push({sourceKey: key, reason: 'Component placement or through-hole pin data is incomplete.'});
      continue;
    }
    const align = add(key, 'align', {componentId});
    componentInstall.set(componentId, add(key, 'install-component', {componentId}, [align]));
  }

  for (const {key, label, wire, start, end, bridgeStart, supportsBottomWiring, preparation} of source.wires) {
    tasks.set(key, {id: key, kind: 'wire', label, operationIds: []});
    const bridgeMethod = choices.bridgeMethods?.get(wire.id);
    const standaloneBridge = bridgeStart?.located && end?.located &&
      bridgeStart.faceKey === start.faceKey && end.faceKey !== start.faceKey && wire.points.length === 2;
    const reason = !supportsBottomWiring ? 'This guide supports underside wiring.' :
      bridgeStart && (!standaloneBridge || !bridgeMethod)
        ? 'The adjacent-pad bridge method needs a supported build operation.' :
      !start.located || !end?.located ? 'A drilled-hole wire endpoint is missing or stale.' :
      preparation.hasDegenerateSegments || preparation.hasUndefinedBendPlane ||
        preparation.missingStartExposure || preparation.missingEndExposure
        ? 'Wire preparation data needs review.' : null;
    if (reason) {
      blocked.push({sourceKey: key, reason});
      unsupportedHoles.add(start.holeKey);
      if (end) unsupportedHoles.add(end.holeKey);
      if (bridgeStart) unsupportedHoles.add(bridgeStart.holeKey);
      continue;
    }
    const wireIds = [wire.id];
    if (standaloneBridge && bridgeMethod) {
      bridges.set(wire.id, {taskId: key, method: bridgeMethod, jointKeys: [start.faceKey, end.faceKey],
        cut: bridgeMethod === 'thin-wire' ? add(key, 'cut', {wireIds}) : undefined});
      continue;
    }
    let step = add(key, 'cut', {wireIds});
    if (preparation.stripSpans.length) step = add(key, 'strip', {wireIds}, [step]);
    if (preparation.referenceSleeve) step = add(key, 'mark', {wireIds}, [step]);
    for (const bend of preparation.bends) {
      if (!bend.terminal) step = add(key, 'bend', {wireIds, bendVertex: bend.vertexIndex}, [step]);
    }
    prepared.set(wire.id, step);
    bundleByWire.set(wire.id, new Set(wireIds));
  }

  for (const {anchor, ids} of sharedWireEnds(project.wires)) {
    if (anchor.face !== 'bottom') continue;
    const jointKey = buildJointKey(anchor.boardId, anchor.hole, anchor.face);
    const wireIds = [...ids];
    const prerequisites = wireIds.map(id => prepared.get(id));
    if (prerequisites.some(step => !step)) {
      blocked.push({sourceKey: jointKey, reason: 'A CAD twist has a wire end that needs review.'});
      for (const id of wireIds) prepared.delete(id);
      continue;
    }
    jointTwists.set(jointKey, add(prerequisites.at(-1)!.taskId,
      'twist', {jointKey, wireIds}, prerequisites as BuildOperation[]));
    const bundle = new Set(wireIds.flatMap(id => [...bundleByWire.get(id)!]));
    for (const id of bundle) bundleByWire.set(id, bundle);
  }

  const earlyWires = (choices.earlyWires ?? []).filter(({wireId, componentId}) => {
    if (prepared.has(wireId) && componentInstall.has(componentId)) return true;
    blocked.push({sourceKey: wireSource.get(wireId)?.key ?? wireId,
      reason: 'The confirmed access exception requires a buildable wire and component.'});
    return false;
  });
  const earlyWireIds = new Set(earlyWires.map(choice => choice.wireId));
  for (const [wireId, step] of prepared) {
    if (wireInstall.has(wireId)) continue;
    const wireIds = [...bundleByWire.get(wireId)!];
    const preparations = wireIds.map(id => prepared.get(id));
    if (preparations.some(item => !item)) continue;
    const twists = [...jointTwists.values()].filter(twist => twist.wireIds!.some(id => wireIds.includes(id)));
    const early = wireIds.some(id => earlyWireIds.has(id));
    if (early && wireIds.some(id => !earlyWireIds.has(id))) {
      blocked.push({sourceKey: step.taskId,
        reason: 'This twist bundle requires an access decision for its other wires before early installation.'});
      continue;
    }
    const install = add(preparations.at(-1)?.taskId ?? step.taskId,
      'install-wires', {wireIds}, [...(early ? [] : componentInstall.values()),
        ...preparations as BuildOperation[], ...twists]);
    for (const id of wireIds) wireInstall.set(id, install);
  }

  for (const {wireId, componentId} of earlyWires) {
    const wire = wireInstall.get(wireId);
    const component = componentInstall.get(componentId);
    if (!wire || !component) {
      blocked.push({sourceKey: wireSource.get(wireId)?.key ?? wireId,
        reason: 'The confirmed access exception requires a buildable wire and component.'});
      continue;
    }
    component.prerequisites = [...new Set([...component.prerequisites, wire.id])];
  }

  const componentById = new Map(source.components.map(item => [item.placement.componentId, item]));
  const operationOrder = new Map(orderOperations(operations).map((operation, index) => [operation.id, index]));
  const flips = new Map<string, BuildOperation>();
  const solderByJoint = new Map<string, BuildOperation>();
  for (const [holeKey, contacts] of source.contactsByHole) {
    if (unsupportedHoles.has(holeKey)) continue;
    const {boardId, hole} = contacts[0];
    const bridge = contacts.find(contact => contact.kind === 'wire' && bridges.has(contact.wireId));
    const prerequisites = contacts.filter(contact => contact.kind !== 'wire' || !bridges.has(contact.wireId))
      .map(contact => contact.kind === 'pin'
      ? componentById.get(contact.componentId)?.placement.side === 'top'
        ? componentInstall.get(contact.componentId) : undefined
      : (contact.kind === 'wire' ? contact.face === 'bottom' : contact.faces.includes('bottom'))
        ? wireInstall.get(contact.wireId) : undefined);
    if (prerequisites.some(step => !step || !operationOrder.has(step.id))) {
      blocked.push({sourceKey: holeKey, reason: 'A contact at this hole cannot be soldered in the current guide.'});
      continue;
    }
    const ready = (prerequisites as BuildOperation[]).sort((a, b) =>
      operationOrder.get(a.id)! - operationOrder.get(b.id)!);
    const owner = ready.at(-1);
    const taskId = owner?.taskId ?? (bridge?.kind === 'wire' ? bridges.get(bridge.wireId)?.taskId : undefined);
    if (!taskId) continue;
    let flip = flips.get(taskId);
    // Component placement starts on top. Underside wiring and bridges already
    // approach the solder face, so their joints need no physical flip.
    if (!flip && owner?.kind==='install-component') {
      flip = add(taskId, 'flip-to-solder', {}, [owner]);
      flips.set(taskId, flip);
    }
    const jointKey = buildJointKey(boardId, hole, 'bottom');
    const solderAfter = flip ? [...ready,flip] : ready.length ? ready : [...componentInstall.values()];
    solderByJoint.set(jointKey, add(taskId, 'solder', {jointKey}, solderAfter));
  }

  for (const [wireId, bridge] of bridges) {
    const pads = bridge.jointKeys.map(key => solderByJoint.get(key));
    if (pads.some(step => !step)) {
      blocked.push({sourceKey: bridge.taskId, reason: 'Both pad joints must be ready before bridging.'});
      continue;
    }
    add(bridge.taskId, 'make-bridge', {wireIds: [wireId], bridgeMethod: bridge.method},
      [...pads as BuildOperation[], ...(bridge.cut ? [bridge.cut] : [])]);
  }

  for (const {key, junction, valid, faces} of source.junctions) {
    if (!valid || junction.kind === 'solderedTap' || !faces.includes('bottom')) {
      blocked.push({sourceKey: key, reason: 'This solder junction needs review before construction.'});
    }
  }
  const ordered = orderTaskOperations(operations, tasks);
  if (ordered.length !== operations.length) {
    blocked.push({sourceKey: project.id, reason: 'The selected access and insertion dependencies cannot all be satisfied.'});
  }
  const available = new Set(ordered.map(step => step.id));
  return {source, tasks: [...tasks.values()].map(task => ({...task,
    operationIds: task.operationIds.filter(id => available.has(id))})), operations: ordered, blocked};
}

function orderOperations(operations: readonly BuildOperation[]): BuildOperation[] {
  const pending = new Set(operations);
  const completed = new Set<string>();
  const ordered: BuildOperation[] = [];
  while (pending.size) {
    const next = [...pending].find(step => step.prerequisites.every(id => completed.has(id)));
    if (!next) break;
    pending.delete(next);
    completed.add(next.id);
    ordered.push(next);
  }
  return ordered;
}

/** Walk the same task sequence the guide presents, inserting only dependencies
 * needed by the operation being visited. */
function orderTaskOperations(operations: readonly BuildOperation[],
  tasks: ReadonlyMap<string, BuildTask>): BuildOperation[] {
  const byId = new Map(operations.map(step=>[step.id,step]));
  const visiting = new Set<string>();
  const emitted = new Set<string>();
  const ordered: BuildOperation[] = [];
  function visit(id:string): boolean {
    if (emitted.has(id)) return true;
    const step=byId.get(id);
    if (!step || visiting.has(id)) return false;
    visiting.add(id);
    const ready=step.prerequisites.every(visit);
    visiting.delete(id);
    if (!ready) return false;
    emitted.add(id);
    ordered.push(step);
    return true;
  }
  for (const task of tasks.values()) for (const id of task.operationIds) visit(id);
  return ordered;
}
