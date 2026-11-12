import {designSnapshot} from '../domain/build-guide/plan';
import type {BuildGuideState} from '../domain/build-guide/types';
import { create } from 'zustand';
import {
  createDocument, DEFAULT_WIRE_DIAMETER,
  assemblyBoards, PRIMARY_BOARD_ID,
  type BoardDefinition, type BoardEdge, type BoardHole, type ProjectDocument, type ElectricalJunction, type WirePath, type KiCadImport, type MissingFootprint, type PhysicalFootprint, type ComponentPlacement,
} from '../domain/document';
import { axisFor, type ExtrusionDirection } from '../domain/geometry';
import { validatePlacement, type PlacementValidation } from '../domain/placement-validation';
import {boardHasHole} from '../domain/perfboard-library';
import {planPlaceAll,planPlaceAllAsync,type PlaceAllResult,type PlaceAllIssue,type PlaceAllOptions} from '../domain/place-all';
import {beginLoading} from './loading-tasks';
import {useModelAssets} from '../viewport/model-assets';
import {createAdditionalBoard,alignJoinedBoard,reflowFloatingBoards} from '../domain/board-assembly';
import {transformComponentGroup,type GroupOperation} from '../domain/component-group-transform';
import {decideEditorCommand,modeFromSession,type EditorCommand} from '../editor/machine';
import {componentBoardOwner,normalizeBoardOwnership} from '../domain/document/board-ownership';
import {canMoveSelection} from '../editor/selection-policy';
import {selectTarget} from '../editor/selection';
import {preservesWiredBoards} from '../domain/wire-board-invariants';
import {replaceBoardDefinition} from '../domain/board-replacement';
import {electricalForProject,electricalNetColor} from '../domain/electrical';
import {reservedColourOwner} from './net-color-palette';
import {connectToHole,joinOpenWireEnds,detachConnectedEnd,anchorForHole,anchorPoint} from '../wiring/engine/connections';
import {isRoutableKiCadNet} from '../domain/kicad-nets';
import {applyKiCadSource} from '../domain/kicad-sync';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {validateWireProposal} from '../wiring/engine/collisions';
import {analyzeElectrical} from '../domain/electrical';
import {toggleExposedSpan} from '../wiring/engine/stripping';
import type {WireAnchor,PhysicalWire} from '../wiring/model/wire';
import {candidateValid,type RouteCandidate} from '../routing/routing-model';
import {extrudeWire,headingOf,validatePhysicalProposal} from '../wiring/engine/routing';
import {displaceSegment,displaceSegmentGroup,insertBend,removeBend,snappedWireVertex,previewInsertedVertex} from '../wiring/engine/segments';
import {type RedundantWireVertex,isRedundantWireVertex,redundantWireVertices,mergeRedundantWireVertices} from '../wiring/engine/redundant-vertices';
import {validJunction,validJunctionsAfterEdit,addSolderJunction} from '../wiring/engine/electrical';
import {resolveDoubleCut} from '../wiring/engine/cutting';
import {snapWireCut,type SnappedCut} from '../wiring/engine/cut-snap';
import {snapSingleWireCut,resolveSingleCut} from '../wiring/engine/single-cut';
import {remapMovedSegmentSelection,remapMovedVertices} from '../wiring/engine/segment-selection';
import type {Vec3} from '../domain/geometry';

export type ActiveTool = 'select' | 'wire' | 'move';
export type EditMode = 'board-join' | 'wire' | 'move';
export interface EditSession {
  kind:EditMode;document:ProjectDocument;
  /** Global project checkpoints frozen at session entry. */
  history:ProjectDocument[];future:ProjectDocument[];
  /** Undo/Redo for individual operations, never allowed to reach global history. */
  undoHistory:ProjectDocument[];redoHistory:ProjectDocument[];
}

export interface PlacementGesture {
  componentId: string;
  source: 'browser' | 'move' | 'rotate' | 'command';
  /** Null until pointer projection first intersects the board. */
  candidate: ComponentPlacement | null;
  /** A temporary edit, not part of the saved project or undo history. */
  validation: PlacementValidation | null;
  overBoard: boolean;
  groupOriginals?:ComponentPlacement[];
  groupCandidates?:ComponentPlacement[];
}


/** Snapshot equality, not wire count, defines whether the assembly is modified. */
export function isDocumentDirty(state: Pick<EditorState, 'document' | 'savedSnapshot'>): boolean {
  return JSON.stringify(state.document) !== state.savedSnapshot;
}

const initialDocument = createDocument();

interface EditorState {
  buildGuideMode:boolean;
  buildEditWarning:boolean;
  pendingBuildEdit:Partial<EditorState>|null;
  setBuildGuideMode:(enabled:boolean)=>void;
  updateBuildGuide:(guide:BuildGuideState)=>void;
  resolveBuildEdit:(accept:boolean)=>void;
  document: ProjectDocument;
  /** Last successfully loaded or manually saved version, independent of recovery snapshots. */
  savedSnapshot: string;
  /** User-chosen native file path. Null means Save must open a file picker. */
  projectPath: string | null;
  markSaved: (document: ProjectDocument, path: string) => void;
  saveMergeReview:{vertices:RedundantWireVertex[];activeIndex:number}|null;
  confirmWireEditMerge:()=>boolean;
  setSaveMergeReview:(review:EditorState['saveMergeReview'])=>void;
  history: ProjectDocument[];
  future: ProjectDocument[];
  tool: ActiveTool;
  /** Transient Move command armed without a target. No transaction yet. */
  pendingMoveTarget:boolean;
  editSession:EditSession|null;
  /** Explicit viewport framing requests, not document history revisions. */
  assemblyFrameRevision:number;
  acceptEditSession:()=>void;
  discardEditSession:()=>void;
  /** One command decision path for toolbar, browser dialogs and store actions. */
  prepareEditorCommand:(command:EditorCommand)=>boolean;
  activeWireId: string | null;
  /** Transient wire-handle gesture: the camera cannot orbit during it. */
  wireHandleDragging: boolean;
  setWireHandleDragging: (dragging:boolean) => void;
  selectedWireId: string | null;
  selectedWireIds:string[];
  selectAllWires:()=>void;
  deleteSelectedWires:()=>void;
  selectedNetId: string | null;
  selectNet: (id:string)=>void;
  setNetColor:(netId:string,color:string|null)=>boolean;
  setNetColorLocked:(netId:string,locked:boolean)=>boolean;
  pinLocator:{componentId:string;padNumber:string;revision:number}|null;
  locatePin:(componentId:string,padNumber:string)=>void;
  selectedWireSegmentIndex: number | null;
  /** Additive segment selections are local to the current physical wire. */
  selectedWireSegmentIndices:number[];
  selectedWireVertexIndices:number[];
  selectedWireVertexIndex:number|null;
  selectedWholeWire:boolean;
  hoveredWireInsertion:{wireId:string;segmentIndex:number;point:Vec3|null}|null;
  pendingWireVertex:{wireId:string;segmentIndex:number;point:Vec3}|null;
  setHoveredWireInsertion:(wireId:string|null,segmentIndex?:number,hit?:Vec3)=>void;
  canStageHoveredWireVertex:()=>boolean;
  stageHoveredWireVertex:()=>boolean;
  wireCutMode:boolean;
  wireVertexMode:boolean;
  wireDeleteMode:boolean;
  toggleWireDeleteMode:()=>void;
  clearAllWires:()=>boolean;
  wireStripMode:boolean;
  wireBridgeMode:boolean;
  stripFirst:{wireId:string;segmentIndex:number;t:number}|null;
  bridgeFirst:WireAnchor|null;
  toggleWireStripMode:()=>void;
  toggleWireBridgeMode:()=>void;
  stripWireAt:(wireId:string,segmentIndex:number,hit:Vec3,partial?:boolean)=>void;
  toggleWireVertexMode:()=>void;
  cancelWireVertexMode:()=>void;
  wireCutFirst:SnappedCut|null;
  toggleWireCutMode:()=>void;
  addWireCutAt:(wireId:string,index:number,point:Vec3,x:number,y:number,twoCuts?:boolean)=>void;
  cancelWireCut:()=>void;
  selectedComponentId: string | null;
  selectedComponentIds:string[];
  selectedComponentOrigin:'component'|'pin'|null;
  selectAllComponents:()=>void;
  placementGesture: PlacementGesture | null;
  selectComponent: (id: string) => void;
  toggleComponentSelection:(id:string)=>void;
  placeComponents:(componentIds:string[])=>number;
  assignComponentBoard:(componentId:string,boardId:string)=>boolean;
  clearSelection: () => void;
  placeSelectedComponent: (hole: BoardHole) => void;
  rotateSelectedComponent: () => void;
  flipSelectedComponent: () => void;
  setSelectedPlacementLocked: (locked:boolean) => void;
  unplaceSelectedComponent: () => void;
  unplaceComponents: (componentIds:string[]) => number;
  beginPlacementGesture: (componentId: string, source: PlacementGesture['source']) => boolean;
  updatePlacementGesture: (candidate: ComponentPlacement | null) => void;
  commitPlacementGesture: () => boolean;
  cancelPlacementGesture: () => void;
  beginGroupGesture:(source:'move'|'rotate')=>boolean;
  updateGroupGesture:(operation:GroupOperation)=>void;
  flipSelectedGroup:()=>boolean;
  importKiCad: (data: KiCadImport) => void;
  applyKiCadRefresh: (data: KiCadImport, unplaceForConflicts?:readonly string[]) => boolean;
  acknowledgeWireSourceMismatch: (wireId:string) => void;
  resolveKiCadFootprints: (result: {
    footprints: Record<string, PhysicalFootprint>;
    missing: MissingFootprint[];
    diagnosticsPath: string;
  }) => void;
  hoveredHole: BoardHole | null;
  selectedHole: BoardHole | null;
  pendingDisconnectHole:BoardHole|null;
  requestWireAtHole:(hole:BoardHole)=>void;
  disconnectWireAtHole:(id:string)=>boolean;
  shortcutOpen: boolean;
  notice: string | null;
  setTool: (tool: ActiveTool) => void;
  armMoveTarget:()=>void;
  finishCurrentMove: () => void;
  setHoveredHole: (hole: BoardHole | null) => void;
  /** Pure selection. Never creates wire geometry or enters an edit session. */
  selectHole:(hole:BoardHole)=>void;
  startWire: (hole: BoardHole, shareHole?:boolean) => void;
  connectActiveWire:(hole:BoardHole)=>boolean;
  joinOpenWireEnds:(firstId:string,secondId:string)=>boolean;
  reopenWireEnd:(id:string)=>boolean;
  extendActiveWire: (direction: ExtrusionDirection, signedSteps: number) => boolean;
  commitWireDrag: (next: WirePath) => boolean;
  commitWireSegmentDrag:(next:WirePath,movement?:{
    indices:readonly number[];vertices?:readonly number[];delta:Vec3;
  })=>boolean;
  finishCurrentWire: () => void;
  selectWire: (id: string, segmentIndex?: number, additive?:boolean,whole?:boolean) => void;
  selectWireVertex:(id:string,vertexIndex:number,additive?:boolean)=>void;
  editWireSegment: (direction:'x'|'y'|'z',steps:number)=>boolean;
  insertSelectedWireBend:()=>boolean;
  removeSelectedWireBend:()=>boolean;
  addWireTap:(firstId:string,secondId:string,pointMm:readonly [number,number,number])=>boolean;
  addWireHoleTap:(wireId:string,boardId:string,hole:BoardHole)=>boolean;
  removeJunction:(id:string)=>void;
  selectedBoardId:string;
  boardSelectionActive:boolean;
  assemblySelected:boolean;
  selectAssembly:()=>void;
  deselectBoard:()=>void;
  pendingEdgeJoin:{boardId:string;edge:BoardEdge}|null;
  selectBoard: (id?:string) => void;
  addBoard:(definition:BoardDefinition)=>void;
  setBoardType:(id:string,definition:BoardDefinition)=>boolean;
  rotateBoard:(id:string)=>boolean;
  removeBoard:(id:string)=>boolean;
  clickBoardEdge:(id:string,edge:BoardEdge)=>void;
  detachBoard:(targetId:string)=>void;
  cancelBoardJoin:()=>void;
  deleteWire: (id: string) => void;
  applyRoutingCandidate:(candidate:RouteCandidate,replaceWireIds?:readonly string[])=>boolean;
  renameProject: (name: string) => void;
  renameBoard:(boardId:string,name:string)=>void;
  finishWire: () => void;
  setShortcutOpen: (open: boolean) => void;
  setNotice: (notice: string | null) => void;
  changeBoard: (board:BoardDefinition) => boolean;
  autoPlacementIssues:PlaceAllIssue[];
  placeAll:(options?:PlaceAllOptions,replaceExisting?:boolean)=>void;
  placeAllAsync:(options?:PlaceAllOptions,replaceExisting?:boolean)=>Promise<void>;
  setDocument: (document: ProjectDocument, path?: string | null) => void;
  restoreRecoveryDocument: (document: ProjectDocument) => void;
  undo: () => void;
  redo: () => void;
}

function placementWarningText(warnings:string[]):string|null {
  if (!warnings.length) return null;
  const shown=warnings.slice(0,2).join('; ');
  const extra=warnings.length>2 ? `; +${warnings.length-2} more warnings` : '';
  return `Placement warning: ${shown}${extra}`;
}

function validationDocument(project:ProjectDocument,candidate:ComponentPlacement):ProjectDocument {
  const primary=assemblyBoards(project)[0].id;
  const id=candidate.boardId??primary;
  const board=assemblyBoards(project).find(item=>item.id===id);
  return {...project,board:board?.definition??project.board,
    placements:(project.placements??[]).filter(p=>(p.boardId??primary)===id)};
}
function editorDecision(state:EditorState,command:EditorCommand) {
  return decideEditorCommand({
    mode:modeFromSession(state.editSession),
    dragging:Boolean(state.placementGesture||state.wireHandleDragging),
  },command);
}
/** Commit a completed arrangement in exactly one history snapshot.
 * Both synchronous callers and time-sliced UI planning use this same code. */
