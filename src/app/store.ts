import { create } from 'zustand';
import {
  createDocument, holePosition, DEFAULT_WIRE_DIAMETER,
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
import {electricalForProject} from '../domain/electrical';
import {connectToHole,joinOpenWireEnds,detachConnectedEnd,anchorForHole,anchorPoint} from '../wiring/engine/connections';
import {isRoutableKiCadNet} from '../domain/kicad-nets';
import {componentObstacles} from '../wiring/editor/component-obstacles';
import {extrudeWire,headingOf,validatePhysicalProposal} from '../wiring/engine/routing';
import {displaceSegment,displaceSegmentGroup,insertBend,removeBend,vertexAtSegment,previewInsertedVertex} from '../wiring/engine/segments';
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
  history:ProjectDocument[];future:ProjectDocument[];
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
  document: ProjectDocument;
  /** Last successfully loaded or manually saved version, independent of recovery snapshots. */
  savedSnapshot: string;
  /** User-chosen native file path. Null means Save must open a file picker. */
  projectPath: string | null;
  markSaved: (document: ProjectDocument, path: string) => void;
  history: ProjectDocument[];
  future: ProjectDocument[];
  tool: ActiveTool;
  /** Transient Move command armed without a target. No transaction yet. */
  pendingMoveTarget:boolean;
  editSession:EditSession|null;
  acceptEditSession:()=>void;
  discardEditSession:()=>void;
  /** One command decision path for toolbar, browser dialogs and store actions. */
  prepareEditorCommand:(command:EditorCommand)=>boolean;
  activeWireId: string | null;
  /** Transient wire-handle gesture: the camera cannot orbit during it. */
  wireHandleDragging: boolean;
  setWireHandleDragging: (dragging:boolean) => void;
  selectedWireId: string | null;
  selectedNetId: string | null;
  selectNet: (id:string)=>void;
  setNetColor:(netId:string,color:string|null)=>boolean;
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
  wireCutFirst:SnappedCut|null;
  toggleWireCutMode:()=>void;
  addWireCutAt:(wireId:string,index:number,point:Vec3,x:number,y:number,twoCuts?:boolean)=>void;
  cancelWireCut:()=>void;
  selectedComponentId: string | null;
  selectedComponentIds:string[];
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
  startWire: (hole: BoardHole) => void;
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
  clickBoardEdge:(id:string,edge:BoardEdge)=>void;
  detachBoard:(targetId:string)=>void;
  cancelBoardJoin:()=>void;
  deleteWire: (id: string) => void;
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
  return {kind,document:state.document,history:[...state.history],future:[...state.future]};
}
function pushDocument(state: EditorState, document: ProjectDocument) {
  // Wire mode owns one immutable document checkpoint. All validated
  // intermediate operations update the preview/working document only; Accept
  // records exactly one atomic history entry, Discard restores the checkpoint.
  if(state.editSession?.kind==='wire'&&state.tool==='wire')
    return {document,future:[]};
  return { document, history: [...state.history, state.document].slice(-100), future: [] };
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
    activeWireId:null, selectedWireId:null, selectedNetId:null, pinLocator:null, selectedWireSegmentIndex:null,
    selectedWireSegmentIndices:[],selectedWireVertexIndices:[],
    selectedWireVertexIndex:null,selectedWholeWire:false,
    hoveredWireInsertion:null,pendingWireVertex:null,
    wireCutMode:false,wireCutFirst:null,
    selectedHole:null,pendingDisconnectHole:null,hoveredHole:null,
    shortcutOpen:false, notice:null,
  };
}

