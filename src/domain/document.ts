import type {PhysicalWire} from '../wiring/model/wire';
import { DEFAULT_WIRE_DIAMETER_MM, type Vec3 } from './geometry';
import {PERFBOARD_PRESETS} from './perfboard-library';

export interface BoardDefinition {
  id: string;
  label: string;
  columns: number;
  rows: number;
  pitchMm: number;
  thicknessMm: number;
  holeRadiusMm: number;
  padOuterRadiusMm: number;
  /** Optional solid extensions at the board edges, never additional drilled holes. */
  edgeTabs?: boolean;
  /** Selectable finger-contact edges, never corners. Omitted on older files
   * means the two shorter ends of the board. */
  fingerEdges?: BoardEdge[];
  /** Physical outline, independent of drilled-hole grid. Nominal board sizes
   * may include larger non-drilled margins and solder contacts. */
  outlineWidthMm?: number;
  outlineDepthMm?: number;
}

export type BoardEdge='north'|'south'|'east'|'west';
export interface BoardInstance {
  id:string;
  /** The editable board-instance name, independent of the physical preset. */
  name:string;
  definition:BoardDefinition;
  /** Board center in assembly world X/Z, always in millimetres. */
  positionMm:[number,number];
  rotationQuarterTurns:0|1|2|3;
  /** Optional edge-to-edge mechanical association, not electrical connectivity. */
  joinedTo?:{boardId:string;ownEdge:BoardEdge;otherEdge:BoardEdge};
}
export const PRIMARY_BOARD_ID='board-primary';
export function assemblyBoards(project:ProjectDocument):BoardInstance[] {
  return project.boardInstances?.length ? project.boardInstances
    : [{id:PRIMARY_BOARD_ID,name:'Board 1',definition:project.board,positionMm:[0,0],rotationQuarterTurns:0}];
}

export interface BoardHole {
  column: number;
  row: number;
  /** Transient UI address, a saved wire keeps its owner on start.boardId. */
  boardId?: string;
  /** Which physical copper face the pointer actually struck. Transient
   * selection metadata, deliberately omitted from saved wire anchors. */
  side?: 'top' | 'bottom';
}

/** Wire System V2 stores only physical geometry and declared endpoints.
 * No legacy migration, permanent KiCad net ID, heading or through-hole cache.
 */
export type WirePath = PhysicalWire;

/** Read-only KiCad electrical source snapshot. It is independent of the editable
 * physical board and survives manual ProtoCad saves, including SVG pages. */
export interface KiCadComponent {
  id: string;
  reference: string;
  value: string;
  footprint: string;
  libraryId: string;
  sheetPath: string;
  pins: Record<string, string>;
}

/** KiCad's footprint-local coordinates. X is right, Y is down on F.Cu. */
export interface PhysicalPad {
  number: string;
  kind: string;
  shape: string;
  atMm: [number, number];
  rotationDeg: number;
  sizeMm: [number, number];
  drillMm: [number, number] | null;
  layers: string[];
}
export interface PhysicalGraphic {
  kind: string;
  layer: string;
  pointsMm: [number, number][];
  strokeMm: number;
}
export interface PhysicalModel {
  path: string;
  offsetMm: [number, number, number];
  scale: [number, number, number];
  rotationDeg: [number, number, number];
}
export interface PhysicalFootprint {
  id: string;
  pads: PhysicalPad[];
  graphics: PhysicalGraphic[];
  models: PhysicalModel[];
  boundsMm: [number, number, number, number];
  anchorPad: string | null;
}

