import {boardHoleWorld} from '../geometry/board-frames';
import type {BoardInstance} from '../document';
import {add, dot, scaled, subtract, type Vec3} from '../geometry';
import {exposedSegments} from '../../wiring/engine/stripping';
import {terminalLeadLayout} from '../../wiring/engine/terminal-leads';
import {wireInsulationRanges} from '../../wiring/engine/wire-appearance';
import type {ExposedWireInterval, PhysicalWire, WireAnchor} from '../../wiring/model/wire';

const DIRECTION_TOLERANCE = 1e-10;
const ANCHOR_TOLERANCE_MM = 1e-4;

interface LengthSpan {
  startMm: number;
  endMm: number;
}

function terminalBend(
  board: BoardInstance | undefined, anchor: WireAnchor, tip: Vec3, elbow: Vec3,
): boolean {
  if (!board) return false;
  const [x, , z] = boardHoleWorld(board, anchor.hole);
  const normal = anchor.face === 'top' ? 1 : -1;
  const faceY = anchor.face === 'top' ? 0 : -board.definition.thicknessMm;
  // A terminal leg must run away from its own anchored pad. A vertical
  // segment at an open tip or leading into the substrate is not equivalent.
  return Math.hypot(tip[0] - x, tip[2] - z) <= ANCHOR_TOLERANCE_MM &&
    Math.abs(tip[1] - (faceY + normal * 0.06)) <= ANCHOR_TOLERANCE_MM &&
    normal * (elbow[1] - tip[1]) > ANCHOR_TOLERANCE_MM;
}

function firstSleeveSpan(exposed: readonly LengthSpan[], total: number): LengthSpan | null {
  let cursor = 0;
  for (const span of exposed) {
    if (span.startMm > cursor) return {startMm: cursor, endMm: span.startMm};
    cursor = Math.max(cursor, span.endMm);
  }
  return total > cursor ? {startMm: cursor, endMm: total} : null;
}

/** Complement of the sleeve that the existing CAD tube actually renders. */
function cadExposedSegments(
  wire: PhysicalWire, layout: ReturnType<typeof terminalLeadLayout>,
): ExposedWireInterval[] {
  const {lengths, offsets, total} = layout;
  const copper: LengthSpan[] = [];
  let cursor = 0;
  for (const {start, end} of wireInsulationRanges(wire, layout)) {
    if (start > cursor) copper.push({startMm: cursor, endMm: start});
    cursor = end;
  }
  if (cursor < total) copper.push({startMm: cursor, endMm: total});
  return lengths.flatMap((length, segmentIndex) => {
    if (length <= 0) return [];
    const offset = offsets[segmentIndex];
    return copper.flatMap(({startMm, endMm}) => {
      const startT = startMm <= offset ? 0 : (startMm - offset) / length;
      const endT = endMm >= offsets[segmentIndex + 1] ? 1 : (endMm - offset) / length;
      return endT > startT ? [{segmentIndex, startT, endT}] : [];
    });
  });
}

export function deriveWirePreparation(
  wire: PhysicalWire, boards: ReadonlyMap<string, BoardInstance>,
) {
  const layout = terminalLeadLayout(wire);
  const {lengths, offsets, total} = layout;
  const segments = lengths.map((lengthMm, index) => ({
    lengthMm,
    direction: lengthMm > 0
      ? scaled(subtract(wire.points[index + 1], wire.points[index]), 1 / lengthMm)
      : null,
  }));
  const bare = wire.construction === 'bareWire';
  const saved = exposedSegments(wire);
  const useCadCopper = !bare && saved.length === 0;
  const intervals = useCadCopper ? cadExposedSegments(wire, layout) : saved;
  const exposed = intervals.map(interval => {
    const {segmentIndex, startT, endT} = interval;
    return {
      ...interval,
      startMm: startT === 0 ? offsets[segmentIndex] : offsets[segmentIndex] + lengths[segmentIndex] * startT,
      endMm: endT === 1 ? offsets[segmentIndex + 1] : offsets[segmentIndex] + lengths[segmentIndex] * endT,
    };
  });
  const startTerminal = layout.startLead &&
    terminalBend(boards.get(wire.start.boardId), wire.start, wire.points[0], wire.points[1]);
  const endTerminal = layout.endLead && wire.end.kind === 'connected' &&
    terminalBend(boards.get(wire.end.anchor.boardId), wire.end.anchor,
      wire.points.at(-1)!, wire.points.at(-2)!);

  const bends = segments.flatMap((segment, index) => {
    const incoming = segments[index - 1]?.direction;
    const outgoing = segment.direction;
    if (!incoming || !outgoing) return [];
    const cross: Vec3 = [
      incoming[1] * outgoing[2] - incoming[2] * outgoing[1],
      incoming[2] * outgoing[0] - incoming[0] * outgoing[2],
      incoming[0] * outgoing[1] - incoming[1] * outgoing[0],
    ];
    const sin = Math.hypot(...cross);
    const cos = dot(incoming, outgoing);
    if (sin <= DIRECTION_TOLERANCE && cos > 0) return [];
    const terminal = (index === 1 && startTerminal && Math.abs(outgoing[1]) < DIRECTION_TOLERANCE) ||
      (index === segments.length - 1 && endTerminal && Math.abs(incoming[1]) < DIRECTION_TOLERANCE);
    return [{
      vertexIndex: index, distanceMm: offsets[index],
      angleRad: Math.atan2(sin, cos),
      axis: sin > DIRECTION_TOLERANCE ? scaled(cross, 1 / sin) : null,
      terminal,
    }];
  });

  return {
    origin: wire.points[0], lengthMm: total, vertexOffsetsMm: offsets, segments,
    construction: bare ? 'bareWire' as const : 'insulated' as const,
    exposed, stripSpans: bare ? [] : exposed,
    exposureSource: bare ? 'bareWire' as const : useCadCopper ? 'cadCopper' as const : 'saved' as const,
    referenceSleeve: bare ? null : firstSleeveSpan(exposed, total),
    bends,
    missingEndAnchor: wire.end.kind === 'open',
    missingStartExposure: !bare && !exposed.some(span => span.startMm === 0 && span.endMm > 0),
    missingEndExposure: !bare && wire.end.kind === 'connected' &&
      !exposed.some(span => span.endMm === total && span.startMm < total),
    hasDegenerateSegments: segments.some(segment => !segment.direction),
    hasUndefinedBendPlane: bends.some(bend => bend.axis === null),
  };
}