export const useEditor = create<EditorState>((set, get) => ({
  document: initialDocument,
  savedSnapshot: JSON.stringify(initialDocument),
  projectPath: null,
  history: [],
  future: [],
  tool: 'select',
  pendingMoveTarget:false,
  editSession:null,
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
    if(decision.kind==='accept-first')get().acceptEditSession();
    return true;
  },
  acceptEditSession:()=>{
    const state=get();
    if(!state.editSession)return;
    const decision=editorDecision(state,'accept');
    if(decision.kind==='reject'){
      set({notice:decision.reason});return;
    }
    if(state.editSession.kind==='wire'&&
      JSON.stringify(state.editSession.document)!==JSON.stringify(state.document)){
      set({...exitEditMode(),
        history:[...state.editSession.history,state.editSession.document].slice(-100),
        future:[]});
    }else set(exitEditMode());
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
      wireCutMode:!ready.wireCutMode,wireCutFirst:null,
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
        // A direct tap between these same two wires becomes redundant when
        // the conductors are actually merged.
        if(wireIds.length<2)continue;
        const mapped:ElectricalJunction={...joint,wireIds};
        if(!validJunction(updated,mapped)){
          set({notice:'Joining would invalidate an existing wire solder tap.'});
          return false;
        }
        junctions.push(mapped);
      }
    }
    const result:ProjectDocument={...updated,junctions};
    set({...pushDocument(state,result),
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
    const pending=state.pendingWireVertex?.wireId===next.id
      ?state.pendingWireVertex:null;
    const before=pending?previewInsertedVertex(original,
      pending.segmentIndex,pending.point)??original:original;
    const mapped=movement?remapMovedSegmentSelection(
      before,next,movement.indices,movement.delta):state.selectedWireSegmentIndices;
    const vertices=movement?remapMovedVertices(before,next,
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
      ...selectTarget({kind:'wire',id}),pendingMoveTarget:false,
      tool:state.tool==='move'?'select':state.tool,
      activeWireId:state.activeWireId===id?id:null,
      selectedWireSegmentIndex:primary,
      selectedWireSegmentIndices:indices,
      pendingWireVertex:null,
      selectedWireVertexIndices:additive&&state.selectedWireId===id
        ?state.selectedWireVertexIndices:[],
      selectedWireVertexIndex:additive&&state.selectedWireId===id
        ?state.selectedWireVertexIndex:null,
      selectedWholeWire:all,
      notice:null,
    };
  }),
  selectWireVertex:(id,vertexIndex,additive=false)=>set(state=>{
    const decision=editorDecision(state,'select-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    const wire=state.document.wires.find(item=>item.id===id);
    if(!wire||!Number.isInteger(vertexIndex)||vertexIndex<0||
      vertexIndex>=wire.points.length)return {};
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
      activeWireId:isOpenEnd&&!additive?id:null,
      notice:null,
    };
  }),
  setHoveredWireInsertion:(wireId,segmentIndex,hit)=>set(state=>{
    if(state.shortcutOpen)return {};
    if(state.tool!=='wire'||state.wireCutMode||state.wireHandleDragging||
      !wireId||segmentIndex===undefined||!hit){
      return state.hoveredWireInsertion?{hoveredWireInsertion:null}:{};
    }
    const wire=state.document.wires.find(w=>w.id===wireId);
    const point=wire?vertexAtSegment(wire,segmentIndex,hit):null;
    const prev=state.hoveredWireInsertion;
    if(prev?.wireId===wireId&&prev.segmentIndex===segmentIndex&&
      ((!prev.point&&!point)||
        (prev.point&&point&&Math.hypot(
          prev.point[0]-point[0],prev.point[1]-point[1],
          prev.point[2]-point[2])<.10)))return {};
    return {hoveredWireInsertion:{wireId,segmentIndex,point}};
  }),
  canStageHoveredWireVertex:()=>{
    const state=get(),hover=state.hoveredWireInsertion;
    if(state.tool!=='wire'||state.editSession?.kind!=='wire'||
      state.wireCutMode||state.wireHandleDragging||!hover?.point||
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
    if(!inserted)return false;
    const vertex=hover.segmentIndex+1;
    set({
      ...selectTarget({kind:'wire',id:wire.id}),
      activeWireId:null,
      selectedWireVertexIndices:[vertex],
      selectedWireVertexIndex:vertex,
      selectedWireSegmentIndex:null,selectedWireSegmentIndices:[],
      selectedWholeWire:false,
      pendingWireVertex:{wireId:wire.id,segmentIndex:hover.segmentIndex,
        point:inserted.points[vertex]},
      hoveredWireInsertion:null,shortcutOpen:false,notice:null,
    });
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
      pendingEdgeJoin:null,activeWireId:null,tool:'select' as const,pendingMoveTarget:false};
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
      selectedWireSegmentIndex:state.selectedWireId===id?null:state.selectedWireSegmentIndex,
      selectedWireSegmentIndices:state.selectedWireId===id?[]:state.selectedWireSegmentIndices,
      selectedWireVertexIndices:state.selectedWireId===id?[]:state.selectedWireVertexIndices,
      selectedWireVertexIndex:state.selectedWireId===id?null:state.selectedWireVertexIndex,
      selectedWholeWire:state.selectedWireId===id?false:state.selectedWholeWire,
      activeWireId: state.activeWireId === id ? null : state.activeWireId,
      notice: 'Wire deleted. Undo with Ctrl+Z.',
    };
  }),
  renameProject: (name) => set((state) => {
    const decision=editorDecision(state,'rename');
    if(decision.kind==='reject')return {notice:decision.reason};
    const trimmed=name.trim();
    if(!trimmed||trimmed.length>96||trimmed===state.document.name)return {};
    return pushDocument(state,{...state.document,name:trimmed});
  }),
  renameBoard:(id,name)=>set(state=>{
    const decision=editorDecision(state,'rename');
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
    return {activeWireId:null,selectedWireId:null,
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
    set({
    document:normalized, savedSnapshot: JSON.stringify(normalized), projectPath: path,
    assemblySelected:false,history: [], future: [], selectedComponentId: null, selectedComponentIds:[], selectedWireId: null, selectedWireSegmentIndex:null,
    selectedWireSegmentIndices:[],selectedWholeWire:false,placementGesture: null,
    selectedWireVertexIndices:[],selectedWireVertexIndex:null,
    pendingWireVertex:null,hoveredWireInsertion:null,
    autoPlacementIssues:[],
    activeWireId: null, wireHandleDragging:false, selectedNetId:null, pinLocator:null, selectedHole: null, hoveredHole: null,
    selectedBoardId:assemblyBoards(normalized)[0].id,
    boardSelectionActive:false,pendingEdgeJoin:null,
    editSession:null,shortcutOpen: false, tool: 'select', pendingMoveTarget:false, notice: null,
    });
  },
  undo: () => set((state) => {
    const decision=editorDecision(state,'undo');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (!state.history.length) return {};
    const previous = state.history[state.history.length - 1];
    return {
      document: previous,
      selectedBoardId:retainedBoardId(previous,state.selectedBoardId),pendingEdgeJoin:null,
      autoPlacementIssues:[],notice:null,
      placementGesture: null,
      wireHandleDragging:false,
      selectedComponentIds:state.selectedComponentIds.filter(id=>
        previous.kicad?.components.some(c=>c.id===id)),
      selectedComponentId: previous.kicad?.components.some(component =>
        component.id === state.selectedComponentId) ? state.selectedComponentId : null,
      history: state.history.slice(0, -1),
      future: [state.document, ...state.future],
      activeWireId: previous.wires.some((wire) => wire.id === state.activeWireId)
        ? state.activeWireId : null,
      selectedWireId: previous.wires.some((wire) => wire.id === state.selectedWireId)
        ? state.selectedWireId : null,
    };
  }),
  redo: () => set((state) => {
    const decision=editorDecision(state,'redo');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (!state.future.length) return {};
    const next = state.future[0];
    return {
      document: next,
      selectedBoardId:retainedBoardId(next,state.selectedBoardId),pendingEdgeJoin:null,
      autoPlacementIssues:[],notice:null,
      placementGesture: null,
      wireHandleDragging:false,
      selectedComponentIds:state.selectedComponentIds.filter(id=>
        next.kicad?.components.some(c=>c.id===id)),
      selectedComponentId: next.kicad?.components.some(component =>
        component.id === state.selectedComponentId) ? state.selectedComponentId : null,
      history: [...state.history, state.document],
      future: state.future.slice(1),
      activeWireId: next.wires.some((wire) => wire.id === state.activeWireId)
        ? state.activeWireId : null,
      selectedWireId: next.wires.some((wire) => wire.id === state.selectedWireId)
        ? state.selectedWireId : null,
    };
  }),
}));