function placeAllUpdate(state:EditorState,result:PlaceAllResult,
  options:PlaceAllOptions|undefined,replaceExisting:boolean) {
  const assignments={...state.document.componentBoardAssignments};
  for(const [id,choice] of Object.entries(options??{}))assignments[id]=choice.boardId;
  const changed=JSON.stringify(assignments)!==
    JSON.stringify(state.document.componentBoardAssignments??{});
  const needsChange=replaceExisting||result.placed>0||changed;
  const capacity=result.placements.filter(p=>p.stagingReason==='capacity').length;
  const incompatible=result.placements.filter(p=>p.stagingReason==='unsupported-pads').length;
  const message=result.staged
    ?`${result.fitted} fitted, ${result.staged} staged beside the boards.`+
      (capacity?' Not all items fit; a larger board is recommended.':'')+
      (incompatible?` ${incompatible} have no supported through-hole pads.`:'')
    :`${result.fitted} components fitted on the board.`;
  const warning=replaceExisting?
    ' Wires were kept in place; component connections may now be broken.':'';
  if(needsChange)
    return {...pushDocument(state,{...state.document,
      placements:result.placements,componentBoardAssignments:assignments}),
      autoPlacementIssues:result.unplaced,
      placementGesture:null,tool:'select' as const,selectedComponentId:null,
      selectedComponentIds:[],pendingMoveTarget:false,notice:message+warning};
  return {autoPlacementIssues:result.unplaced,
    notice:result.unplaced.length?
      `Could not prepare ${result.unplaced.length} components.`:
      'All components are already placed.'};
}

function newEditSession(state:EditorState,kind:EditMode):EditSession {
  return {kind,document:state.document,history:[...state.history],future:[...state.future],
    undoHistory:[],redoHistory:[]};
}
function pushDocument(state: EditorState, document: ProjectDocument) {
  if(document===state.document)return {document};
  // Source mismatch warnings persist until acknowledged, even if a vertex
  // moves. Deleting the corresponding wire removes only its stale annotation.
  if(document.wires!==state.document.wires &&
    (document.sourceMismatchWireIds?.length||document.sourceMismatchContacts)){
    const ids=new Set(document.wires.map(wire=>wire.id));
    document={...document,
      sourceMismatchWireIds:document.sourceMismatchWireIds?.filter(id=>ids.has(id)),
      sourceMismatchContacts:document.sourceMismatchContacts
        ?Object.fromEntries(Object.entries(document.sourceMismatchContacts)
          .filter(([id])=>ids.has(id)))
        :undefined,
    };
  }
  // Every edit mode owns its own per-operation history. The global project
  // history is frozen until Accept commits the session as one atomic entry.
  if(state.editSession)
    return {document,editSession:{
      ...state.editSession,
      undoHistory:[...state.editSession.undoHistory,state.document].slice(-100),
      redoHistory:[],
    }};
  return {document,history:[...state.history,state.document].slice(-100),future:[]};
}

/** One exit contract shared by Accept, Discard and legacy completion commands.
 * Document/history are deliberately excluded so Accept never rolls back edits. */
/** Keep the selected physical board across history navigation when it exists,
 * otherwise fall back only when undo/discard actually removes that board. */
function retainedBoardId(document:ProjectDocument,selectedId:string):string {
  const boards=assemblyBoards(document);
  return boards.some(board=>board.id===selectedId)?selectedId:boards[0].id;
}

function exitEditMode() {
  return {
    editSession:null, tool:'select' as const, pendingMoveTarget:false,
    placementGesture:null, wireHandleDragging:false,
    pendingEdgeJoin:null, boardSelectionActive:false, assemblySelected:false,
    selectedComponentId:null, selectedComponentIds:[],
    activeWireId:null, selectedWireId:null, selectedWireIds:[],selectedNetId:null, pinLocator:null, selectedWireSegmentIndex:null,
    selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
    selectedWireVertexIndex:null,selectedWholeWire:false,
    hoveredWireInsertion:null,pendingWireVertex:null,
    wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
    wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
    saveMergeReview:null,
    selectedHole:null,pendingDisconnectHole:null,hoveredHole:null,
    shortcutOpen:false, notice:null,
  };
}