/** Rebuild from the straightened segment lengths and ordered source turns.
 * Terminal turns remain part of the shape even when omitted from instruction. */
export function reconstructWirePoints(
  preparation: ReturnType<typeof deriveWirePreparation>,
  turnAngle: (bend: ReturnType<typeof deriveWirePreparation>['bends'][number]) => number = bend => bend.angleRad,
): Vec3[] {
  const points = [preparation.origin];
  const turns = new Map(preparation.bends.map(bend => [bend.vertexIndex, bend]));
  let direction: Vec3 | null = null;
  preparation.segments.forEach((segment, index) => {
    const turn = turns.get(index);
    if (turn?.axis && direction) {
      const [x, y, z] = direction;
      const [u, v, w] = turn.axis;
      const cross: Vec3 = [v * z - w * y, w * x - u * z, u * y - v * x];
      const angle = turnAngle(turn);
      const cos = Math.cos(angle);
      direction = add(add(scaled(direction, cos), scaled(cross, Math.sin(angle))),
        scaled(turn.axis, dot(turn.axis, direction) * (1 - cos)));
    } else if (turn || !preparation.segments[index - 1]?.direction) {
      // Source heading is authoritative when no unique turn plane exists.
      direction = segment.direction;
    }
    points.push(direction && segment.direction
      ? add(points.at(-1)!, scaled(direction, segment.lengthMm))
      : points.at(-1)!);
  });
  return points;
}

export type WirePreparationKind = 'cut' | 'strip' | 'mark' | 'bend';
export type WirePreparationView = WirePreparationKind | 'finished';

export function isWirePreparationKind(kind: string | undefined): kind is WirePreparationKind {
  return kind === 'cut' || kind === 'strip' || kind === 'mark' || kind === 'bend';
}