export interface KiCadSymbolLocation {
  componentId: string;
  reference: string;
  /** Center, hit rectangle and extents as fractions of the SVG page size. */
  x: number;
  y: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface KiCadSheet {
  id: string;
  name: string;
  svg: string;
  /** Optional for V1 documents saved before symbol mapping was added. */
  locations?: KiCadSymbolLocation[];
}

export interface MissingFootprint {
  id: string;
  references: string[];
  reason: string;
  searched: string[];
}
export interface KiCadImport {
  sourcePath: string;
  schematicPath: string;
  cliVersion: string;
  components: KiCadComponent[];
  /** Read-only geometry indexed by KiCad footprint library ID, optional in old projects. */
  footprints?: Record<string, PhysicalFootprint>;
  sheets: KiCadSheet[];
  netCount: number;
  mappingWarnings?: string[];
  /** Separate from schematic symbol mapping warnings, supports repair after import. */
  missingFootprints?: MissingFootprint[];
  diagnosticsPath?: string;
}

/** Physical position of an imported KiCad component. A snapped anchor is a
 * perfboard hole. A free (including off-board) placement persists its exact
 * world X/Z in millimetres, leaving anchorHole as a backwards-compatible
 * reference only. Identity is the stable KiCad instance UUID. */
export interface ComponentPlacement {
  componentId: string;
  /** Missing on older projects means the primary physical board. */
  boardId?:string;
  anchorHole: BoardHole;
  /** Optional exact board-plane coordinate, no forced snapping, supports staging
   * outside the substrate. When absent, anchorHole is authoritative. */
  freePositionMm?: [number, number];
  rotationQuarterTurns: 0 | 1 | 2 | 3;
  /** Optional free yaw in degrees, overriding quarter-turn orientation.
   * The Spore-style rotation ring can move continuously instead of
   * jumping through four right-angle orientations. */
  rotationDeg?: number;
  /** A locked placement can be selected and inspected but not moved,
   * rotated, flipped or unplaced until unlocked. */
  locked?: boolean;
  /** True only for a component staged outside by Place All. This is saved,
   * undoable, and provides a live, non-stale capacity diagnostic. */
  stagedByPlaceAll?: boolean;
  /** Explains whether staging was caused by board capacity or incompatible pads. */
  stagingReason?:'capacity'|'unsupported-pads';
  side: 'top' | 'bottom';
}

/** Explicit solder is a persisted physical act, never inferred from crossing meshes. */
export type ElectricalJunction =
  | { id:string; kind:'solderedTap'; wireIds:string[]; pointMm:Vec3 }
  | { id:string; kind:'solderedHole'; wireIds:[string]; boardId:string; hole:BoardHole };

export interface ProjectDocument {
  schemaVersion: 2;
  id: string;
  name: string;
  board: BoardDefinition;
  /** Multiple physical board instances. The first mirrors legacy board. */
  boardInstances?:BoardInstance[];
  /** Explicit board destinations retained before components are placed. */
  componentBoardAssignments?:Record<string,string>;
  wires: WirePath[];
  /** Physical wires needing review after accepted KiCad pin/net changes. */
  sourceMismatchWireIds?: string[];
  /** Original component/pad/net contacts to detect a restored KiCad connection. */
  sourceMismatchContacts?: Record<string,string[]>;
  /** User-authored solder contacts. Missing on pre-Phase-5 project files. */
  junctions?: ElectricalJunction[];
  /** Per-assembly net display colours, independent of the read-only KiCad source. */
  netColors?: Record<string,string>;
  /** Secondary longitudinal stripe on insulated wires, by net. */
  netSecondaryColors?: Record<string,string>;
  /** Prevent inadvertent colour changes on this net. */
  netColorLocks?: Record<string,boolean>;
  /** Optional for existing 0.1 projects saved before physical placement. */
  placements?: ComponentPlacement[];
  kicad?: KiCadImport;
}

export const DEFAULT_WIRE_DIAMETER = DEFAULT_WIRE_DIAMETER_MM;

/** One preset source, never a second copy of board dimensions. */
export const DEFAULT_BOARD: BoardDefinition = {...PERFBOARD_PRESETS[3]};

export function createDocument(): ProjectDocument {
  return {
    schemaVersion: 2,
    id: crypto.randomUUID(),
    name: 'Untitled circuit',
    board: { ...DEFAULT_BOARD },
    boardInstances:[{id:PRIMARY_BOARD_ID,name:'Board 1',definition:{...DEFAULT_BOARD},positionMm:[0,0],rotationQuarterTurns:0}],
    componentBoardAssignments:{},
    wires: [],
    placements: [],
  };
}

export function holePosition(board: BoardDefinition, hole: BoardHole): Vec3 {
  if (!Number.isInteger(hole.column) || !Number.isInteger(hole.row)
    || hole.column < 0 || hole.row < 0
    || hole.column >= board.columns || hole.row >= board.rows) {
    throw new Error('Hole outside board bounds');
  }
  return [
    (hole.column - (board.columns - 1) / 2) * board.pitchMm,
    0,
    (hole.row - (board.rows - 1) / 2) * board.pitchMm,
  ];
}

function finiteTuple(value: unknown, length: number): boolean {
  return Array.isArray(value) && value.length === length &&
    value.every(n => typeof n === 'number' && Number.isFinite(n));
}
function physicalFootprintValid(input: unknown): input is PhysicalFootprint {
  if (!input || typeof input !== 'object') return false;
  const f = input as Partial<PhysicalFootprint>;
  return typeof f.id === 'string' && finiteTuple(f.boundsMm, 4)
    && (f.anchorPad === null || typeof f.anchorPad === 'string')
    && Array.isArray(f.pads) && f.pads.every(p =>
      p && typeof p.number === 'string' && typeof p.kind === 'string'
      && typeof p.shape === 'string' && finiteTuple(p.atMm, 2)
      && finiteTuple(p.sizeMm, 2) && p.sizeMm.every(n => n > 0)
      && typeof p.rotationDeg === 'number' && Number.isFinite(p.rotationDeg)
      && (p.drillMm === null || finiteTuple(p.drillMm, 2))
      && Array.isArray(p.layers) && p.layers.every(v => typeof v === 'string'))
    && Array.isArray(f.graphics) && f.graphics.every(g =>
      g && typeof g.kind === 'string' && typeof g.layer === 'string'
      && Array.isArray(g.pointsMm) && g.pointsMm.every(p => finiteTuple(p, 2))
      && typeof g.strokeMm === 'number' && Number.isFinite(g.strokeMm))
    && Array.isArray(f.models) && f.models.every(m =>
      m && typeof m.path === 'string' && finiteTuple(m.offsetMm, 3)
      && finiteTuple(m.rotationDeg, 3) && finiteTuple(m.scale, 3)
      && m.scale.every(n => n !== 0));
}

export function isProjectDocument(input: unknown): input is ProjectDocument {
  if (!input || typeof input !== 'object') return false;
  const candidate = input as Partial<ProjectDocument>;
  if (candidate.schemaVersion !== 2 || typeof candidate.id !== 'string'
    || typeof candidate.name !== 'string' || !candidate.board
    || !Array.isArray(candidate.wires)) return false;
  const b = candidate.board;
  if (typeof b.id !== 'string' || typeof b.label !== 'string'
    || !Number.isInteger(b.columns) || !Number.isInteger(b.rows)
    || b.columns < 2 || b.rows < 2 || b.columns > 100 || b.rows > 100
    || !Number.isFinite(b.pitchMm) || b.pitchMm <= 0
    || !Number.isFinite(b.thicknessMm) || b.thicknessMm <= 0
    || !Number.isFinite(b.holeRadiusMm) || b.holeRadiusMm <= 0
    || !Number.isFinite(b.padOuterRadiusMm)
    || b.padOuterRadiusMm <= b.holeRadiusMm
    || b.holeRadiusMm >= b.pitchMm / 2
    || (b.edgeTabs !== undefined && typeof b.edgeTabs !== 'boolean')
     || (b.fingerEdges !== undefined &&
         (!Array.isArray(b.fingerEdges)||b.fingerEdges.length>4||
          new Set(b.fingerEdges).size!==b.fingerEdges.length||
          !b.fingerEdges.every(e=>['north','south','east','west'].includes(e))))
    || (b.outlineWidthMm !== undefined && (!Number.isFinite(b.outlineWidthMm)
      || b.outlineWidthMm < (b.columns-1)*b.pitchMm + b.padOuterRadiusMm*2))
    || (b.outlineDepthMm !== undefined && (!Number.isFinite(b.outlineDepthMm)
      || b.outlineDepthMm < (b.rows-1)*b.pitchMm + b.padOuterRadiusMm*2))) return false;
  if(candidate.boardInstances!==undefined){
    if(!Array.isArray(candidate.boardInstances)||!candidate.boardInstances.length||
      candidate.boardInstances.length>32||
      new Set(candidate.boardInstances.map(item=>item?.id)).size!==candidate.boardInstances.length||
      !candidate.boardInstances.every(item=>{
        if(!item||typeof item.id!=='string'||!item.id.length||
          typeof item.name!=='string'||!item.name.trim()||item.name.length>96||
          !finiteTuple(item.positionMm,2)||
          !Number.isInteger(item.rotationQuarterTurns)||
          item.rotationQuarterTurns<0||item.rotationQuarterTurns>3) return false;
        const def=item.definition;
        if(!def||typeof def.id!=='string'||typeof def.label!=='string'||
          !Number.isInteger(def.columns)||!Number.isInteger(def.rows)||
          def.columns<2||def.rows<2||def.columns>100||def.rows>100||
          !Number.isFinite(def.pitchMm)||def.pitchMm<=0||
          !Number.isFinite(def.thicknessMm)||def.thicknessMm<=0||
          !Number.isFinite(def.holeRadiusMm)||def.holeRadiusMm<=0||
          !Number.isFinite(def.padOuterRadiusMm)||def.padOuterRadiusMm<=def.holeRadiusMm||
          def.holeRadiusMm>=def.pitchMm/2||
          (def.edgeTabs!==undefined&&typeof def.edgeTabs!=='boolean')||
          (def.fingerEdges!==undefined&&(!Array.isArray(def.fingerEdges)||
            def.fingerEdges.length>4||
            new Set(def.fingerEdges).size!==def.fingerEdges.length||
            !def.fingerEdges.every(e=>['north','south','east','west'].includes(e))))||
          (def.outlineWidthMm!==undefined&&(!Number.isFinite(def.outlineWidthMm)||
            def.outlineWidthMm<(def.columns-1)*def.pitchMm+2*def.padOuterRadiusMm))||
          (def.outlineDepthMm!==undefined&&(!Number.isFinite(def.outlineDepthMm)||
            def.outlineDepthMm<(def.rows-1)*def.pitchMm+2*def.padOuterRadiusMm)))return false;
        return item.joinedTo===undefined||
          (Boolean(item.joinedTo)&&typeof item.joinedTo.boardId==='string'&&item.joinedTo.boardId!==item.id&&
            ['north','south','east','west'].includes(item.joinedTo.ownEdge)&&
            ['north','south','east','west'].includes(item.joinedTo.otherEdge));
      })) return false;
  }
  // A joined board has one real parent, and every chain must terminate.
  // Reject dangling references or cycles before they enter the editor; tree
  // traversals and board reflow depend on this invariant.
  if(candidate.boardInstances){
    const byId=new Map(candidate.boardInstances.map(board=>[board.id,board]));
    for(const board of candidate.boardInstances){
      let current:BoardInstance|undefined=board;
      const visited=new Set<string>();
      while(current){
        if(visited.has(current.id))return false;
        visited.add(current.id);
        if(!current.joinedTo)break;
        current=byId.get(current.joinedTo.boardId);
        if(!current)return false;
      }
    }
  }
  if(candidate.netColors!==undefined &&
    (!candidate.netColors||typeof candidate.netColors!=='object'||
     Array.isArray(candidate.netColors)||
     !Object.values(candidate.netColors).every(color=>
       typeof color==='string' && /^#[0-9a-f]{6}$/i.test(color))))return false;
  if(candidate.netSecondaryColors!==undefined &&
    (!candidate.netSecondaryColors||typeof candidate.netSecondaryColors!=='object'||
     Array.isArray(candidate.netSecondaryColors)||
     !Object.values(candidate.netSecondaryColors).every(color=>
       typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color))))return false;
  if(candidate.netColorLocks!==undefined &&
    (!candidate.netColorLocks||typeof candidate.netColorLocks!=='object'||
     Array.isArray(candidate.netColorLocks)||
     !Object.values(candidate.netColorLocks).every(value=>typeof value==='boolean')))return false;
  if(candidate.componentBoardAssignments!==undefined){
    if(!candidate.componentBoardAssignments||
      typeof candidate.componentBoardAssignments!=='object'||
      Array.isArray(candidate.componentBoardAssignments)||
      !Object.values(candidate.componentBoardAssignments).every(id=>
        typeof id==='string'&&
        (candidate.boardInstances?.some(board=>board.id===id)??id===PRIMARY_BOARD_ID)))return false;
  }
  if(candidate.junctions!==undefined){
    if(!Array.isArray(candidate.junctions)||
      new Set(candidate.junctions.map(j=>j?.id)).size!==candidate.junctions.length||
      !candidate.junctions.every(j=>{
        if(!j||typeof j.id!=='string'||!j.id||
          !Array.isArray(j.wireIds)||new Set(j.wireIds).size!==j.wireIds.length||
          !j.wireIds.every(id=>typeof id==='string'&&
            candidate.wires!.some(wire=>wire?.id===id)))return false;
        if(j.kind==='solderedTap')return j.wireIds.length>=2&&finiteTuple(j.pointMm,3);
        if(j.kind!=='solderedHole'||j.wireIds.length!==1||
          typeof j.boardId!=='string')return false;
        const board=(candidate.boardInstances??[]).find(b=>b.id===j.boardId);
        if(!board&&j.boardId!==PRIMARY_BOARD_ID)return false;
        const def=board?.definition??b;
        return Number.isInteger(j.hole?.column)&&Number.isInteger(j.hole?.row)&&
          j.hole.column>=0&&j.hole.row>=0&&
          j.hole.column<def.columns&&j.hole.row<def.rows;
      }))return false;
  }
  if (candidate.placements !== undefined) {
    if (!Array.isArray(candidate.placements)
      || !candidate.placements.every(placement =>
        placement && (placement.boardId === undefined ||
           (typeof placement.boardId === 'string' &&
             (candidate.boardInstances??[]).some(board=>board.id===placement.boardId)))
         && typeof placement.componentId === 'string'
        && placement.componentId.length > 0
        && Number.isInteger(placement.anchorHole?.column)
        && placement.anchorHole.column >= 0 && placement.anchorHole.column <
           (candidate.boardInstances?.find(item=>item.id===placement.boardId)?.definition.columns??b.columns)
        && Number.isInteger(placement.anchorHole?.row)
        && placement.anchorHole.row >= 0 && placement.anchorHole.row <
           (candidate.boardInstances?.find(item=>item.id===placement.boardId)?.definition.rows??b.rows)
        && (placement.freePositionMm === undefined || finiteTuple(placement.freePositionMm, 2))
        && Number.isInteger(placement.rotationQuarterTurns)
        && placement.rotationQuarterTurns >= 0 && placement.rotationQuarterTurns <= 3
        && (placement.rotationDeg === undefined ||
          (typeof placement.rotationDeg === 'number' && Number.isFinite(placement.rotationDeg)))
        && (placement.locked === undefined || typeof placement.locked === 'boolean')
         && (placement.stagedByPlaceAll === undefined || typeof placement.stagedByPlaceAll === 'boolean')
         && (placement.stagingReason === undefined || ['capacity','unsupported-pads'].includes(placement.stagingReason))
        && (placement.side === 'top' || placement.side === 'bottom'))
      || new Set(candidate.placements.map(p => p.componentId)).size !== candidate.placements.length) {
      return false;
    }
  }
  if (candidate.kicad !== undefined) {
    const kicad = candidate.kicad;
    if (!kicad || typeof kicad !== 'object'
      || typeof kicad.sourcePath !== 'string'
      || typeof kicad.schematicPath !== 'string'
      || typeof kicad.cliVersion !== 'string'
      || !Number.isInteger(kicad.netCount) || kicad.netCount < 0
      || !Array.isArray(kicad.components) || !Array.isArray(kicad.sheets)
      || !kicad.components.every(item =>
        item && typeof item.id === 'string'
        && typeof item.reference === 'string'
        && typeof item.value === 'string'
        && typeof item.footprint === 'string'
        && typeof item.libraryId === 'string'
        && typeof item.sheetPath === 'string'
        && item.pins && typeof item.pins === 'object' && !Array.isArray(item.pins)
        && Object.values(item.pins).every(net => typeof net === 'string'))
      || (kicad.footprints !== undefined &&
        (!kicad.footprints || typeof kicad.footprints !== 'object'
          || Array.isArray(kicad.footprints)
          || !Object.entries(kicad.footprints).every(([id, f]) =>
            physicalFootprintValid(f) && f.id === id)))
      || (kicad.missingFootprints !== undefined &&
        (!Array.isArray(kicad.missingFootprints) ||
          !kicad.missingFootprints.every(item =>
            item && typeof item.id === 'string' &&
            typeof item.reason === 'string' &&
            Array.isArray(item.references) &&
            item.references.every(ref => typeof ref === 'string') &&
            Array.isArray(item.searched) &&
            item.searched.every(path => typeof path === 'string'))))
      || (kicad.diagnosticsPath !== undefined && typeof kicad.diagnosticsPath !== 'string')
      || (kicad.mappingWarnings !== undefined &&
        (!Array.isArray(kicad.mappingWarnings) ||
          !kicad.mappingWarnings.every(w => typeof w === 'string')))
      || !kicad.sheets.every(sheet =>
        sheet && typeof sheet.id === 'string' && typeof sheet.name === 'string'
        && typeof sheet.svg === 'string'
        && (sheet.locations === undefined || (Array.isArray(sheet.locations)
          && sheet.locations.every(loc =>
            loc && typeof loc.componentId === 'string'
            && typeof loc.reference === 'string'
            && [loc.x, loc.y, loc.left, loc.top, loc.width, loc.height]
              .every(n => typeof n === 'number' && Number.isFinite(n))
            && loc.width > 0 && loc.height > 0))))) return false;
  }
  if(new Set(candidate.wires.map(wire=>wire?.id)).size!==candidate.wires.length)
    return false;
  if(candidate.sourceMismatchWireIds!==undefined &&
    (!Array.isArray(candidate.sourceMismatchWireIds)||
      new Set(candidate.sourceMismatchWireIds).size!==candidate.sourceMismatchWireIds.length||
      !candidate.sourceMismatchWireIds.every(id=>typeof id==='string'&&
        candidate.wires!.some(wire=>wire?.id===id))))return false;
  if(candidate.sourceMismatchContacts!==undefined&&
    (!candidate.sourceMismatchContacts||typeof candidate.sourceMismatchContacts!=='object'||
      Array.isArray(candidate.sourceMismatchContacts)||
      !Object.entries(candidate.sourceMismatchContacts).every(([id,contacts])=>
        candidate.wires!.some(wire=>wire?.id===id)&&
        Array.isArray(contacts)&&contacts.length>0&&
        contacts.every(contact=>typeof contact==='string'&&contact.length>0))))return false;
  return candidate.wires.every((wire)=>{
    // Capture the endpoint before entering the board callback. TypeScript
    // can then narrow this discriminated union across the nested closure.
    const endpoint=wire?.end;
    return Boolean(wire&&typeof wire.id==='string'&&wire.id.length>0&&
      !('netId' in wire)&&!('heading' in wire)&&
      !('throughHoles' in wire)&&
      typeof wire.start?.boardId==='string'&&!('kind' in wire.start)&&
      typeof wire.diameterMm==='number'&&Number.isFinite(wire.diameterMm)&&
      wire.diameterMm>0&&wire.diameterMm<=5&&
      Array.isArray(wire.points)&&wire.points.length>=2&&
      wire.points.every(p=>finiteTuple(p,3))&&
      (wire.start.face==='top'||wire.start.face==='bottom')&&
      Number.isInteger(wire.start.hole?.column)&&
      Number.isInteger(wire.start.hole?.row)&&
      (candidate.boardInstances??[{id:PRIMARY_BOARD_ID,definition:b}]).some(board=>
        board.id===wire.start.boardId&&
        wire.start.hole.column>=0&&wire.start.hole.row>=0&&
        wire.start.hole.column<board.definition.columns&&
        wire.start.hole.row<board.definition.rows)&&
      (endpoint?.kind==='open'||(
        endpoint?.kind==='connected'&&
        typeof endpoint.anchor?.boardId==='string'&&
        (endpoint.anchor.face==='top'||endpoint.anchor.face==='bottom')&&
        Number.isInteger(endpoint.anchor.hole?.column)&&
        Number.isInteger(endpoint.anchor.hole?.row)&&
        (candidate.boardInstances??[{id:PRIMARY_BOARD_ID,definition:b}]).some(board=>
          board.id===endpoint.anchor.boardId&&
          endpoint.anchor.hole.column>=0&&endpoint.anchor.hole.row>=0&&
          endpoint.anchor.hole.column<board.definition.columns&&
          endpoint.anchor.hole.row<board.definition.rows))));
  });
}
