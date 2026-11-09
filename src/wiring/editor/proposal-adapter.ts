import {assemblyBoards,type ProjectDocument,type WirePath} from '../../domain/document';
import type {PhysicalWire,WireAnchor} from '../model/wire';
import {anchorForHole} from '../engine/connections';

/** Temporary integration boundary while the existing project document and
 * all front-end consumers are replaced together at final V2 cutover.
 * No old wire objects are migrated, stored twice or kept in a shadow store.
 * This is a pure view of a single authoritative wire.
 */
export function physicalWireOf(project:ProjectDocument,wire:WirePath):PhysicalWire {
  const primary=assemblyBoards(project)[0].id;
  const start:WireAnchor={
    boardId:wire.start.boardId??primary,
    hole:{column:wire.start.hole.column,row:wire.start.hole.row},
    face:wire.start.face??'top',
  };
  const end=wire.end.kind==='connected'
    ?{kind:'connected' as const,anchor:{
      boardId:wire.end.boardId,hole:wire.end.hole,face:wire.end.face,
    }}
    :{kind:'open' as const};
  return {
    id:wire.id,diameterMm:wire.diameterMm??.54,
    start,end,points:wire.points.map(p=>[...p] as [number,number,number]),
  };
}
export function physicalWiresOf(project:ProjectDocument):PhysicalWire[] {
  return project.wires.map(w=>physicalWireOf(project,w));
}
export function endpointFromAnchor(anchor:WireAnchor):WirePath['end'] {
  return {kind:'connected',boardId:anchor.boardId,
    hole:{column:anchor.hole.column,row:anchor.hole.row},face:anchor.face};
}
export function verifiedDestination(project:ProjectDocument,
  hole:Parameters<typeof anchorForHole>[1]):WireAnchor|null {
  return anchorForHole(project,hole);
}