export function wirePreparationFrame(
  preparation: ReturnType<typeof deriveWirePreparation>,
  kind: WirePreparationView, time: number, bendVertex?: number,
) {
  const progress = Math.max(0, Math.min(1, time));
  const {lengthMm, vertexOffsetsMm, referenceSleeve, bends} = preparation;
  const selectedVertex = bendVertex ?? Infinity;
  const lastBend = bends.filter(bend => !bend.terminal).at(-1);
  const straight = (distance: number): Vec3 => [distance - lengthMm / 2, 0, 0];
  const points = kind === 'finished' ? reconstructWirePoints(preparation).map(point=>subtract(point,preparation.origin)) :
    kind === 'bend' ? reconstructWirePoints(preparation, bend => {
    if (bend.vertexIndex < selectedVertex) return bend.angleRad;
    if (bend.vertexIndex === selectedVertex) return bend.angleRad * progress;
    if (bend.terminal && bendVertex === lastBend?.vertexIndex)
      return bend.angleRad * Math.max(0, (progress - 0.85) / 0.15);
    return 0;
  }).map(point => subtract(point, preparation.origin)) : vertexOffsetsMm.map(straight);

  const pointAt = (distance: number): Vec3 => {
    const index = Math.max(0, vertexOffsetsMm.findIndex(offset => offset >= distance) - 1);
    const length = preparation.segments[index].lengthMm;
    return add(points[index], scaled(subtract(points[index + 1], points[index]),
      length ? (distance - vertexOffsetsMm[index]) / length : 0));
  };
  const stripSpans: LengthSpan[] = [];
  for (const span of preparation.stripSpans) {
    const previous = stripSpans.at(-1);
    if (previous && Math.abs(previous.endMm - span.startMm) < 1e-6) previous.endMm = span.endMm;
    else stripSpans.push({startMm:span.startMm,endMm:span.endMm});
  }
  const stripTime = progress * stripSpans.length;
  const stripIndex = Math.min(stripSpans.length-1,Math.floor(stripTime));
  // Hold the sleeve intact while the camera crosses to the next strip site.
  const stripProgress = kind === 'strip' && stripSpans.length
    ? stripIndex + Math.max(0,Math.min(1,(stripTime-stripIndex-0.22)/0.62))
    : stripSpans.length;
  const exposed = kind === 'cut' ? [] : stripSpans.flatMap((span,index) => {
    const amount = Math.max(0,Math.min(1,stripProgress-index));
    if (!amount) return [];
    const length=(span.endMm-span.startMm)*amount;
    return [span.startMm === 0 ? {startMm:span.endMm-length,endMm:span.endMm}
      : {startMm:span.startMm,endMm:span.startMm+length}];
  });
  const insulation: {start:number;end:number}[] = [];
  if (preparation.construction==='insulated') {
    let cursor=0;
    for (const span of exposed) {
      if (span.startMm>cursor) insulation.push({start:cursor,end:span.startMm});
      cursor=span.endMm;
    }
    if (cursor<lengthMm) insulation.push({start:cursor,end:lengthMm});
  }
  const markMm=referenceSleeve && referenceSleeve.startMm+
    Math.min(1,(referenceSleeve.endMm-referenceSleeve.startMm)/2);
  const bend = bends.find(turn=>turn.vertexIndex===bendVertex);
  const previousBend = bends.filter(turn=>!turn.terminal && turn.vertexIndex<selectedVertex).at(-1);
  const referenceVertex = previousBend?.vertexIndex ?? 0;
  const bendDirection = bend?.axis && add(
    bend.axis[1]<0 ? scaled(bend.axis,-1) : bend.axis,
    scaled(preparation.segments[bend.vertexIndex-1].direction!,0.16),
  );
  const bendMeasurement = bend && {
    reference: previousBend ? 'previous bend' as const : 'wire tip' as const,
    lengthMm: bend.distanceMm - vertexOffsetsMm[referenceVertex],
    path: points.slice(referenceVertex,bend.vertexIndex+1),
    midpoint: pointAt((bend.distanceMm+vertexOffsetsMm[referenceVertex])/2),
  };
  return {points,pointAt,insulation,stripSpans,markMm,stripIndex,bend,bendMeasurement,bendDirection};
}

export const wirePreparationLabels: Record<WirePreparationView, string> = {
  cut: 'Cut wire', strip: 'Strip insulation', mark: 'Mark insulation', bend: 'Bend wire', finished: 'Finished wire',
};

export function wirePreparationFocus(
  preparation: ReturnType<typeof deriveWirePreparation>,
  kind: WirePreparationView, bendVertex?: number, stripIndex = 0,
) {
  const start = wirePreparationFrame(preparation,kind,0,bendVertex);
  const end = wirePreparationFrame(preparation,kind,1,bendVertex);
  const overview = [...start.points,...end.points];
  const nearby = (distance:number, radius:number) => [Math.max(0,distance-radius),
    distance,Math.min(preparation.lengthMm,distance+radius)].map(start.pointAt);
  const span = start.stripSpans[stripIndex];
  const bend = start.bend;
  let detail = overview;
  let direction:Vec3 = kind==='finished' ? [0.3,1,0.55] : [0,0.55,1];
  if (kind==='cut') {
    detail=nearby(preparation.lengthMm,5);
  } else if (kind==='strip' && span) {
    detail=nearby((span.startMm+span.endMm)/2,Math.max(2,(span.endMm-span.startMm)/2+1));
  } else if (kind==='mark' && start.markMm!==null) {
    detail=nearby(start.markMm,3);
  } else if (kind==='bend' && bend?.axis) {
    const distance=bend.distanceMm;
    const reach=4;
    const tail=Math.min(preparation.lengthMm,distance+reach);
    detail=[...start.bendMeasurement!.path,start.pointAt(tail),end.pointAt(tail)];
    direction=start.bendDirection ?? direction;
  }
  return {overview,detail,direction};
}

export function finishedWireDimensions(preparation: ReturnType<typeof deriveWirePreparation>) {
  const frame=wirePreparationFrame(preparation,'finished',1);
  let previousVertex=0;
  const stops=[...preparation.bends.filter(bend=>!bend.terminal).map(bend=>({
    vertex:bend.vertexIndex, angleDeg:bend.angleRad*180/Math.PI,
  })),{vertex:frame.points.length-1,angleDeg:null}];
  return stops.map(({vertex,angleDeg})=>{
    const start=preparation.vertexOffsetsMm[previousVertex];
    const end=preparation.vertexOffsetsMm[vertex];
    const dimension={
      vertex,angleDeg,lengthMm:end-start,
      path:frame.points.slice(previousVertex,vertex+1),
      midpoint:frame.pointAt((start+end)/2),
    };
    previousVertex=vertex;
    return dimension;
  });
}