export const useEditor = create<EditorState>((rawSet, get) => {
  // Guard the common mutation boundary, including undo, source sync and toolbar edits.
  // Keep the proposed change outside the document until the builder acknowledges it.
  const set=(update:Partial<EditorState>|((state:EditorState)=>Partial<EditorState>))=>{
    const state=get();
    if(state.pendingBuildEdit)return;
    const next=typeof update==='function'?update(state):{...update};
    if(next.document&&next.document.id===state.document.id&&state.document.buildGuide){
      next.document={...next.document,buildGuide:state.document.buildGuide};
    }
    if((state.buildGuideMode||state.document.buildGuide?.started)&&
      next.document&&next.document!==state.document&&next.document.id===state.document.id&&
      designSnapshot(next.document)!==designSnapshot(state.document)){
      if(state.buildGuideMode)return;
      if(state.document.buildGuide?.started){rawSet({buildEditWarning:true,pendingBuildEdit:next});return;}
    }
    rawSet(next);
  };
  return ({
  buildGuideMode:false,buildEditWarning:false,pendingBuildEdit:null,
  setBuildGuideMode:(enabled)=>{
    const state=get();
    if(enabled&&(state.editSession||state.placementGesture||state.wireHandleDragging)){
      rawSet({notice:'Accept or discard the current edit before opening the Build Guide.'});return;
    }
    rawSet({...exitEditMode(),buildGuideMode:enabled});
  },
  updateBuildGuide:(buildGuide)=>rawSet(state=>({document:{...state.document,buildGuide}})),
  resolveBuildEdit:(accept)=>{
    const state=get();const pending=state.pendingBuildEdit;
    // Preserve the actual physical build record even when undo restores an older document.
    rawSet({...((accept&&pending)?{...pending,document:pending.document?
      {...pending.document,buildGuide:state.document.buildGuide}:state.document}:{}),
      pendingBuildEdit:null,buildEditWarning:false,placementGesture:null,wireHandleDragging:false});
  },
  document: initialDocument,
  savedSnapshot: JSON.stringify(initialDocument),
  projectPath: null,
  saveMergeReview:null,
  setSaveMergeReview:(review)=>set({saveMergeReview:review}),
  history: [],
  future: [],
  tool: 'select',
  pendingMoveTarget:false,
  editSession:null,
  assemblyFrameRevision:0,
  prepareEditorCommand:(command)=>{
    const decision=editorDecision(get(),command);
    if(decision.kind==='reject'){
      set({notice:decision.reason});return false;
    }
    if(decision.kind==='cancel-drag-first'){
      get().cancelPlacementGesture();
      get().setWireHandleDragging(false);
      return false;
    }
    if(decision.kind==='accept-first'){
      get().acceptEditSession();
      // The Wire review must be confirmed before starting another command.
      if(get().editSession)return false;
    }
    return true;
  },
  acceptEditSession:()=>{
    const state=get();
    if(!state.editSession||state.saveMergeReview)return;
    const decision=editorDecision(state,'accept');
    if(decision.kind==='reject'){
      set({notice:decision.reason});return;
    }
    // Accepting Wire mode, not saving the project, is the point at which
    // redundant straight vertices are reviewed and optionally merged.
    if(state.editSession.kind==='wire'){
      const vertices=redundantWireVertices(state.document);
      if(vertices.length){
        set({saveMergeReview:{vertices,activeIndex:0}});
        return;
      }
    }
    if(JSON.stringify(state.editSession.document)!==JSON.stringify(state.document)){
      set({...exitEditMode(),
        history:[...state.editSession.history,state.editSession.document].slice(-100),
        future:[]});
    }else set(exitEditMode());
  },
  confirmWireEditMerge:()=>{
    const state=get(),session=state.editSession;
    if(!session||session.kind!=='wire'||!state.saveMergeReview)return false;
    const decision=editorDecision(state,'accept');
    if(decision.kind==='reject'){
      set({notice:decision.reason});return false;
    }
    const count=redundantWireVertices(state.document).length;
    const merged=mergeRedundantWireVertices(state.document);
    if(redundantWireVertices(merged).length){
      set({notice:'Wire edit not accepted: some straight vertices could not be merged.'});
      return false;
    }
    const changed=JSON.stringify(session.document)!==JSON.stringify(merged);
    set({...exitEditMode(),document:merged,
      ...(changed?{history:[...session.history,session.document].slice(-100),
        future:[]}:{}),
      notice:count?`Wire edit accepted. Merged ${count} straight ${count===1?'vertex':'vertices'}.`:null});
    // No project-file write: Ctrl/Cmd+S remains a separate operation.
    return true;
  },
  discardEditSession:()=>{
    const state=get(),snapshot=state.editSession;
    if(!snapshot)return;
    const decision=editorDecision(state,'discard');
    if(decision.kind==='cancel-drag-first'){
      if(state.placementGesture)get().cancelPlacementGesture();
      if(state.wireHandleDragging)get().setWireHandleDragging(false);
      return;
    }
    set({...exitEditMode(), document:snapshot.document,
      selectedBoardId:retainedBoardId(snapshot.document,state.selectedBoardId),
      history:[...snapshot.history],future:[...snapshot.future],autoPlacementIssues:[]});
  },
  activeWireId: null,
  wireHandleDragging: false,
  setWireHandleDragging: (dragging) => set({wireHandleDragging: dragging}),
  toggleWireDeleteMode:()=>set(state=>{
    const decision=editorDecision(state,'enter-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.wireHandleDragging)return {};
    return {tool:'wire' as const,editSession:state.editSession??newEditSession(state,'wire'),
      wireDeleteMode:!state.wireDeleteMode,wireStripMode:false,wireBridgeMode:false,
      wireCutMode:false,wireVertexMode:false,activeWireId:null,
      selectedWireVertexIndex:null,selectedWireVertexIndices:[],
      pendingDisconnectHole:null,hoveredWireInsertion:null,wireCutFirst:null,
      stripFirst:null,bridgeFirst:null,notice:null};
  }),
  clearAllWires:()=>{
    const state=get();
    if(state.editSession||state.wireHandleDragging||state.placementGesture)return false;
    if(!state.document.wires.length)return true;
    set({...pushDocument(state,{...state.document,wires:[],junctions:[]}),
      selectedWireId:null,selectedWireIds:[],activeWireId:null,selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWireVertexIndex:null,selectedWireVertexIndices:[],
      selectedWholeWire:false,pendingDisconnectHole:null,
      notice:'All wires deleted. Undo with Ctrl+Z.'});return true;
  },
  toggleWireStripMode:()=>set(state=>{
    const decision=editorDecision(state,'enter-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.wireHandleDragging||state.activeWireId)
      return {notice:'Finish the current wire before stripping insulation.'};
    return {tool:'wire' as const,
      editSession:state.editSession??newEditSession(state,'wire'),
      wireDeleteMode:false,wireStripMode:!state.wireStripMode,wireBridgeMode:false,
      wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
      hoveredWireInsertion:null,stripFirst:null,bridgeFirst:null,notice:null};
  }),
  toggleWireBridgeMode:()=>set(state=>{
    const decision=editorDecision(state,'enter-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.wireHandleDragging||state.activeWireId)
      return {notice:'Finish the current wire before creating solder bridges.'};
    return {tool:'wire' as const,
      editSession:state.editSession??newEditSession(state,'wire'),
      wireBridgeMode:!state.wireBridgeMode,wireDeleteMode:false,wireStripMode:false,
      wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
      hoveredWireInsertion:null,stripFirst:null,bridgeFirst:null,notice:null};
  }),
  stripWireAt:(wireId,segmentIndex,hit,partial=false)=>set(state=>{
    if(!state.wireStripMode||state.tool!=='wire'||state.wireHandleDragging)
      return {};
    const wire=state.document.wires.find(w=>w.id===wireId);
    if(!wire||wire.solderBridgeStart||segmentIndex<0||
      segmentIndex>=wire.points.length-1)return {};
    const from=wire.points[segmentIndex],to=wire.points[segmentIndex+1];
    const v=to.map((value,i)=>value-from[i]);
    const squared=v.reduce((sum,value)=>sum+value*value,0);
    const t=squared>1e-9?Math.min(1,Math.max(0,
      v.reduce((sum,value,i)=>sum+value*(hit[i]-from[i]),0)/squared)):0;
    if(partial&&(!state.stripFirst||state.stripFirst.wireId!==wireId||
      state.stripFirst.segmentIndex!==segmentIndex))return {
        stripFirst:{wireId,segmentIndex,t},
        notice:'Select the second boundary on this segment.'};
    const first=partial?state.stripFirst:null;
    const updated=toggleExposedSpan(wire,segmentIndex,first?.t??0,partial?t:1);
    if(updated===wire)return {stripFirst:null,notice:'Select a longer span.'};
    return {...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wireId?updated:w)}),
      stripFirst:null,notice:null};
  }),
  toggleWireCutMode:()=>{
    const state=get();
    if(state.tool!=='wire'){get().setTool('wire');}
    const ready=get();
    if(ready.tool!=='wire'||ready.wireHandleDragging)return;
    // Switching from endpoint extrusion to Pliers is a tool change, not a
    // document mutation. Leave the unfinished wire intact as an open end.
    // It must not keep ownership of the pointer while cuts are selected.
    const resume=ready.wireCutMode
      ?ready.document.wires.find(w=>w.id===ready.selectedWireId&&w.end.kind==='open')
      :undefined;
    set({activeWireId:resume?.id??null,
      selectedWireVertexIndices:resume?[resume.points.length-1]:[],
      selectedWireVertexIndex:resume?resume.points.length-1:null,
      wireCutMode:!ready.wireCutMode,wireVertexMode:false,
      wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
      hoveredWireInsertion:null,wireCutFirst:null,
      notice:null});
  },
  cancelWireCut:()=>set(state=>{
    const resume=state.document.wires.find(w=>w.id===state.selectedWireId&&
      w.end.kind==='open');
    return {wireCutMode:false,wireCutFirst:null,
      activeWireId:resume?.id??null,
      selectedWireVertexIndices:resume?[resume.points.length-1]:[],
      selectedWireVertexIndex:resume?resume.points.length-1:null};
  }),
  toggleWireVertexMode:()=>{
    if(get().tool!=='wire')get().setTool('wire');
    const state=get();
    if(state.tool!=='wire'||state.wireHandleDragging)return;
    const enabled=!state.wireVertexMode;
    const resume=enabled?undefined:
      state.document.wires.find(w=>w.id===state.selectedWireId&&w.end.kind==='open');
    set({wireVertexMode:enabled,wireCutMode:false,wireCutFirst:null,
      wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
      hoveredWireInsertion:null,pendingWireVertex:null,
      activeWireId:resume?.id??null,
      selectedWireSegmentIndices:[],selectedWireSegmentIndex:null,
      selectedWireVertexIndices:resume?[resume.points.length-1]:[],
      selectedWireVertexIndex:resume?resume.points.length-1:null,
      selectedWholeWire:false,notice:null});
  },
  cancelWireVertexMode:()=>{
    const state=get();
    if(!state.wireVertexMode)return;
    get().toggleWireVertexMode();
  },
  addWireCutAt:(wireId,index,point,_x,_y,twoCuts=false)=>{
    const state=get();
    if(!state.wireCutMode||state.wireHandleDragging)return;
    const wire=state.document.wires.find(w=>w.id===wireId);
    if(!wire)return;
    // Default: one click, one real kerf, and one atomic document transaction.
    // Shift+click starts the optional existing two-cut isolation workflow.
    if(!twoCuts&&!state.wireCutFirst){
      const projected=snapSingleWireCut(state.document,wire,index,point);
      if(!projected){
        set({notice:'Cut position is too close to a segment end.'});return;
      }
      const pieces=resolveSingleCut(wire,projected,crypto.randomUUID());
      if(!pieces){
        set({notice:'The wire cannot be split at this point.'});return;
      }
      const unrelated=state.document.wires.filter(other=>other.id!==wire.id);
      if(pieces.some(piece=>validatePhysicalProposal(state.document,piece,[
        ...unrelated,...pieces.filter(other=>other.id!==piece.id),
      ],componentObstacles(state.document)))){
        set({notice:'The cut would leave a conductor intersecting the board or another object.'});
        return;
      }
      const updated={...state.document,wires:[...unrelated,...pieces]};
      const joints=(state.document.junctions??[]).flatMap(j=>{
        if(!j.wireIds.includes(wire.id))return [j];
        for(const piece of pieces){
          const mapped:ElectricalJunction=j.kind==='solderedHole'
            ?{...j,wireIds:[piece.id]}
            :{...j,wireIds:j.wireIds.map(id=>id===wire.id?piece.id:id)};
          if(validJunction(updated,mapped))return [mapped];
        }
        return [];
      });
      set({...pushDocument(state,{...updated,junctions:joints}),
        activeWireId:null,selectedWireId:pieces[0].id,
        selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
        selectedWireVertexIndices:[],selectedWireVertexIndex:null,
        selectedWholeWire:false,
        wireCutFirst:null,notice:null});
      return;
    }
    const cut=snapWireCut(state.document,wire,index,point);
    if(!cut){set({notice:'Cut positions must coincide with a drilled board grid point on the wire.'});return;}
    const previous=state.wireCutFirst;
    if(!previous){
      set({wireCutFirst:cut,selectedWireId:wire.id,notice:'Select the second cut position to isolate a section.'});
      return;
    }
    if(previous.wireId!==cut.wireId){
      set({notice:'Both cuts must be made on the same conductor.'});return;
    }
    const distanceToStart=(c:SnappedCut)=>{
      const p=wire.points[c.segmentIndex];
      return Math.hypot(p[0]-c.point[0],p[1]-c.point[1],p[2]-c.point[2]);
    };
    const first=previous.segmentIndex<cut.segmentIndex ||
      (previous.segmentIndex===cut.segmentIndex&&
        distanceToStart(previous)<distanceToStart(cut))?previous:cut;
    const second=first===previous?cut:previous;
    if(first.segmentIndex===second.segmentIndex&&
      Math.hypot(first.point[0]-second.point[0],
        first.point[1]-second.point[1],
        first.point[2]-second.point[2])<.25){
      set({notice:'Choose two distinct cut positions.'});return;
    }
    // A second cut removes the isolated middle immediately. Only the
    // physically anchored outer sections remain, with no floating fragments
    // and no separate Keep/Delete decision.
    const pieces=resolveDoubleCut(wire,{
      first:first.segmentIndex,second:second.segmentIndex,
      firstPoint:first.point,secondPoint:second.point,
    },crypto.randomUUID());
    if(!pieces){
      set({notice:'These cut positions cannot produce valid anchored sections.'});
      return;
    }
    const unrelated=state.document.wires.filter(other=>other.id!==wire.id);
    if(pieces.some(piece=>validatePhysicalProposal(state.document,piece,[
      ...unrelated,...pieces.filter(other=>other.id!==piece.id),
    ],componentObstacles(state.document)))){
      set({notice:'The cuts would produce an invalid or colliding conductor.'});
      return;
    }
    const updated={...state.document,wires:[...unrelated,...pieces]};
    const junctions=(state.document.junctions??[]).flatMap(j=>{
      if(!j.wireIds.includes(wire.id))return [j];
      for(const survivor of pieces){
        const mapped:ElectricalJunction=j.kind==='solderedHole'
          ?{...j,wireIds:[survivor.id]}
          :{...j,wireIds:j.wireIds.map(id=>
              id===wire.id?survivor.id:id)};
        if(validJunction(updated,mapped))return [mapped];
      }
      return [];
    });
    set({...pushDocument(state,{...updated,junctions}),
      selectedWireId:pieces[0].id,selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
      selectedWireVertexIndex:null,selectedWholeWire:false,
      activeWireId:null,wireCutFirst:null,notice:null});
  },
  selectedWireId: null,
  selectedWireIds:[],
  selectedNetId: null,
  pinLocator:null,
  selectedWireSegmentIndex: null,
  selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
  selectedWireVertexIndex:null,selectedWholeWire:false,
  hoveredWireInsertion:null,pendingWireVertex:null,
  wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
  wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
  selectedComponentId: null,
  selectedComponentIds:[],
  selectedComponentOrigin:null,
  selectedBoardId:PRIMARY_BOARD_ID,
  boardSelectionActive:false,
  assemblySelected:false,
  pendingEdgeJoin:null,
  placementGesture: null,
  hoveredHole: null,
  selectedHole: null,
  pendingDisconnectHole:null,
  shortcutOpen: false,
  notice: null,
  autoPlacementIssues: [],

  setTool:(requested)=>{
    const pendingHole=get().selectedHole;
    set(state=>{
    const command=requested==='move'?'enter-move' as const:
      requested==='wire'?'enter-wire' as const:null;
    if(command){
      const decision=editorDecision(state,command);
      if(decision.kind==='reject')return {notice:decision.reason};
    }
    const eligible=requested!=='move'||canMoveSelection(
      state.selectedComponentIds,state.document.placements??[]);
    const pendingMoveTarget=requested==='move'&&!eligible;
    const tool=eligible?requested:'select';
    const desired=tool==='move'?'move':tool==='wire'?'wire':null;
    const resumable=tool==='wire'
      ?state.document.wires.find(w=>w.id===(state.selectedWireId??state.activeWireId)&&
        w.end.kind==='open'):undefined;
    const finished=tool==='wire'&&!resumable
      ?state.document.wires.find(w=>w.id===state.selectedWireId &&
        w.end.kind==='connected'):undefined;
    // Opening a finished wire through W immediately exposes a usable
    // interior segment gizmo, just like picking it after entering Wire mode.
    const firstMovable=finished&&finished.points.length>=4
      ?Math.max(1,Math.min(state.selectedWireSegmentIndex??1,
        finished.points.length-3)):null;
    if(state.editSession&&desired!==state.editSession.kind)
      return {notice:'Accept or discard the current editing mode first.'};
    return {placementGesture:null,wireHandleDragging:false,tool,pendingMoveTarget,
      // Arm Move without opening a transaction; selecting a valid target opens
      // the same single edit session the direct-selection path already uses.
      editSession:desired&&!state.editSession?newEditSession(state,desired):state.editSession,
      wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
      wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
      pendingDisconnectHole:null,
      activeWireId:resumable?.id??null,
      selectedWireVertexIndices:resumable?[resumable.points.length-1]:[],
      selectedWireVertexIndex:resumable?resumable.points.length-1:null,
      selectedWireSegmentIndices:firstMovable===null?[]:[firstMovable],
      selectedWireSegmentIndex:firstMovable,
      selectedWholeWire:false,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedNetId:tool==='wire'?null:state.selectedNetId,
      selectedComponentId:tool==='wire'?null:state.selectedComponentId,
      selectedComponentIds:tool==='wire'?[]:state.selectedComponentIds,
      boardSelectionActive:tool==='wire'?false:state.boardSelectionActive,
      pendingEdgeJoin:tool==='wire'?null:state.pendingEdgeJoin,
      selectedHole:tool==='move'?null:state.selectedHole,
      hoveredHole:tool==='move'?null:state.hoveredHole,
      shortcutOpen:false,notice:null};
    });
    if(requested==='wire'&&pendingHole&&get().tool==='wire'&&
      get().editSession?.kind==='wire'&&!get().activeWireId)
      get().startWire(pendingHole);
  },
  armMoveTarget:()=>set(state=>{
    const decision=editorDecision(state,'enter-move');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.editSession?.kind==='move')return {};
    if(state.pendingMoveTarget)
      return {pendingMoveTarget:false,tool:'select' as const,notice:null};
    // Toolbar Move is always a pick-first command, even if a component
    // is already selected. Contextual W remains a direct selection command.
    return {pendingMoveTarget:true,tool:'select' as const,
      activeWireId:null,shortcutOpen:false,
      notice:'Click a component or footprint to move. Ctrl/Cmd-click to build a group.'};
  }),
  setHoveredHole: (hole) => set({ hoveredHole: hole }),
  selectHole:(hole)=>set(state=>{
    const decision=editorDecision(state,'select-hole');
    if(decision.kind==='reject')return {notice:decision.reason};
    const boards=assemblyBoards(state.document);
    const owner=boards.find(item=>item.id===(hole.boardId??boards[0].id));
    if(!owner||!boardHasHole(owner.definition,hole.column,hole.row))
      return {notice:'The selected hole is not on an available board.'};
    return {...selectTarget({kind:'hole',hole}),
      selectedBoardId:owner.id,
      selectedWireSegmentIndex:null,pendingDisconnectHole:null,
      pendingWireVertex:null,hoveredWireInsertion:null,
      tool:state.tool==='move'?'select' as const:state.tool,
      notice:null};
  }),
  selectAllWires:()=>set(state=>{
    const decision=editorDecision(state,'select-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.editSession||state.activeWireId)
      return {notice:'Accept or discard the active editing mode before selecting all wires.'};
    const selectable=state.document.wires.filter(w=>!w.solderBridgeStart);
    if(!selectable.length)return {notice:'No wires to select.'};
    return {...selectTarget({kind:'none'}),selectedWireIds:selectable.map(w=>w.id),
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWireVertexIndex:null,selectedWireVertexIndices:[],
      selectedWholeWire:false,tool:'select' as const,pendingMoveTarget:false,notice:null};
  }),
  deleteSelectedWires:()=>set(state=>{
    const decision=editorDecision(state,'delete-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.activeWireId)return {notice:'Finish the active wire before deleting the selection.'};
    const existing=new Set(state.document.wires.map(w=>w.id));
    const ids=state.selectedWireIds.filter(id=>existing.has(id));
    if(!ids.length)return {};
    const removed=new Set(ids);
    return {...pushDocument(state,{...state.document,
      wires:state.document.wires.filter(w=>!removed.has(w.id)),
      junctions:(state.document.junctions??[]).filter(j=>j.wireIds.every(id=>!removed.has(id)))}),
      ...selectTarget({kind:'none'}),selectedWireIds:[],activeWireId:null,
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWireVertexIndex:null,selectedWireVertexIndices:[],selectedWholeWire:false,
      notice:ids.length+' wire'+(ids.length===1?'':'s')+' deleted. Undo to restore.'};
  }),
  selectAllComponents:()=>set(state=>{
    const decision=editorDecision(state,'select-components');
    if(decision.kind==='reject')return {notice:decision.reason};
    const ids=state.document.kicad?.components.map(c=>c.id)??[];
    if(!ids.length)return {};
    return {...selectTarget({kind:'components',ids}),selectedWireIds:[],
      selectedComponentOrigin:'component' as const,
      tool:state.editSession?.kind==='move'?'move' as const:'select' as const,
      notice:null};
  }),
  toggleComponentSelection:(id)=>set(state=>{
    if(!state.document.kicad?.components.some(c=>c.id===id))return {};
    if(state.editSession?.kind==='move')
      return {notice:'Accept or discard Move mode before changing the selection.'};
    const decision=editorDecision(state,'select-components');
    if(decision.kind==='reject')return {notice:decision.reason};
    const current=state.selectedComponentIds;
    const ids=current.includes(id)?current.filter(item=>item!==id):[...current,id];
    // A Move session was rejected above, so this selection always returns
    // to Select. Do not compare against an already-narrowed mode.
    return {...selectTarget({kind:'components',ids}),selectedWireIds:[],
      selectedComponentOrigin:'component' as const,
      tool:'select' as const,notice:null};
  }),
  selectComponent: (id) => set((state) => {
    const decision=editorDecision(state,'select-components');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (!state.document.kicad?.components.some(component => component.id === id)) return {};
    if(state.editSession?.kind==='move'){
      // Clicking an already selected group member must not collapse the group
      // while its single Move transaction owns the gizmo.
      if(state.selectedComponentIds.includes(id))return {};
      return {notice:'Accept or discard Move mode before switching the active selection.'};
    }
    if(state.pendingMoveTarget){
      // Clicking an existing selection moves the whole group. A new target
      // replaces it, and Ctrl/Cmd-click remains additive via toggleSelection.
      const ids=state.selectedComponentIds.includes(id)
        ?state.selectedComponentIds:[id];
      const target={...selectTarget({kind:'components',ids}),
        selectedComponentOrigin:'component' as const};
      if(!canMoveSelection(ids,state.document.placements??[]))
        return {...target,selectedBoardId:componentBoardOwner(state.document,id),
          notice:'Select only unlocked, placed components or footprints to move.'};
      return {...target,selectedBoardId:componentBoardOwner(state.document,id),
        tool:'move' as const, pendingMoveTarget:false,
        editSession:newEditSession(state,'move'),notice:null};
    }
    return {
      ...selectTarget({kind:'components',ids:[id]}),
      selectedComponentOrigin:'component' as const,
      selectedBoardId:componentBoardOwner(state.document,id),
      // Move-session selection was handled above. Here the editor is
      // necessarily outside Move, so retain the current non-Move tool.
      tool:state.tool,
    };
  }),
  assignComponentBoard:(componentId,boardId)=>{
    const state=get();
    const decision=editorDecision(state,'assign-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return false;}
    if(!assemblyBoards(state.document).some(item=>item.id===boardId)||
       !state.document.kicad?.components.some(c=>c.id===componentId))return false;
    const previous=state.document.placements?.find(p=>p.componentId===componentId);
    if(previous&&(previous.boardId??assemblyBoards(state.document)[0].id)!==boardId){
      set({notice:'Unplace the component before assigning a different board.'});return false;
    }
    if(state.document.componentBoardAssignments?.[componentId]===boardId){
      set({selectedBoardId:boardId});return true;
    }
    set({...pushDocument(state,{...state.document,componentBoardAssignments:{
      ...state.document.componentBoardAssignments,[componentId]:boardId,
    }}),selectedBoardId:boardId});
    return true;
  },
  selectNet:(id)=>set(state=>{
    const decision=editorDecision(state,'select-assembly');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(!state.document.kicad?.components.some(c=>
      Object.values(c.pins).includes(id)) || !isRoutableKiCadNet(id))return {};
    return {...selectTarget({kind:'net',id}),activeWireId:null,
      selectedWireSegmentIndex:null,tool:'select',pendingMoveTarget:false,notice:null};
  }),
  setNetColor:(netId,color)=>{
    const state=get();
    if(!isRoutableKiCadNet(netId)||!state.document.kicad?.components.some(c=>
      Object.values(c.pins).includes(netId))||
      (color!==null&&!/^#[0-9a-f]{6}$/i.test(color)))return false;
    const next={...state.document.netColors};
    const nextLocks={...state.document.netColorLocks};
    if(color!==null){
      const owner=reservedColourOwner(state.document,color,netId);
      if(owner){set({notice:'Colour reserved for '+owner+'. Unlock it there first.'});return false;}
      next[netId]=color.toLowerCase();
      if(nextLocks[netId]){
        for(const [otherNet,otherColor] of Object.entries(next)){
          if(otherNet!==netId&&!nextLocks[otherNet]&&
            otherColor?.toLowerCase()===color.toLowerCase())delete next[otherNet];
        }
      }
    }else{
      delete next[netId];
      // Automatic colours cannot be reserved: clearing a swatch also clears its lock.
      delete nextLocks[netId];
    }
    if(JSON.stringify(next)===JSON.stringify(state.document.netColors??{})&&
      JSON.stringify(nextLocks)===JSON.stringify(state.document.netColorLocks??{}))return true;
    set({...pushDocument(state,{...state.document,
      netColors:Object.keys(next).length?next:undefined,
      netColorLocks:Object.keys(nextLocks).length?nextLocks:undefined}),notice:null});
    return true;
  },
  setNetColorLocked:(netId,locked)=>{
    const state=get();
    if(!isRoutableKiCadNet(netId))return false;
    const next={...state.document.netColorLocks};
    const colour=state.document.netColors?.[netId]??electricalNetColor(netId);
    const colors={...state.document.netColors};
    let released=0;
    if(locked){
      const owner=reservedColourOwner(state.document,colour,netId);
      if(owner){set({notice:'Colour already reserved for '+owner+'.'});return false;}
      // Reserve this swatch exclusively and release earlier unlocked assignments.
      next[netId]=true;
      colors[netId]=colour.toLowerCase();
      for(const [id,value] of Object.entries(colors)){
        if(id!==netId&&!next[id]&&value?.toLowerCase()===colour.toLowerCase()){
          delete colors[id];released++;
        }
      }
    }else delete next[netId];
    if(JSON.stringify(next)===JSON.stringify(state.document.netColorLocks??{})&&
      JSON.stringify(colors)===JSON.stringify(state.document.netColors??{}))return true;
    set({...pushDocument(state,{...state.document,
      netColorLocks:Object.keys(next).length?next:undefined,
      netColors:Object.keys(colors).length?colors:undefined}),
      notice:released?'Colour reserved. '+released+' conflicting assignment(s) reset.':null});
    return true;
  },
  locatePin:(componentId,padNumber)=>{
    const state=get();
    const source=state.document.kicad?.components.find(c=>c.id===componentId);
    if(!source||!isRoutableKiCadNet(source.pins[padNumber]??''))return;
    const decision=editorDecision(state,'select-components');
    if(decision.kind==='reject'){set({notice:decision.reason});return;}
    const placed=state.document.placements?.some(p=>p.componentId===componentId);
    const graph=electricalForProject(state.document);
    const physical=graph.pins.some(pin=>pin.componentId===componentId&&
      pin.padNumber===padNumber);
    set({...selectTarget({kind:'components',ids:[componentId]}),
      selectedComponentOrigin:'pin',
      pinLocator:physical?{componentId,padNumber,
        revision:(state.pinLocator?.revision??0)+1}:null,
      tool:'select',notice:!placed?'Place '+source.reference+
        ' before locating pin '+padNumber+'.':
        !physical?'Physical pad '+source.reference+'.'+padNumber+
        ' is not available in the imported footprint.':null});
  },
  selectAssembly:()=>set(state=>{
    const decision=editorDecision(state,'select-assembly');
    if(decision.kind==='reject')return {notice:decision.reason};
    return {...selectTarget({kind:'assembly'}),activeWireId:null,
      pendingWireVertex:null,hoveredWireInsertion:null,
      tool:'select',pendingMoveTarget:false,notice:null};
  }),
  clearSelection:()=>set(state=>{
    const decision=editorDecision(state,'clear-selection');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.activeWireId)return {};
    return {...selectTarget({kind:'none'}),placementGesture:null,selectedWireIds:[],
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWireVertexIndices:[],selectedWireVertexIndex:null,selectedWholeWire:false,
      pendingWireVertex:null,hoveredWireInsertion:null,
      pendingDisconnectHole:null,
      tool:state.tool==='move'?'select':state.tool};
  }),
  beginPlacementGesture: (componentId, source) => {
    const state=get();
    if(state.placementGesture){
      set({notice:'Release the current component drag before beginning another.'});
      return false;
    }
    if(source==='move'||source==='rotate'){
      if(state.editSession?.kind!=='move'||state.tool!=='move'){
        set({notice:'Enter Move mode before using a component gizmo.'});
        return false;
      }
    }else{
      const decision=editorDecision(state,'begin-browser-drag');
      if(decision.kind==='reject'){
        set({notice:decision.reason});return false;
      }
    }
    if (!state.document.kicad?.components.some(c => c.id===componentId)) return false;
    if (state.tool==='move'&&state.selectedComponentId&&state.selectedComponentId!==componentId){
      set({notice:'Press Space to finish moving the current component first.'});
      return false;
    }
    const original = state.document.placements?.find(p=>p.componentId===componentId);
    if (original?.locked) {
      set({notice:'Unlock this component before changing its placement.'});
      return false;
    }
    const candidate = original ? { ...original, anchorHole:{...original.anchorHole} } : null;
    set({
      ...selectTarget({kind:'components',ids:[componentId]}),
      activeWireId: null, shortcutOpen: false,
      placementGesture: {
        componentId, source, candidate,
        validation: candidate ? validatePlacement(validationDocument(state.document,candidate),candidate) : null,
        overBoard: Boolean(candidate && source !== 'browser'),
      },
      notice:null,
    });
    return true;
  },
  updatePlacementGesture: (candidate) => set((state) => {
    const gesture = state.placementGesture;
    if (!gesture) return {};
    if (candidate && gesture.componentId!==candidate.componentId) return {};
    const old = gesture.candidate;
    if (old?.boardId===candidate?.boardId
      && old?.anchorHole.column===candidate?.anchorHole.column
      && old?.anchorHole.row===candidate?.anchorHole.row
      && old?.rotationQuarterTurns===candidate?.rotationQuarterTurns
      && old?.rotationDeg===candidate?.rotationDeg
      && old?.side===candidate?.side
      && old?.freePositionMm?.[0]===candidate?.freePositionMm?.[0]
      && old?.freePositionMm?.[1]===candidate?.freePositionMm?.[1]
      && gesture.overBoard===Boolean(candidate)) return {};
    return {
      placementGesture: { ...gesture, candidate, overBoard:Boolean(candidate),
        validation:candidate?validatePlacement(validationDocument(state.document,candidate),candidate):null },
    };
  }),
  commitPlacementGesture: () => {
    const state = get();
    const gesture = state.placementGesture;
    if (!gesture) return false;
    const placement = gesture.candidate;
    if(gesture.groupCandidates?.length){
      const candidates=gesture.groupCandidates;
      const current=new Set(candidates.map(p=>p.componentId));
      const valid=candidates.every(p=>!p.locked&&
        validatePlacement(validationDocument({
          ...state.document,placements:[
            ...(state.document.placements??[]).filter(old=>!current.has(old.componentId)),
            ...candidates,
          ],
        },p),p).canPlace);
      if(!valid){
        set({placementGesture:null,
          notice:'Group placement is invalid. The group has not moved.'});
        return false;
      }
      const placements=[...(state.document.placements??[]).filter(p=>
        !current.has(p.componentId)),...candidates];
      const assignments={...state.document.componentBoardAssignments};
      for(const item of candidates)
        assignments[item.componentId]=item.boardId??assemblyBoards(state.document)[0].id;
      const unchanged=JSON.stringify(state.document.placements)===JSON.stringify(placements);
      set({...(unchanged?{}:pushDocument(state,{
          ...state.document,placements,componentBoardAssignments:assignments,
        })),
        placementGesture:null,tool:state.editSession?.kind==='move'?'move':'select',
        notice:null});
      return true;
    }
    if (state.document.placements?.some(p =>
      p.componentId===gesture.componentId && p.locked)) {
      set({placementGesture:null,
        tool:state.editSession?.kind==='move'?'move':'select',
        notice:'Placement is locked.'});
      return false;
    }
    const issues = placement && validatePlacement(validationDocument(state.document,placement),placement);
    if (!placement || !gesture.overBoard || !issues?.canPlace) {
      set({ placementGesture:null,
        tool:state.editSession?.kind==='move'?'move':'select',
        notice:issues?.errors.join('; ')||null });
      return false;
    }
    const existing = state.document.placements??[];
    const previous = existing.find(p=>p.componentId===gesture.componentId);
    if (previous && previous.boardId===placement.boardId
      && previous.anchorHole.column===placement.anchorHole.column
      && previous.anchorHole.row===placement.anchorHole.row
      && previous.rotationQuarterTurns===placement.rotationQuarterTurns
      && previous.rotationDeg===placement.rotationDeg
      && previous.side===placement.side
      && previous.freePositionMm?.[0]===placement.freePositionMm?.[0]
      && previous.freePositionMm?.[1]===placement.freePositionMm?.[1]) {
      set({placementGesture:null,
        tool:state.editSession?.kind==='move'?'move':'select',
        notice:null});
      return true;
    }
    const transferred=Boolean(previous &&
      (previous.boardId??assemblyBoards(state.document)[0].id)!==
      (placement.boardId??assemblyBoards(state.document)[0].id));
    set({
      ...pushDocument(state,{
        ...state.document,
        placements:[...existing.filter(p=>p.componentId!==gesture.componentId),placement],
        componentBoardAssignments:{
          ...state.document.componentBoardAssignments,
          [placement.componentId]:placement.boardId??assemblyBoards(state.document)[0].id,
        },
      }),
      selectedBoardId:placement.boardId??assemblyBoards(state.document)[0].id,
      placementGesture:null,
      tool:state.editSession?.kind==='move'?'move':'select',
      activeWireId:null,selectedWireId:null,
      notice:transferred
        ?'Component moved to another board. Existing wires remain in place and may need reconnecting.'
        :placementWarningText(issues.warnings),
    });
    return true;
  },
  beginGroupGesture:(source)=>{
    const state=get();
    if(state.placementGesture||state.editSession?.kind!=='move')return false;
    const selected=new Set(state.selectedComponentIds);
    const originals=(state.document.placements??[]).filter(p=>selected.has(p.componentId));
    if(originals.length<2||!canMoveSelection(state.selectedComponentIds,
      state.document.placements??[])){
      set({notice:'Select at least two unlocked, placed components to transform together.'});
      return false;
    }
    set({placementGesture:{componentId:originals[0].componentId,source,
      candidate:originals[0],validation:null,overBoard:true,
      groupOriginals:originals,groupCandidates:originals},notice:null});
    return true;
  },
  updateGroupGesture:(operation)=>set(state=>{
    const gesture=state.placementGesture;
    if(!gesture?.groupOriginals)return {};
    const groupCandidates=transformComponentGroup(
      state.document,gesture.groupOriginals,operation);
    return {placementGesture:{...gesture,
      candidate:groupCandidates[0]??null,groupCandidates,overBoard:true}};
  }),
  flipSelectedGroup:()=>{
    const state=get(),selected=new Set(state.selectedComponentIds);
    const originals=(state.document.placements??[]).filter(p=>selected.has(p.componentId));
    if(originals.length<2||!canMoveSelection(state.selectedComponentIds,
      state.document.placements??[])||state.placementGesture)
      return false;
    const candidates=transformComponentGroup(state.document,originals,{kind:'flip'});
    const ids=new Set(candidates.map(p=>p.componentId));
    const assignments={...state.document.componentBoardAssignments};
    for(const item of candidates)
      assignments[item.componentId]=item.boardId??assemblyBoards(state.document)[0].id;
    set({...pushDocument(state,{...state.document,
      placements:[...(state.document.placements??[]).filter(p=>!ids.has(p.componentId)),
        ...candidates],componentBoardAssignments:assignments}),
      tool:state.editSession?.kind==='move'?'move':'select',notice:null});
    return true;
  },
  cancelPlacementGesture: () => set(state=>state.placementGesture ? {
    placementGesture:null,tool:state.editSession?.kind==='move'?'move':'select',
    notice:null,
  } : {}),
  placeSelectedComponent: (hole) => set((state) => {
    const decision=editorDecision(state,'place-selected');
    if(decision.kind==='reject')return {notice:decision.reason};
    const componentId = state.selectedComponentId;
    if (!componentId || !state.document.kicad?.components.some(c => c.id === componentId)) {
      return { notice: 'Choose an imported KiCad component first.', tool: 'select' };
    }
    const boardId=state.document.placements?.find(p=>p.componentId===componentId)?.boardId??
      state.document.componentBoardAssignments?.[componentId]??state.selectedBoardId;
    const board=assemblyBoards(state.document).find(item=>item.id===boardId)?.definition??
      state.document.board;
    if (!Number.isInteger(hole.column) || !Number.isInteger(hole.row)
      || hole.column < 0 || hole.row < 0 || hole.column >= board.columns || hole.row >= board.rows) {
      return { notice: 'Component anchor must be on a drilled board hole.' };
    }
    const existing = state.document.placements ?? [];
    const previous = existing.find(p => p.componentId === componentId);
    if (previous?.locked) return {notice:'Unlock this component before moving it.'};
    if (previous?.boardId === boardId && previous.anchorHole.column === hole.column
      && previous.anchorHole.row === hole.row && !previous.freePositionMm) {
      return { tool: 'select', notice: 'Component already at this hole.' };
    }
    const placement = previous
      ? { ...previous, boardId,anchorHole: { ...hole }, freePositionMm: undefined }
      : { componentId, boardId,anchorHole: { ...hole }, rotationQuarterTurns: 0 as const, side: 'top' as const };
    const check = validatePlacement(validationDocument(state.document,placement),placement);
    if (!check.canPlace) return { notice:check.errors.join('; ') };
    return {
      ...pushDocument(state, {
        ...state.document,
        placements: [...existing.filter(p => p.componentId !== componentId), placement],
        componentBoardAssignments:{...state.document.componentBoardAssignments,[componentId]:boardId},
      }),
      selectedBoardId:boardId,
      tool: 'select', placementGesture: null, activeWireId: null, selectedHole: null, selectedWireId: null,
      notice: placementWarningText(check.warnings)
        ?? (previous ? 'Component moved. Undo with Ctrl+Z.' : 'Component placed. Undo with Ctrl+Z.'),
    };
  }),
  rotateSelectedComponent: () => set((state) => {
    const decision=editorDecision(state,'transform-selected');
    if(decision.kind==='reject')return {notice:decision.reason};
    const id=state.selectedComponentId;
    const previous=state.document.placements?.find(p=>p.componentId===id);
    if (!previous) return { notice:'Place this component before rotating it.' };
    if (previous.locked) return {notice:'Unlock this component before rotating it.'};
    const updated: ComponentPlacement={
      ...previous,
      rotationQuarterTurns:((previous.rotationQuarterTurns+1)%4) as 0|1|2|3,
      rotationDeg:undefined,
    };
    const validation=validatePlacement(validationDocument(state.document,updated),updated);
    if (!validation.canPlace) return {notice:validation.errors.join('; ')};
    return {
      ...pushDocument(state,{
        ...state.document,
        placements:state.document.placements!.map(p=>p.componentId===id?updated:p),
      }),
      placementGesture:null,
      notice:placementWarningText(validation.warnings),
    };
  }),
  flipSelectedComponent: () => set((state) => {
    const decision=editorDecision(state,'transform-selected');
    if(decision.kind==='reject')return {notice:decision.reason};
    const id=state.selectedComponentId;
    const previous=state.document.placements?.find(p=>p.componentId===id);
    if (!previous) return {};
    if (previous.locked) return {notice:'Unlock this component before flipping it.'};
    const updated: ComponentPlacement={
      ...previous,side:previous.side==='top'?'bottom':'top',
    };
    const validation=validatePlacement(validationDocument(state.document,updated),updated);
    if (!validation.canPlace) return {notice:validation.errors.join('; ')};
    return {
      ...pushDocument(state,{
        ...state.document,
        placements:state.document.placements!.map(p=>p.componentId===id?updated:p),
      }),
      placementGesture:null,
      notice:placementWarningText(validation.warnings),
    };
  }),
  setSelectedPlacementLocked: (locked) => set(state => {
    const decision=editorDecision(state,'change-lock');
    if(decision.kind==='reject')return {notice:decision.reason};
    const id=state.selectedComponentId;
    const placement=state.document.placements?.find(p=>p.componentId===id);
    if (!id || !placement || Boolean(placement.locked)===locked) return {};
    return {
      ...pushDocument(state,{
        ...state.document,
        placements:state.document.placements!.map(p =>
          p.componentId===id ? {...p,locked} : p),
      }),
      placementGesture:null,
      tool:'select',
      notice:locked?'Placement locked.':'Placement unlocked.',
    };
  }),
  placeComponents:(componentIds)=>{
    const state=get();
    if(state.editSession&&state.editSession.kind!=='move'){
      set({notice:'Accept or discard the current mode before placing components.'});return 0;
    }
    if(state.placementGesture)return 0;
    const requested=new Set(componentIds);
    const missing=(state.document.kicad?.components??[])
      .filter(c=>requested.has(c.id)&&
        !(state.document.placements??[]).some(p=>p.componentId===c.id));
    if(!missing.length)return 0;
    // Keep ALL KiCad component records for existing placement/mesh collision
    // checks. Only the pending set is narrowed to selected IDs.
    const result=planPlaceAll(state.document,{},useModelAssets.getState().records,
      missing.map(c=>c.id));
    if(!result.placed){
      set({notice:'No selected components could be placed. Check their imported footprints.'});
      return 0;
    }
    set({...pushDocument(state,{...state.document,placements:result.placements}),
      selectedComponentId:null,
      selectedComponentIds:[...requested],
      autoPlacementIssues:result.unplaced,placementGesture:null,
      tool:state.editSession?.kind==='move'?'move':'select',
      notice:`Placed ${result.fitted} selected components on boards.`+
        (result.staged?` ${result.staged} staged beside the circuit; consider a larger board.`:'')});
    return result.placed;
  },
  unplaceComponents:(componentIds)=>{
    const decision=editorDecision(get(),'unplace');
    if(decision.kind==='reject'){
      set({notice:decision.reason});return 0;
    }
    const before=get();
    const requested=new Set(componentIds);
    const removable=(before.document.placements??[]).filter(p=>
      requested.has(p.componentId)&&!p.locked);
    if(!removable.length)return 0;
    // The confirmation dialog may have been opened in Move mode. Accept the
    // prior checkpoint *only* for a real mutation, never for a no-op request.
    if(decision.kind==='accept-first'){
      get().acceptEditSession();
      if(get().editSession)return 0;
    }
    const state=get();
    const removeIds=new Set(removable.map(p=>p.componentId));
    set({...pushDocument(state,{...state.document,
      placements:(state.document.placements??[]).filter(p=>!removeIds.has(p.componentId)),
    }),...exitEditMode(),autoPlacementIssues:[],
      notice:`Unplaced ${removable.length} components.`+
        (componentIds.length>removable.length?
          ' Locked or unplaced components were left unchanged.':'')+
        ' Undo is available.'});
    return removable.length;
  },
  unplaceSelectedComponent:()=>{
    const id=get().selectedComponentId;
    if(id)get().unplaceComponents([id]);
  },
  applyKiCadRefresh:(data,unplaceForConflicts=[])=>{
    const state=get();
    if(state.editSession||state.placementGesture||state.wireHandleDragging){
      set({notice:'Finish or discard the current edit before synchronizing KiCad.'});
      return false;
    }
    try{
      const updated=applyKiCadSource(state.document,data,unplaceForConflicts);
      if(updated===state.document)return false;
      const validIds=new Set(data.components.map(c=>c.id));
      const validNets=new Set(data.components.flatMap(c=>Object.values(c.pins)));
      set({...pushDocument(state,updated),
        selectedComponentIds:state.selectedComponentIds.filter(id=>validIds.has(id)),
        selectedComponentId:state.selectedComponentId&&validIds.has(state.selectedComponentId)
          ?state.selectedComponentId:null,
        selectedNetId:state.selectedNetId&&validNets.has(state.selectedNetId)
          ?state.selectedNetId:null,
        pinLocator:state.pinLocator&&validIds.has(state.pinLocator.componentId)
          ?state.pinLocator:null,
        autoPlacementIssues:[],
        notice:unplaceForConflicts.length
          ?'KiCad synchronized. Affected components were explicitly unplaced; wires remain for review. Undo is available.'
          :'KiCad changes accepted. Physical wires preserved; electrical checks refreshed.',
      });
      return true;
    }catch(error){
      set({notice:error instanceof Error?error.message:String(error)});
      return false;
    }
  },
  acknowledgeWireSourceMismatch:(wireId)=>{
    const state=get();
    if(state.editSession||state.placementGesture||state.wireHandleDragging){
      set({notice:'Finish the current edit before acknowledging this warning.'});
      return;
    }
    if(!state.document.sourceMismatchWireIds?.includes(wireId))return;
    const original=Object.fromEntries(Object.entries(
      state.document.sourceMismatchContacts??{}).filter(([id])=>id!==wireId));
    set({...pushDocument(state,{...state.document,
      sourceMismatchWireIds:state.document.sourceMismatchWireIds.filter(id=>id!==wireId),
      sourceMismatchContacts:Object.keys(original).length?original:undefined}),
      notice:'Wire source mismatch acknowledged. Undo is available.'});
  },
  importKiCad: (data) => set((state) => ({
    ...pushDocument(state, { ...state.document, kicad: data }),
    selectedComponentId: null, selectedComponentIds:[], selectedWireId: null, selectedNetId:null, selectedHole: null,
    activeWireId: null, placementGesture: null, tool: 'select', pendingMoveTarget:false,
    editSession:null, notice: null,
    autoPlacementIssues:[],
  })),
  resolveKiCadFootprints: (result) => set(state => {
    const source = state.document.kicad;
    if (!source) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        kicad: {
          ...source,
          footprints: { ...source.footprints, ...result.footprints },
          missingFootprints: result.missing,
          diagnosticsPath: result.diagnosticsPath,
        },
      }),
      notice: null,
    };
  }),
  placeAll:(options,replaceExisting=false)=>{
    if(!get().prepareEditorCommand('place-all'))return;
    const state=get();
    const source=replaceExisting?{...state.document,placements:[]}:state.document;
    const result=planPlaceAll(source,options,useModelAssets.getState().records);
    set(placeAllUpdate(state,result,options,replaceExisting));
  },
  placeAllAsync:async(options,replaceExisting=false)=>{
    if(!get().prepareEditorCommand('place-all'))return;
    const original=get();
    const source=replaceExisting?{...original.document,placements:[]}:original.document;
    const existing=new Set((source.placements??[]).map(p=>p.componentId));
    const pending=source.kicad?.components.filter(c=>!existing.has(c.id)).length??0;
    const task=beginLoading('Arranging component placements',
      {priority:30,total:pending||undefined,blocking:true});
    try {
      const result=await planPlaceAllAsync(source,options,useModelAssets.getState().records,
        progress=>task.progress(progress.completed,progress.total),
        ()=>get().document!==original.document);
      // User may have opened another project while planning. Never commit stale
      // geometry or overwrite another document's undo/redo checkpoint.
      if(!result||get().document!==original.document)return;
      set(placeAllUpdate(get(),result,options,replaceExisting));
      // Keep the viewport blurred while React commits the placed 3D models.
      await new Promise<void>(resolve=>requestAnimationFrame(
        ()=>requestAnimationFrame(()=>resolve())));
    } catch(error){
      set({notice:`Could not arrange components: ${String(error)}`});
    } finally {
      task.finish();
    }
  },
  changeBoard: (board) => {
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return false;}
    const current=state.document;
    const primaryId=assemblyBoards(current)[0].id;
    if(assemblyBoards(current).some(item=>item.joinedTo?.boardId===primaryId)){
      set({notice:'Separate joined boards before changing their type.'});
      return false;
    }
    const result=replaceBoardDefinition(current,primaryId,board);
    if(!result)return false;
    const removed=result.removedWires;
    const outside=result.outsideComponents;
    set({...pushDocument(state,result.document),
      autoPlacementIssues:[],placementGesture:null,wireHandleDragging:false,
      activeWireId:null,selectedWireId:null,selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
      selectedWireVertexIndex:null,selectedWholeWire:false,
      assemblyFrameRevision:state.assemblyFrameRevision+1,
      selectedHole:null,hoveredHole:null,tool:'select',
      notice:'Board changed.'+
        (removed?` ${removed} invalid wire${removed===1?'':'s'} removed.`:'')+
        (outside?` ${outside} component${outside===1?' remains':'s remain'} outside the new board.`:''),
    });
    return true;
  },
  addBoard:(definition)=>{
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return;}
    if(assemblyBoards(state.document).length>=32){
      set({notice:'A circuit supports a maximum of 32 boards.'});
      return;
    }
    const next=createAdditionalBoard(state.document,definition);
    const boardInstances=[...assemblyBoards(state.document),next];
    set({...pushDocument(state,{...state.document,boardInstances}),
      selectedBoardId:next.id,boardSelectionActive:true,pendingEdgeJoin:null,selectedComponentId:null,
      selectedComponentIds:[],
      selectedWireId:null,selectedHole:null,placementGesture:null,tool:'select',
      assemblyFrameRevision:state.assemblyFrameRevision+1,notice:null});
  },
  setBoardType:(id,definition)=>{
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return false;}
    const current=assemblyBoards(state.document);
    const target=current.find(item=>item.id===id);
    if(!target)return false;
    if(target.joinedTo||current.some(item=>item.joinedTo?.boardId===id)){
      set({notice:'Separate joined boards before changing their type.'});
      return false;
    }
    if(id===PRIMARY_BOARD_ID||id===current[0].id)return state.changeBoard(definition);
    const result=replaceBoardDefinition(state.document,id,definition);
    if(!result)return false;
    const removed=result.removedWires;
    const outside=result.outsideComponents;
    set({...pushDocument(state,result.document),
      assemblyFrameRevision:state.assemblyFrameRevision+1,
      pendingEdgeJoin:null,placementGesture:null,
      activeWireId:null,wireHandleDragging:false,
      selectedWireId:null,selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
      selectedWireVertexIndex:null,selectedWholeWire:false,
      notice:'Board changed.'+
        (removed?` ${removed} invalid wire${removed===1?'':'s'} removed.`:'')+
        (outside?` ${outside} component${outside===1?' remains':'s remain'} outside the new board.`:''),
    });
    return true;
  },
  rotateBoard:(id)=>{
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return false;}
    const items=assemblyBoards(state.document);
    const target=items.find(item=>item.id===id);
    if(!target)return false;
    // Placed components and soldered wires must not be transformed independently.
    if((state.document.placements??[]).some(p=>(p.boardId??items[0].id)===id)||
      target.joinedTo||items.some(item=>item.joinedTo?.boardId===id))return false;
    const updated=reflowFloatingBoards(items.map(item=>item.id===id?{...item,
      rotationQuarterTurns:((item.rotationQuarterTurns+1)%4) as 0|1|2|3}:item));
    if(!preservesWiredBoards(state.document,updated))return false;
    set({...pushDocument(state,{...state.document,boardInstances:updated}),
      assemblyFrameRevision:state.assemblyFrameRevision+1,pendingEdgeJoin:null});
    return true;
  },
  removeBoard:(id)=>{
    const state=get();
    if(state.editSession&&state.editSession.kind!=='board-join'){
      set({notice:'Accept or discard the active edit before deleting a board.'});
      return false;
    }
    const boards=assemblyBoards(state.document);
    const target=boards.find(board=>board.id===id);
    if(!target)return false;
    if(id===boards[0].id){
      set({notice:'The primary board cannot be deleted.'});
      return false;
    }
    if(target.joinedTo||boards.some(board=>board.joinedTo?.boardId===id)){
      set({notice:'Separate joined boards before deleting this board.'});
      return false;
    }
    if((state.document.placements??[]).some(p=>
      (p.boardId??boards[0].id)===id)||
      Object.values(state.document.componentBoardAssignments??{}).includes(id)){
      set({notice:'Move or unplace components assigned to this board first.'});
      return false;
    }
    if(state.document.wires.some(wire=>wire.start.boardId===id||
      (wire.end.kind==='connected'&&wire.end.anchor.boardId===id))){
      set({notice:'Disconnect wires from this board before deleting it.'});
      return false;
    }
    const remaining=reflowFloatingBoards(boards.filter(board=>board.id!==id));
    if(!preservesWiredBoards(state.document,remaining)){
      set({notice:'Deleting this board would displace connected wiring.'});
      return false;
    }
    set({...pushDocument(state,{...state.document,boardInstances:remaining}),
      selectedBoardId:remaining[0].id,
      boardSelectionActive:state.editSession?.kind==='board-join',
      pendingEdgeJoin:null,notice:null});
    return true;
  },
  clickBoardEdge:(id,edge)=>{
    const state=get();
    if(state.editSession && state.editSession.kind!=='board-join'){
      set({notice:'Accept or discard the active mode before joining boards.'});return;
    }
    if(!state.pendingEdgeJoin){
      set({pendingEdgeJoin:{boardId:id,edge},selectedBoardId:id,
        editSession:state.editSession??newEditSession(state,'board-join'),
        boardSelectionActive:true});
      return;
    }
    const first=state.pendingEdgeJoin;
    if(first.boardId===id){
      set({pendingEdgeJoin:null,notice:'A board cannot join to itself.'});
      return;
    }
    const boards=assemblyBoards(state.document);
    // The original board is the stable origin for legacy wire and component
    // coordinates. Never move it merely because its edge was clicked second.
    const primary=boards[0].id;
    const updated=id===primary
      ? alignJoinedBoard(boards,id,edge,first.boardId,first.edge)
      : alignJoinedBoard(boards,first.boardId,first.edge,id,edge);
    if(!updated){
      set({pendingEdgeJoin:null,notice:'Cannot join these edges: board overlap, an existing join, or unsupported alignment.'});
      return;
    }
    const layout=reflowFloatingBoards(updated);
    if(!preservesWiredBoards(state.document,layout)){
      set({pendingEdgeJoin:null,
        notice:'Cannot join boards while soldered wiring would need to move.'});
      return;
    }
    set({...pushDocument(state,{...state.document,boardInstances:layout}),
      selectedBoardId:id,pendingEdgeJoin:null,
      assemblyFrameRevision:state.assemblyFrameRevision+1,notice:null});
  },
  detachBoard:(targetId)=>{
    const state=get();
    if(state.editSession&&state.editSession.kind!=='board-join'){
      set({notice:'Accept or discard the active mode before separating boards.'});return;
    }
    const boards=assemblyBoards(state.document);
    const attached=boards.find(board=>board.id===targetId);
    if(!attached?.joinedTo)return;
    const updated=reflowFloatingBoards(boards.map(board=>
      board.id===targetId?{...board,joinedTo:undefined}:board));
    if(!preservesWiredBoards(state.document,updated)){
      set({pendingEdgeJoin:null,
        notice:'Cannot separate boards while soldered wiring would need to move.'});
      return;
    }
    const active=state.editSession??newEditSession(state,'board-join');
    set({...pushDocument({...state,editSession:active},{...state.document,
      boardInstances:updated}),
      pendingEdgeJoin:null,selectedBoardId:targetId,
      assemblyFrameRevision:state.assemblyFrameRevision+1,
      boardSelectionActive:true,notice:null});
  },
  cancelBoardJoin:()=>set({pendingEdgeJoin:null}),
  setNotice: (notice) => set({ notice }),
  setShortcutOpen: (shortcutOpen) => set({
    shortcutOpen,...(shortcutOpen?{}:{hoveredWireInsertion:null}),
  }),
  startWire: (hole, shareHole=false) => {
    if(get().wireDeleteMode)return;
    if(get().wireBridgeMode){
      set(state=>{
        const to=anchorForHole(state.document,hole);
        if(!to)return {notice:'Select a drilled pad for solder bridging.'};
        const from=state.bridgeFirst;
        if(!from)return {bridgeFirst:to,notice:'Select an adjacent cardinal pad.'};
        const adjacent=from.boardId===to.boardId&&from.face===to.face&&
          Math.abs(from.hole.column-to.hole.column)+
          Math.abs(from.hole.row-to.hole.row)===1;
        if(!adjacent)return {bridgeFirst:to,
          notice:'Only N/E/S/W adjacent pads may be solder-bridged.'};
        const start=anchorPoint(state.document,from);
        const end=anchorPoint(state.document,to);
        if(!start||!end)return {notice:'The pad is not on a valid board.'};
        const bridge:PhysicalWire={
          id:crypto.randomUUID(),diameterMm:DEFAULT_WIRE_DIAMETER,
          start:from,end:{kind:'connected',anchor:to},
          points:[start,end],solderBridgeStart:from,construction:'bareWire',
        };
        const obstacles=componentObstacles(state.document);
        if(validateWireProposal(state.document,bridge,state.document.wires,obstacles).length)
          return {bridgeFirst:to,notice:'This bridge would violate physical clearance or pad capacity.'};
        const updated={...state.document,wires:[...state.document.wires,bridge]};
        if(analyzeElectrical(updated).faults.some(f=>f.code==='short'))
          return {bridgeFirst:to,notice:'This bridge would short two different nets.'};
        return {...pushDocument(state,updated),bridgeFirst:to,
          selectedWireId:bridge.id,notice:null};
      });
      return;
    }
    if(get().wireStripMode){get().selectHole(hole);return;}
    if(get().wireCutMode){get().selectHole(hole);return;}
    if(get().activeWireId){
      get().connectActiveWire(hole);
      return;
    }
    if(get().tool==='wire'&&!shareHole){
      const face=hole.side??'top';
      const occupied=get().document.wires.some(w=>
        (w.start.boardId===(hole.boardId??PRIMARY_BOARD_ID)&&w.start.face===face&&
          w.start.hole.column===hole.column&&w.start.hole.row===hole.row)||
        (w.end.kind==='connected'&&w.end.anchor.face===face&&
          w.end.anchor.boardId===(hole.boardId??PRIMARY_BOARD_ID)&&
          w.end.anchor.hole.column===hole.column&&
          w.end.anchor.hole.row===hole.row));
      if(occupied){get().requestWireAtHole(hole);return;}
    }
    set((state) => {
    const decision=editorDecision(state,'select-hole');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (state.tool !== 'wire') {
      return {...selectTarget({kind:'hole',hole}),
        activeWireId:null, tool:state.tool==='move'?'select':state.tool };
    }
    // Only one conductor may be actively extruded. A second board click must
    // never silently abandon the current route or create a new wire.
    if (state.activeWireId) return {};
    const boards=assemblyBoards(state.document);
    const owner=boards.find(item=>item.id===(hole.boardId??boards[0].id));
    if(!owner||!boardHasHole(owner.definition,hole.column,hole.row))
      return {notice:'The selected hole is not on an available board.'};
    const anchor=anchorForHole(state.document,hole);
    if(!anchor)return {notice:'Invalid starting hole.'};
    const origin=anchorPoint(state.document,anchor);
    if(!origin)return {notice:'Starting board missing.'};
    const outward=anchor.face==='bottom'?-1:1;
    // Four distinct cardinal approaches per face share one electrical node.
    const occupied=state.document.wires.filter(other=>{
      const site=(siteAnchor:{boardId:string;face:'top'|'bottom';
        hole:{column:number;row:number}})=>
        siteAnchor.boardId===anchor.boardId&&siteAnchor.face===anchor.face&&
        siteAnchor.hole.column===anchor.hole.column&&
        siteAnchor.hole.row===anchor.hole.row;
      return site(other.start)||
        (other.end.kind==='connected'&&site(other.end.anchor));
    });
    if(occupied.length>=4)return {notice:'This hole already has four wires on this face.'};
    if(occupied.some(w=>w.end.kind==='open'))return {notice:'Finish the existing open wire first.'};
    const leadLength=DEFAULT_WIRE_DIAMETER*1.9;
    const wire:WirePath={
      id:crypto.randomUUID(),diameterMm:DEFAULT_WIRE_DIAMETER,
      points:[origin,[origin[0],origin[1]+outward*leadLength,origin[2]]],
      start:anchor,end:{kind:'open'},
    };
    return {
      ...pushDocument(state, {
        ...state.document, wires: [...state.document.wires, wire],
      }),
      activeWireId: wire.id,
      selectedWireId: wire.id,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      // A freshly created conductor is already in extrusion mode; don't
      // require another click on its endpoint to restore the default gizmo.
      selectedWireVertexIndices:[wire.points.length-1],
      selectedWireVertexIndex:wire.points.length-1,
      selectedWholeWire:false,
      selectedHole: null,
      pendingDisconnectHole:null,
      notice: null,
    };
    });
  },
  requestWireAtHole:(hole)=>{
    const state=get();
    const matches=state.document.wires.filter(wire=>{
      const site=(anchor:{boardId:string;face:'top'|'bottom';
        hole:{column:number;row:number}})=>
        anchor.boardId===(hole.boardId??PRIMARY_BOARD_ID)&&
        anchor.face===(hole.side??'top')&&
        anchor.hole.column===hole.column&&anchor.hole.row===hole.row;
      return site(wire.start)||
        (wire.end.kind==='connected'&&site(wire.end.anchor));
    });
    if(matches.length){
      // Disconnection applies only to a completed conductor. An open wire
      // already has a usable tip and must not be disconnected from its sole anchor.
      if(matches.some(w=>w.end.kind==='connected')){
        set({pendingDisconnectHole:hole,activeWireId:null,selectedHole:hole,notice:null});
      }else set({pendingDisconnectHole:null,selectedHole:hole,
        notice:'An unfinished wire already occupies this hole. Select its open tip to continue.'});
      return;
    }
    set({pendingDisconnectHole:null});
    get().startWire(hole);
  },
  disconnectWireAtHole:(id)=>{
    const state=get(),hole=state.pendingDisconnectHole;
    const wire=state.document.wires.find(w=>w.id===id);
    if(!hole||!wire||wire.end.kind!=='connected'||
      state.tool!=='wire'||state.editSession?.kind!=='wire')return false;
    const board=hole.boardId??PRIMARY_BOARD_ID;
    const inHole=(anchor:{boardId:string;face:'top'|'bottom';
      hole:{column:number;row:number}})=>
      anchor.boardId===board&&anchor.face===(hole.side??'top')&&
      anchor.hole.column===hole.column&&anchor.hole.row===hole.row;
    const byEnd=wire.end.kind==='connected'&&inHole(wire.end.anchor);
    const byStart=inHole(wire.start);
    if(!byStart&&!byEnd)return false;
    // Remove the soldered terminal lead up to its previous bend. Merely
    // flipping the endpoint flag leaves a misleading descent into the pad.
    const trimTerminal=(points:Vec3[]):Vec3[]=>{
      if(points.length<3)return points;
      const end=points.at(-1)!,previous=points.at(-2)!;
      const vertical=Math.hypot(end[0]-previous[0],end[2]-previous[2])<.04;
      return vertical?points.slice(0,-1):points;
    };
    const changed:WirePath=byEnd
      ?{...wire,points:trimTerminal(wire.points),end:{kind:'open'}}
      :wire.end.kind==='connected'
        ?{...wire,start:wire.end.anchor,end:{kind:'open'},
          points:trimTerminal([...wire.points].reverse())}:wire;
    const without=state.document.wires.map(w=>w.id===id?changed:w);
    const joints=(state.document.junctions??[]).filter(j=>
      !(j.kind==='solderedHole'&&j.wireIds.includes(id)&&
        j.boardId===board&&j.hole.column===hole.column&&
        j.hole.row===hole.row));
    set({...pushDocument(state,{...state.document,wires:without,junctions:joints}),
      activeWireId:id,selectedWireId:id,
      selectedWireVertexIndices:[changed.points.length-1],
      selectedWireVertexIndex:changed.points.length-1,
      selectedWireSegmentIndices:[],selectedWireSegmentIndex:null,
      selectedWholeWire:false,pendingDisconnectHole:null,selectedHole:null,
      notice:null});
    return true;
  },
  /** One validated destination resolution, shared by top and underside
   * clicked-hole completion. No inferred KiCad net is persisted here. */
  connectActiveWire:(hole)=>{
    const state=get();
    if(state.tool!=='wire'||!state.activeWireId||state.wireHandleDragging)return false;
    const wire=state.document.wires.find(w=>w.id===state.activeWireId);
    const anchor=anchorForHole(state.document,hole);
    if(!wire||!anchor||wire.end.kind!=='open')return false;
    const last=wire.points.at(-1)!,before=wire.points.at(-2)!;
    const heading=Math.abs(last[2]-before[2])>Math.abs(last[0]-before[0])
      ?'z' as const:'x' as const;
    const others=state.document.wires.filter(w=>w.id!==wire.id);
    const proposal=connectToHole(state.document,wire,anchor,others,heading,
      componentObstacles(state.document));
    if(!proposal.route){
      set({notice:proposal.reason??'No clear route to the destination.'});return false;
    }
    if(validatePhysicalProposal(state.document,proposal.route,others,
      componentObstacles(state.document))||
      !validJunctionsAfterEdit(state.document,proposal.route)){
      set({notice:'Destination cannot be connected physically.'});return false;
    }
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?proposal.route!:w)}),
      activeWireId:null,selectedWireId:wire.id,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
      selectedWireVertexIndex:null,selectedWholeWire:false,
      notice:null});
    return true;
  },
  joinOpenWireEnds:(firstId,secondId)=>{
    const state=get();
    if(state.tool!=='wire'||state.editSession?.kind!=='wire'||
      state.wireHandleDragging||firstId===secondId||
      state.activeWireId!==firstId)return false;
    const first=state.document.wires.find(w=>w.id===firstId);
    const second=state.document.wires.find(w=>w.id===secondId);
    if(!first||!second||first.end.kind!=='open'||second.end.kind!=='open'){
      set({notice:'Select an open endpoint of a second wire to join.'});return false;
    }
    const others=state.document.wires.filter(w=>
      w.id!==firstId&&w.id!==secondId);
    const merged=joinOpenWireEnds(state.document,first,second,others,
      componentObstacles(state.document));
    if(!merged.route||validatePhysicalProposal(state.document,merged.route,
      others,componentObstacles(state.document))){
      set({notice:merged.reason??'These open wire ends cannot be joined physically.'});
      return false;
    }
    const updated:ProjectDocument={...state.document,wires:[...others,merged.route]};
    const junctions:ElectricalJunction[]=[];
    for(const joint of state.document.junctions??[]){
      if(!joint.wireIds.includes(secondId)){
        junctions.push(joint);continue;
      }
      if(joint.kind==='solderedHole'){
        const mapped:ElectricalJunction={...joint,wireIds:[firstId]};
        if(!validJunction(updated,mapped)){
          set({notice:'Joining would invalidate an existing hole solder connection.'});
          return false;
        }
        junctions.push(mapped);
      }else{
        const wireIds=[...new Set(joint.wireIds.map(id=>
          id===secondId?firstId:id))];
        if(wireIds.length<2)continue;
        const mapped:ElectricalJunction={...joint,wireIds};
        if(!validJunction(updated,mapped)){
          set({notice:'Joining would invalidate an existing wire solder tap.'});
          return false;
        }
        junctions.push(mapped);
      }
    }
    set({...pushDocument(state,{...updated,junctions}),
      activeWireId:null,selectedWireId:firstId,
      selectedWireSegmentIndices:[],selectedWireSegmentIndex:null,
      selectedWireVertexIndices:[],selectedWireVertexIndex:null,
      selectedWholeWire:false,pendingWireVertex:null,
      hoveredWireInsertion:null,notice:null});
    return true;
  },
  /** Reopening a completed end is an explicit topology edit. */
  reopenWireEnd:(id)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===id);
    if(!wire||wire.end.kind==='open'||state.wireHandleDragging||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const reopened=detachConnectedEnd(wire);
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===id?reopened:w)}),
      activeWireId:state.tool==='wire'?id:null,selectedWireId:id,
      selectedWireVertexIndices:[reopened.points.length-1],
      selectedWireVertexIndex:reopened.points.length-1,
      selectedWireSegmentIndices:[],selectedWireSegmentIndex:null,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedWholeWire:false,notice:null});
    return true;
  },
  extendActiveWire:(direction,steps)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.activeWireId);
    if(!wire||wire.end.kind!=='open')return false;
    const others=state.document.wires.filter(w=>w.id!==wire.id);
    const proposal=extrudeWire(state.document,wire,axisFor(direction,headingOf(wire)),
      steps,others,componentObstacles(state.document));
    if(!proposal.wire||!validJunctionsAfterEdit(state.document,proposal.wire))return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?proposal.wire!:w)}),
      activeWireId:proposal.wire.end.kind==='connected'?null:state.activeWireId,
      selectedWireVertexIndices:proposal.wire.end.kind==='open'
        ?[proposal.wire.points.length-1]:[],
      selectedWireVertexIndex:proposal.wire.end.kind==='open'
        ?proposal.wire.points.length-1:null,
      notice:null});
    return true;
  },
  commitWireDrag:(next)=>{
    const state=get(),original=state.document.wires.find(w=>w.id===state.activeWireId);
    if(!original||next.id!==original.id||
      JSON.stringify(next.start)!==JSON.stringify(original.start)||
      next.diameterMm!==original.diameterMm||
      validatePhysicalProposal(state.document,next,
        state.document.wires.filter(w=>w.id!==next.id),
        componentObstacles(state.document))||
      !validJunctionsAfterEdit(state.document,next))return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===next.id?next:w)}),
      activeWireId:next.end.kind==='connected'?null:state.activeWireId,
      selectedWireVertexIndices:next.end.kind==='open'
        ?[next.points.length-1]:[],
      selectedWireVertexIndex:next.end.kind==='open'
        ?next.points.length-1:null,
      notice:null});
    return true;
  },
  commitWireSegmentDrag:(next,movement)=>{
    const state=get(),original=state.document.wires.find(w=>w.id===next.id);
    if(!original||state.editSession?.kind!=='wire'||
      state.selectedWireId!==next.id||state.wireHandleDragging||
      JSON.stringify(original.start)!==JSON.stringify(next.start)||
      JSON.stringify(original.end)!==JSON.stringify(next.end)||
      validatePhysicalProposal(state.document,next,
        state.document.wires.filter(w=>w.id!==next.id),
        componentObstacles(state.document))||
      !validJunctionsAfterEdit(state.document,next))return false;
    const mapped=movement?remapMovedSegmentSelection(
      original,next,movement.indices,movement.delta):state.selectedWireSegmentIndices;
    const vertices=movement?remapMovedVertices(original,next,
      movement.vertices??[],movement.delta):state.selectedWireVertexIndices;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===next.id?next:w)}),
      selectedWireSegmentIndices:state.selectedWholeWire
        ?Array.from({length:next.points.length-1},(_,i)=>i):mapped,
      selectedWireSegmentIndex:state.selectedWholeWire?null:
        mapped.includes(state.selectedWireSegmentIndex??-1)
          ?state.selectedWireSegmentIndex:mapped.find(i=>i>=1)??mapped[0]??null,
      selectedWireVertexIndices:state.selectedWholeWire?[]:vertices,
      selectedWireVertexIndex:vertices.includes(state.selectedWireVertexIndex??-1)
        ?state.selectedWireVertexIndex:vertices[0]??null,
      pendingWireVertex:null,hoveredWireInsertion:null,
      notice:null});
    return true;
  },
  selectWire: (id,segmentIndex,additive=false,whole=false) => set((state) => {
    const decision=editorDecision(state,'select-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    const wire=state.document.wires.find(item=>item.id===id);
    if(!wire)return {};
    if(state.activeWireId&&state.activeWireId!==id){
      return {notice:'Press Space to finish the active wire before selecting another.'};
    }
    const count=wire.points.length-1;
    const valid=segmentIndex===undefined||
      (Number.isInteger(segmentIndex)&&segmentIndex>=0&&segmentIndex<count);
    if(!valid)return {};
    const all=whole||segmentIndex===undefined;
    const fullIndices=Array.from({length:count},(_,i)=>i);
    const previous=state.selectedWireId===id?state.selectedWireSegmentIndices:[];
    const indices=all?fullIndices:additive&&state.selectedWireId===id
      ?(previous.includes(segmentIndex!)
        ?previous.filter(i=>i!==segmentIndex)
        :[...previous,segmentIndex!].sort((a,b)=>a-b))
      :[segmentIndex!];
    const primary=all?null:
      indices.includes(segmentIndex!)?segmentIndex!:indices.at(-1)??null;
    return {
      ...selectTarget({kind:'wire',id}),selectedWireIds:[id],pendingMoveTarget:false,
      tool:state.tool==='move'?'select':state.tool,
      activeWireId:state.activeWireId===id?id:null,
      selectedWireSegmentIndex:primary,
      selectedWireSegmentIndices:indices,
      pendingWireVertex:null,
      selectedWireVertexIndices:additive&&state.selectedWireId===id
        ?state.selectedWireVertexIndices:[],
      selectedWireVertexIndex:additive&&state.selectedWireId===id
        ?state.selectedWireVertexIndex:null,
      selectedWholeWire:all,pendingDisconnectHole:null,
      notice:null,
    };
  }),
  selectWireVertex:(id,vertexIndex,additive=false)=>set(state=>{
    const decision=editorDecision(state,'select-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    const wire=state.document.wires.find(item=>item.id===id);
    if(!wire||!Number.isInteger(vertexIndex)||vertexIndex<0||
      vertexIndex>=wire.points.length)return {};
    if(isRedundantWireVertex(wire,vertexIndex))return {};
    if(state.activeWireId&&state.activeWireId!==id)
      return {notice:'Finish the active wire before selecting another.'};
    const isOpenEnd=vertexIndex===wire.points.length-1&&wire.end.kind==='open';
    const previous=state.selectedWireId===id?state.selectedWireVertexIndices:[];
    const vertices=additive&&state.selectedWireId===id?
      previous.includes(vertexIndex)
        ?previous.filter(i=>i!==vertexIndex)
        :[...previous,vertexIndex].sort((a,b)=>a-b)
      :[vertexIndex];
    return {
      ...selectTarget({kind:'wire',id}),
      selectedWireVertexIndices:vertices,
      selectedWireVertexIndex:vertices.includes(vertexIndex)
        ?vertexIndex:vertices.at(-1)??null,
      selectedWireSegmentIndices:additive&&state.selectedWireId===id
        ?state.selectedWireSegmentIndices:[],
      selectedWireSegmentIndex:additive&&state.selectedWireId===id
        ?state.selectedWireSegmentIndex:null,
      selectedWholeWire:false,
      pendingWireVertex:null,
      pendingDisconnectHole:state.editSession?.kind==='wire'&&
        (vertexIndex===0 || (vertexIndex===wire.points.length-1&&
          wire.end.kind==='connected'))
        ?(()=>{
          const anchor=vertexIndex===0?wire.start:
            wire.end.kind==='connected'?wire.end.anchor:null;
          return anchor?{...anchor.hole,boardId:anchor.boardId,side:anchor.face}:null;
        })():null,
      activeWireId:isOpenEnd&&!additive?id:null,
      notice:null,
    };
  }),
  setHoveredWireInsertion:(wireId,segmentIndex,hit)=>{
    const state=get();
    if(state.shortcutOpen)return;
    if(state.tool!=='wire'||!state.wireVertexMode||
      state.wireCutMode||state.wireHandleDragging||
      !wireId||segmentIndex===undefined||!hit){
      if(state.hoveredWireInsertion)set({hoveredWireInsertion:null});
      return;
    }
    const wire=state.document.wires.find(w=>w.id===wireId);
    const point=wire?snappedWireVertex(state.document,wire,segmentIndex,hit):null;
    const prev=state.hoveredWireInsertion;
    if(prev?.wireId===wireId&&prev.segmentIndex===segmentIndex&&
      ((!prev.point&&!point)||(prev.point&&point&&Math.hypot(
        prev.point[0]-point[0],prev.point[1]-point[1],
        prev.point[2]-point[2])<.10)))return;
    set({hoveredWireInsertion:{wireId,segmentIndex,point}});
  },
  canStageHoveredWireVertex:()=>{
    const state=get(),hover=state.hoveredWireInsertion;
    if(state.tool!=='wire'||state.editSession?.kind!=='wire'||
      !state.wireVertexMode||state.wireCutMode||
      state.wireHandleDragging||!hover?.point||
      (state.activeWireId&&state.activeWireId!==hover.wireId))return false;
    const wire=state.document.wires.find(w=>w.id===hover.wireId);
    return Boolean(wire&&previewInsertedVertex(wire,hover.segmentIndex,hover.point));
  },
  stageHoveredWireVertex:()=>{
    const state=get(),hover=state.hoveredWireInsertion;
    if(!hover?.point||!state.canStageHoveredWireVertex())return false;
    const wire=state.document.wires.find(w=>w.id===hover.wireId);
    if(!wire)return false;
    const inserted=previewInsertedVertex(wire,hover.segmentIndex,hover.point);
    if(!inserted||validatePhysicalProposal(state.document,inserted,
      state.document.wires.filter(w=>w.id!==wire.id),
      componentObstacles(state.document)))return false;
    // A collinear vertex is now real editable document geometry. It survives
    // deselection and is only merged when the Wire edit is accepted.
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?inserted:w)}),
      ...selectTarget({kind:'wire',id:wire.id}),
      // Insertion is non-modal: the new cube is visible but deliberately
      // *not* selected, and no movement gizmo appears until it is clicked.
      activeWireId:null,selectedWireVertexIndices:[],
      selectedWireVertexIndex:null,selectedWireSegmentIndex:null,
      selectedWireSegmentIndices:[],selectedWholeWire:false,
      pendingWireVertex:null,
      hoveredWireInsertion:null,shortcutOpen:false,notice:null});
    return true;
  },
  editWireSegment:(direction,steps)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||(i===null&&!state.selectedWholeWire)||state.wireHandleDragging||
      !Number.isInteger(steps)||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const board=assemblyBoards(state.document).find(b=>b.id===wire.start.boardId)!;
    const pitch=direction==='y'?wire.diameterMm+.12:board.definition.pitchMm;
    const delta:Vec3=direction==='x'?[steps*pitch,0,0]:
      direction==='y'?[0,steps*pitch,0]:[0,0,steps*pitch];
    const others=state.document.wires.filter(w=>w.id!==wire.id);
    const group=state.selectedWholeWire
      ?Array.from({length:Math.max(0,wire.points.length-
          (wire.end.kind==='open'?2:3))},(_,j)=>j+1)
      :state.selectedWireSegmentIndices;
    const changed=group.length>1
      ?displaceSegmentGroup(wire,group,delta,others)
      :group.length===1?displaceSegment(wire,group[0],delta,others):null;
    if(!changed||validatePhysicalProposal(state.document,changed,others,
      componentObstacles(state.document))||
      !validJunctionsAfterEdit(state.document,changed))return false;
    const mapped=remapMovedSegmentSelection(wire,changed,group,delta);
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),
      selectedWireSegmentIndices:state.selectedWholeWire
        ?Array.from({length:changed.points.length-1},(_,j)=>j):mapped,
      selectedWireSegmentIndex:state.selectedWholeWire?null:mapped[0]??null,
      notice:null});
    return true;
  },
  insertSelectedWireBend:()=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||i===null||state.wireHandleDragging)return false;
    const changed=insertBend(state.document,wire,i,state.document.wires.filter(w=>w.id!==wire.id));
    if(!changed)return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),notice:null});
    return true;
  },
  removeSelectedWireBend:()=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||i===null||state.wireHandleDragging)return false;
    const changed=removeBend(state.document,wire,i,state.document.wires.filter(w=>w.id!==wire.id));
    if(!changed)return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),
      selectedWireSegmentIndex:Math.min(i,changed.points.length-2),notice:null});
    return true;
  },
  addWireTap:(firstId,secondId,pointMm)=>{
    const state=get();
    if(state.wireHandleDragging||(state.editSession&&state.editSession.kind!=='wire'))return false;
    const joint=addSolderJunction(state.document,firstId,secondId,
      [pointMm[0],pointMm[1],pointMm[2]]);
    if(!joint||(state.document.junctions??[]).some(j=>
      j.kind==='solderedTap'&&j.wireIds.includes(firstId)&&
      j.wireIds.includes(secondId)&&
      Math.hypot(j.pointMm[0]-pointMm[0],j.pointMm[1]-pointMm[1],
        j.pointMm[2]-pointMm[2])<0.1))return false;
    set({...pushDocument(state,{...state.document,
      junctions:[...(state.document.junctions??[]),joint]}),notice:null});
    return true;
  },
  addWireHoleTap:(wireId,boardId,hole)=>{
    const state=get();
    if(state.wireHandleDragging||(state.editSession&&state.editSession.kind!=='wire'))return false;
    const joint={
      id:crypto.randomUUID(),kind:'solderedHole' as const,
      wireIds:[wireId] as [string],boardId,hole:{column:hole.column,row:hole.row},
    };
    if(!validJunction(state.document,joint))return false;
    if((state.document.junctions??[]).some(j=>j.kind==='solderedHole'&&
      j.wireIds[0]===wireId&&j.boardId===boardId&&
      j.hole.column===hole.column&&j.hole.row===hole.row))return false;
    set({...pushDocument(state,{...state.document,
      junctions:[...(state.document.junctions??[]),joint]}),notice:null});
    return true;
  },
  removeJunction:(id)=>set(state=>{
    if(state.wireHandleDragging||(state.editSession&&state.editSession.kind!=='wire'))
      return {notice:'Finish the current edit before removing solder.'};
    if(!(state.document.junctions??[]).some(j=>j.id===id))return {};
    return {...pushDocument(state,{...state.document,
      junctions:(state.document.junctions??[]).filter(j=>j.id!==id)}),notice:null};
  }),
  deselectBoard:()=>set(state=>{
    const decision=editorDecision(state,'select-board');
    if(decision.kind==='reject')return {notice:decision.reason};
    return {boardSelectionActive:false,pendingEdgeJoin:null};
  }),
  selectBoard:(id=PRIMARY_BOARD_ID)=>set(state=>{
    const decision=editorDecision(state,'select-board');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.activeWireId)return {notice:'Finish the current wire before selecting a board.'};
    if(!assemblyBoards(state.document).some(board=>board.id===id))
      return {notice:'The selected board no longer exists.'};
    return {...selectTarget({kind:'board'}),selectedBoardId:id,
      editSession:state.editSession??newEditSession(state,'board-join'),
      pendingEdgeJoin:state.pendingEdgeJoin,activeWireId:null,
      tool:'select' as const,pendingMoveTarget:false,notice:null};
  }),
  deleteWire: (id) => set((state) => {
    const decision=editorDecision(state,'delete-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (!state.document.wires.some((wire) => wire.id === id)) return {};
    return {
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.filter((wire) => wire.id !== id),
        junctions:(state.document.junctions??[]).filter(j=>!j.wireIds.includes(id)),
      }),
      selectedWireId: state.selectedWireId === id ? null : state.selectedWireId,
      selectedWireIds:state.selectedWireIds.filter(item=>item!==id),
      selectedWireSegmentIndex:state.selectedWireId===id?null:state.selectedWireSegmentIndex,
      selectedWireSegmentIndices:state.selectedWireId===id?[]:state.selectedWireSegmentIndices,
      selectedWireVertexIndices:state.selectedWireId===id?[]:state.selectedWireVertexIndices,
      selectedWireVertexIndex:state.selectedWireId===id?null:state.selectedWireVertexIndex,
      selectedWholeWire:state.selectedWireId===id?false:state.selectedWholeWire,
      activeWireId: state.activeWireId === id ? null : state.activeWireId,
      notice: 'Wire deleted. Undo with Ctrl+Z.',
    };
  }),
  applyRoutingCandidate:(candidate,replaceWireIds=[])=>{
    const state=get();
    if(state.editSession||state.placementGesture||state.wireHandleDragging){
      set({notice:'Accept or discard the active editing mode before applying autorouting.'});
      return false;
    }
    if(!candidate.wires.length){
      set({notice:'This solution contains no new wires.'});return false;
    }
    // Remove only the wires belonging to the previously applied automatic
    // solution. Independently placed or edited manual wires are retained.
    const replaced=new Set(replaceWireIds);
    const baseline={...state.document,
      wires:state.document.wires.filter(w=>!replaced.has(w.id)),
      junctions:state.document.junctions?.filter(j=>
        j.wireIds.every(id=>!replaced.has(id)))};
    if(!candidateValid(baseline,candidate,componentObstacles(baseline))){
      set({notice:'This routing alternative conflicts with the current circuit. Generate new solutions.'});
      return false;
    }
    const wires=candidate.wires.map(w=>({...w,id:crypto.randomUUID()}));
    set({...pushDocument(state,{...baseline,
      wires:[...baseline.wires,...wires],
    }),tool:'select',activeWireId:null,selectedWireId:null,
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWireVertexIndices:[],selectedWireVertexIndex:null,
      selectedWholeWire:false,pendingMoveTarget:false,
      notice:replaced.size?'Routing solution replaced. Undo restores the previous route.':
        'Routing applied. Undo restores the previous circuit.'});
    return true;
  },
  renameProject: (name) => set((state) => {
    const decision=editorDecision(state,'rename');
    if(decision.kind==='reject')return {notice:decision.reason};
    const trimmed=name.trim();
    if(!trimmed||trimmed.length>96||trimmed===state.document.name)return {};
    return pushDocument(state,{...state.document,name:trimmed});
  }),
  renameBoard:(id,name)=>set(state=>{
    const decision=editorDecision(state,'rename-board');
    if(decision.kind==='reject')return {notice:decision.reason};
    const trimmed=name.trim();
    if(!trimmed||trimmed.length>96)return {};
    const boards=assemblyBoards(state.document);
    if(!boards.some(b=>b.id===id)||boards.find(b=>b.id===id)?.name===trimmed)return {};
    return pushDocument(state,{...state.document,boardInstances:boards.map(b=>
      b.id===id?{...b,name:trimmed}:b)});
  }),
  finishCurrentMove:()=>{
    const state=get();
    if(state.tool!=='move')return;
    if(state.placementGesture){
      set({notice:'Release the active component drag before finishing Move with Space.'});
      return;
    }
    if(state.editSession?.kind==='move')get().acceptEditSession();
    else set(exitEditMode());
  },
  finishCurrentWire: () => set((state) => {
    if(state.tool!=='wire')return {};
    const decision=editorDecision(state,'finish-current-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    return {activeWireId:null,selectedWireId:null,selectedWireIds:[],
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWireVertexIndices:[],selectedWireVertexIndex:null,
      selectedWholeWire:false,shortcutOpen:false,notice:null};
  }),
  finishWire: () => {
    const state=get();
    if(state.editSession?.kind==='wire'){
      get().acceptEditSession();
      return;
    }
    if(state.editSession){
      set({notice:'Accept or discard the active editing mode first.'});
      return;
    }
    set(exitEditMode());
  },
  markSaved: (savedDocument, path) => set((state) =>
    state.document.id !== savedDocument.id ? {} : {
      savedSnapshot: JSON.stringify(savedDocument),
      projectPath: path,
    }),
  setDocument: (document, path = null) => {
    const normalized=normalizeBoardOwnership(document);
    rawSet({
    buildGuideMode:false,buildEditWarning:false,pendingBuildEdit:null,
    document:normalized, savedSnapshot: JSON.stringify(normalized), projectPath: path,
    saveMergeReview:null,
    assemblySelected:false,history: [], future: [], selectedComponentId: null, selectedComponentIds:[], selectedComponentOrigin:null, selectedWireId: null, selectedWireIds:[], selectedWireSegmentIndex:null,
    selectedWireSegmentIndices:[],selectedWholeWire:false,placementGesture: null,
    selectedWireVertexIndices:[],selectedWireVertexIndex:null,
    pendingWireVertex:null,hoveredWireInsertion:null,
    autoPlacementIssues:[],
    activeWireId: null, wireHandleDragging:false, selectedNetId:null, pinLocator:null, selectedHole: null, hoveredHole: null,
    selectedBoardId:assemblyBoards(normalized)[0].id,
    boardSelectionActive:false,pendingEdgeJoin:null,
    editSession:null,shortcutOpen:false,tool:'select',pendingMoveTarget:false,
    wireCutMode:false,wireVertexMode:false,wireCutFirst:null,
    wireDeleteMode:false,wireStripMode:false,wireBridgeMode:false,stripFirst:null,bridgeFirst:null,
    notice:null,
    });
  },
  restoreRecoveryDocument:(document)=>{
    // An interrupted session has no trusted manual save path. Force Save As
    // and a dirty-state close prompt, without overwriting any saved project.
    get().setDocument(document,null);
    set({savedSnapshot:'',notice:'Recovery restored. Save the circuit to choose its file location.'});
  },
  undo: () => set((state) => {
    const decision=editorDecision(state,'undo');
    if(decision.kind==='reject')return {notice:decision.reason};
    const session=state.editSession;
    const entries=session?session.undoHistory:state.history;
    if(!entries.length)return {};
    const previous=entries[entries.length-1];
    const nextSession=session?{...session,
      undoHistory:session.undoHistory.slice(0,-1),
      redoHistory:[state.document,...session.redoHistory]}:null;
    const hasWire=(id:string|null)=>previous.wires.some(w=>w.id===id);
    const activeWireId=hasWire(state.activeWireId)?state.activeWireId:null;
    const selectedWireId=hasWire(state.selectedWireId)?state.selectedWireId:null;
    return {
      document:previous,selectedBoardId:retainedBoardId(previous,state.selectedBoardId),
      pendingEdgeJoin:state.editSession?.kind==='board-join'?state.pendingEdgeJoin:null,
      autoPlacementIssues:[],notice:null,placementGesture:null,wireHandleDragging:false,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedComponentIds:state.selectedComponentIds.filter(id=>
        previous.kicad?.components.some(c=>c.id===id)),
      selectedComponentId:previous.kicad?.components.some(c=>
        c.id===state.selectedComponentId)?state.selectedComponentId:null,
      ...(session?{editSession:nextSession}:{
        history:state.history.slice(0,-1),future:[state.document,...state.future]}),
      activeWireId,selectedWireId,
      selectedWireVertexIndex:activeWireId
        ?previous.wires.find(w=>w.id===activeWireId)!.points.length-1:null,
      selectedWireVertexIndices:activeWireId
        ?[previous.wires.find(w=>w.id===activeWireId)!.points.length-1]:[],
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],selectedWholeWire:false,
    };
  }),
  redo: () => set((state) => {
    const decision=editorDecision(state,'redo');
    if(decision.kind==='reject')return {notice:decision.reason};
    const session=state.editSession;
    const entries=session?session.redoHistory:state.future;
    if(!entries.length)return {};
    const next=entries[0];
    const nextSession=session?{...session,
      undoHistory:[...session.undoHistory,state.document].slice(-100),
      redoHistory:session.redoHistory.slice(1)}:null;
    const hasWire=(id:string|null)=>next.wires.some(w=>w.id===id);
    const activeWireId=hasWire(state.activeWireId)?state.activeWireId:null;
    const selectedWireId=hasWire(state.selectedWireId)?state.selectedWireId:null;
    return {
      document:next,selectedBoardId:retainedBoardId(next,state.selectedBoardId),
      pendingEdgeJoin:state.editSession?.kind==='board-join'?state.pendingEdgeJoin:null,
      autoPlacementIssues:[],notice:null,placementGesture:null,wireHandleDragging:false,
      pendingWireVertex:null,hoveredWireInsertion:null,
      selectedComponentIds:state.selectedComponentIds.filter(id=>
        next.kicad?.components.some(c=>c.id===id)),
      selectedComponentId:next.kicad?.components.some(c=>
        c.id===state.selectedComponentId)?state.selectedComponentId:null,
      ...(session?{editSession:nextSession}:{
        history:[...state.history,state.document].slice(-100),future:state.future.slice(1)}),
      activeWireId,selectedWireId,
      selectedWireVertexIndex:activeWireId
        ?next.wires.find(w=>w.id===activeWireId)!.points.length-1:null,
      selectedWireVertexIndices:activeWireId
        ?[next.wires.find(w=>w.id===activeWireId)!.points.length-1]:[],
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],selectedWholeWire:false,
    };
  }),
});
});
