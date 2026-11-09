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
import { dragWireRoute,isPhysicalWireEdit,routeThroughHoles } from '../domain/route-drag';
import {transformComponentGroup,type GroupOperation} from '../domain/component-group-transform';
import {decideEditorCommand,modeFromSession,type EditorCommand} from '../editor/machine';
import {componentBoardOwner,normalizeBoardOwnership} from '../domain/document/board-ownership';
import {canMoveSelection} from '../editor/selection-policy';
import {selectTarget} from '../editor/selection';
import {boardHoleWorld} from '../domain/geometry/board-frames';
import {preservesWiredBoards} from '../domain/wire-board-invariants';
import {insertWireBend,removeWireBend,translateWireSegment,
  wireJunctionsValid,addSolderTap} from '../domain/wire-editing';
import {validElectricalJunction,electricalForProject} from '../domain/electrical';
import {isRoutableKiCadNet} from '../domain/kicad-nets';
import {connectToHole,detachConnectedEnd} from '../wiring/engine/connections';
import {validateWireProposal} from '../wiring/engine/collisions';
import {physicalWireOf,physicalWiresOf,endpointFromAnchor,verifiedDestination}
  from '../wiring/editor/proposal-adapter';
import {resolveDoubleCut,type CutResolution} from '../wiring/engine/cutting';
import {snapWireCut,type SnappedCut} from '../wiring/engine/cut-snap';
import type {Vec3} from '../domain/geometry';

export type ActiveTool = 'select' | 'wire' | 'move';
export type EditMode = 'board-join' | 'wire' | 'move';
export interface EditSession {
  kind:EditMode;document:ProjectDocument;
  history:ProjectDocument[];future:ProjectDocument[];
}

export interface WireCutDecision {
  first:SnappedCut;
  second:SnappedCut;
  clientX:number;
  clientY:number;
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
  wireCutMode:boolean;
  wireCutFirst:SnappedCut|null;
  wireCutDecision:WireCutDecision|null;
  toggleWireCutMode:()=>void;
  addWireCutAt:(wireId:string,index:number,point:Vec3,x:number,y:number)=>void;
  resolveWireCut:(decision:CutResolution)=>boolean;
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
  reopenWireEnd:(id:string)=>boolean;
  extendActiveWire: (direction: ExtrusionDirection, signedSteps: number) => boolean;
  commitWireDrag: (next: WirePath) => boolean;
  commitWireSegmentDrag:(next:WirePath)=>boolean;
  finishCurrentWire: () => void;
  selectWire: (id: string, segmentIndex?: number) => void;
  editWireSegment: (direction:'x'|'y'|'z',steps:number)=>boolean;
  insertSelectedWireBend:()=>boolean;
  removeSelectedWireBend:()=>boolean;
  setWireNet:(id:string,netId:string|null)=>boolean;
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
    wireCutMode:false,wireCutFirst:null,wireCutDecision:null,
    selectedHole:null, hoveredHole:null,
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
    if(state.wireCutDecision){set({wireCutDecision:null,wireCutFirst:null,wireCutMode:false});return;}
    if(state.tool!=='wire'){get().setTool('wire');}
    const ready=get();
    if(ready.tool!=='wire'||ready.activeWireId||ready.wireHandleDragging)return;
    set({wireCutMode:!ready.wireCutMode,wireCutFirst:null,wireCutDecision:null,
      notice:null});
  },
  cancelWireCut:()=>set({wireCutMode:false,wireCutFirst:null,wireCutDecision:null}),
  addWireCutAt:(wireId,index,point,x,y)=>{
    const state=get();
    if(!state.wireCutMode||state.wireHandleDragging||state.wireCutDecision)return;
    const wire=state.document.wires.find(w=>w.id===wireId);
    if(!wire)return;
    const cut=snapWireCut(state.document,wire,index,point);
    if(!cut){set({notice:'Cut positions must coincide with a drilled board grid point on the wire.'});return;}
    const previous=state.wireCutFirst;
    if(!previous){
      set({wireCutFirst:cut,selectedWireId:wire.id,notice:'Select the second cut position.'});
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
    set({wireCutDecision:{first,second,clientX:x,clientY:y},notice:null});
  },
  resolveWireCut:(choice)=>{
    const state=get(),pending=state.wireCutDecision;
    if(!pending||!state.wireCutMode||state.wireHandleDragging)return false;
    const original=state.document.wires.find(w=>w.id===pending.first.wireId);
    if(!original)return false;
    const physical=physicalWireOf(state.document,original);
    const pieces=resolveDoubleCut(state.document,physical,{
      first:pending.first.segmentIndex,second:pending.second.segmentIndex,
      firstPoint:pending.first.point,secondPoint:pending.second.point,
      anchors:[pending.first.anchor,pending.second.anchor],
    },choice,[crypto.randomUUID(),crypto.randomUUID()]);
    if(!pieces){
      set({notice:'Both surviving outer sections need real board anchors; connect the far end first.'});
      return false;
    }
    const unrelated=physicalWiresOf(state.document).filter(w=>w.id!==original.id);
    if(pieces.some(piece=>validateWireProposal(state.document,piece,unrelated).length)){
      set({notice:'The cut would produce an invalid or colliding physical conductor.'});
      return false;
    }
    const updated:WirePath[]=pieces.map((piece,i)=>({
      id:piece.id,points:piece.points,diameterMm:piece.diameterMm,
      netId:i===2?null:original.netId,
      heading:original.heading,
      start:{kind:'boardHole',boardId:piece.start.boardId,
        hole:piece.start.hole,face:piece.start.face},
      end:piece.end.kind==='connected'?endpointFromAnchor(piece.end.anchor):{kind:'open'},
    }));
    const doc={...state.document,wires:[
      ...state.document.wires.filter(w=>w.id!==original.id),...updated,
    ]};
    // Remap solder metadata only when its declared contact still touches
    // an outer survivor. An isolated middle never inherits stale junctions.
    const retained=(state.document.junctions??[]).flatMap(j=>{
      if(!j.wireIds.includes(original.id))return [j];
      for(const candidate of [updated[0],updated[1]]){
        const mapped:ElectricalJunction=j.kind==='solderedHole'
          ?{...j,wireIds:[candidate.id]}
          :{...j,wireIds:j.wireIds.map(id=>
            id===original.id?candidate.id:id)};
        if(validElectricalJunction(doc,mapped))return [mapped];
      }
      return [];
    });
    set({...pushDocument(state,{...doc,junctions:retained}),
      selectedWireId:updated[0].id,selectedWireSegmentIndex:null,
      activeWireId:null,wireCutMode:false,wireCutFirst:null,wireCutDecision:null,
      notice:null});
    return true;
  },
  selectedWireId: null,
  selectedNetId: null,
  pinLocator:null,
  selectedWireSegmentIndex: null,
  wireCutMode:false,wireCutFirst:null,wireCutDecision:null,
  selectedComponentId: null,
  selectedComponentIds:[],
  selectedBoardId:PRIMARY_BOARD_ID,
  boardSelectionActive:false,
  assemblySelected:false,
  pendingEdgeJoin:null,
  placementGesture: null,
  hoveredHole: null,
  selectedHole: null,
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
    if(state.editSession&&desired!==state.editSession.kind)
      return {notice:'Accept or discard the current editing mode first.'};
    return {placementGesture:null,wireHandleDragging:false,tool,pendingMoveTarget,
      // Arm Move without opening a transaction; selecting a valid target opens
      // the same single edit session the direct-selection path already uses.
      editSession:desired&&!state.editSession?newEditSession(state,desired):state.editSession,
      wireCutMode:false,wireCutFirst:null,wireCutDecision:null,
      activeWireId:tool==='wire'
        ?(state.document.wires.find(w=>w.id===(state.selectedWireId??state.activeWireId))?.end.kind==='open'
          ?(state.selectedWireId??state.activeWireId):null)
        :null,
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
      selectedWireSegmentIndex:null,
      tool:state.tool==='move'?'select' as const:state.tool,
      notice:null};
  }),
  selectAllComponents:()=>set(state=>{
    const decision=editorDecision(state,'select-components');
    if(decision.kind==='reject')return {notice:decision.reason};
    const ids=state.document.kicad?.components.map(c=>c.id)??[];
    if(!ids.length)return {};
    return {...selectTarget({kind:'components',ids}),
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
    return {...selectTarget({kind:'components',ids}),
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
      const target=selectTarget({kind:'components',ids});
      if(!canMoveSelection(ids,state.document.placements??[]))
        return {...target,selectedBoardId:componentBoardOwner(state.document,id),
          notice:'Select only unlocked, placed components or footprints to move.'};
      return {...target,selectedBoardId:componentBoardOwner(state.document,id),
        tool:'move' as const, pendingMoveTarget:false,
        editSession:newEditSession(state,'move'),notice:null};
    }
    return {
      ...selectTarget({kind:'components',ids:[id]}),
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
    const previous=state.document.netColors??{};
    const next={...previous};
    if(color===null)delete next[netId];
    else next[netId]=color.toLowerCase();
    if(JSON.stringify(next)===JSON.stringify(previous))return true;
    set({...pushDocument(state,{...state.document,netColors:
      Object.keys(next).length?next:undefined}),notice:null});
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
      tool:'select',pendingMoveTarget:false,notice:null};
  }),
  clearSelection:()=>set(state=>{
    const decision=editorDecision(state,'clear-selection');
    if(decision.kind==='reject')return {notice:decision.reason};
    if(state.activeWireId)return {};
    return {...selectTarget({kind:'none'}),placementGesture:null,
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
        (result.staged?` ${result.staged} staged beside the assembly; consider a larger board.`:'')});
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
    if(decision.kind==='accept-first')get().acceptEditSession();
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
    if(assemblyBoards(current).some(item=>item.joinedTo?.boardId===assemblyBoards(current)[0].id))
      return false;
    // Wires rely on drilled-hole references: do not silently move or destroy
    // a connection when the replacement substrate has fewer holes.
    const primaryId=assemblyBoards(current)[0].id;
    const primaryWires=current.wires.filter(w=>
      (w.start.boardId??primaryId)===primaryId ||
      w.throughHoles?.some(j=>(j.boardId??primaryId)===primaryId));
    if(primaryWires.length &&
      (board.columns!==current.board.columns||board.rows!==current.board.rows||
        board.pitchMm!==current.board.pitchMm||board.thicknessMm!==current.board.thicknessMm||
        board.holeRadiusMm!==current.board.holeRadiusMm))return false;
    if(primaryWires.some(w=>
      ((w.start.boardId??primaryId)===primaryId &&
        !boardHasHole(board,w.start.hole.column,w.start.hole.row)) ||
      w.throughHoles?.some(j=>(j.boardId??primaryId)===primaryId &&
        !boardHasHole(board,j.hole.column,j.hole.row))))return false;
    const placements=(current.placements??[]).map(p=>{
      if(p.boardId&&p.boardId!==PRIMARY_BOARD_ID)return p;
      if(boardHasHole(board,p.anchorHole.column,p.anchorHole.row)) return p;
      // Retain the real-world X/Z staging position when a board shrinks.
      const [x,,z]=holePosition(current.board,p.anchorHole);
      return {...p,freePositionMm:p.freePositionMm??[x,z] as [number,number],
        anchorHole:{column:Math.max(0,Math.min(board.columns-1,p.anchorHole.column)),
          row:Math.max(0,Math.min(board.rows-1,p.anchorHole.row))}};
    });
    const updatedBoards=reflowFloatingBoards(assemblyBoards(current).map((item,index)=>
      index===0?{...item,definition:board}:item));
    if(!preservesWiredBoards(current,updatedBoards))return false;
    set({...pushDocument(state,{...current,board,boardInstances:updatedBoards,placements}),
      autoPlacementIssues:[],placementGesture:null,wireHandleDragging:false,activeWireId:null,
      selectedHole:null,hoveredHole:null,tool:'select',
      notice:'Board changed. Review placed components and existing wiring for physical fit.'});
    return true;
  },
  addBoard:(definition)=>{
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return;}
    if(assemblyBoards(state.document).length>=32){
      set({notice:'An assembly supports a maximum of 32 boards.'});
      return;
    }
    const next=createAdditionalBoard(state.document,definition);
    const boardInstances=[...assemblyBoards(state.document),next];
    set({...pushDocument(state,{...state.document,boardInstances}),
      selectedBoardId:next.id,boardSelectionActive:true,pendingEdgeJoin:null,selectedComponentId:null,
      selectedComponentIds:[],
      selectedWireId:null,selectedHole:null,placementGesture:null,tool:'select',notice:null});
  },
  setBoardType:(id,definition)=>{
    const state=get();
    const decision=editorDecision(state,'modify-board');
    if(decision.kind==='reject'){set({notice:decision.reason});return false;}
    const current=assemblyBoards(state.document);
    const target=current.find(item=>item.id===id);
    if(!target)return false;
    if(target.joinedTo||current.some(item=>item.joinedTo?.boardId===id))return false;
    if(id===PRIMARY_BOARD_ID||id===current[0].id)return state.changeBoard(definition);
    // Secondary board substitutions must not invalidate a placed component's
    // local anchor without review; reject shrinking such occupied boards.
    if((state.document.placements??[]).some(p=>p.boardId===id&&
      !boardHasHole(definition,p.anchorHole.column,p.anchorHole.row)))return false;
    const updated=reflowFloatingBoards(current.map(item=>
      item.id===id?{...item,definition,joinedTo:undefined}:item));
    if(!preservesWiredBoards(state.document,updated)){
      set({notice:'Cannot change a board while soldered wiring would move or become invalid.'});
      return false;
    }
    set({...pushDocument(state,{...state.document,boardInstances:updated}),
      pendingEdgeJoin:null,notice:null});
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
    set({...pushDocument(state,{...state.document,boardInstances:updated}),pendingEdgeJoin:null});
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
      selectedBoardId:id,pendingEdgeJoin:null,notice:null});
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
    set({...pushDocument(state,{...state.document,
      boardInstances:updated}),
      pendingEdgeJoin:null,selectedBoardId:targetId,
      editSession:state.editSession??newEditSession(state,'board-join'),
      boardSelectionActive:true,notice:null});
  },
  cancelBoardJoin:()=>set({pendingEdgeJoin:null}),
  setNotice: (notice) => set({ notice }),
  setShortcutOpen: (shortcutOpen) => set({ shortcutOpen }),
  startWire: (hole) => {
    if(get().wireCutMode){get().selectHole(hole);return;}
    if(get().activeWireId){
      get().connectActiveWire(hole);
      return;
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
    const {column,row}=hole;
    const [x,,z]=boardHoleWorld(owner,{column,row});
    // The clicked copper face determines the initial route's actual side.
    // The legacy/unqualified hole address still starts on the component face.
    // Persist only hole coordinates and board ownership, not UI pick metadata.
    const underside=hole.side==='bottom';
    const surfaceY=underside?-owner.definition.thicknessMm:0;
    const outward=underside?-1:1;
    const wire: WirePath = {
      id: crypto.randomUUID(),
      netId: null,
      diameterMm: DEFAULT_WIRE_DIAMETER,
      points: [
        [x,surfaceY+outward*.06,z],
        [x,surfaceY+outward*DEFAULT_WIRE_DIAMETER*2,z],
      ],
      heading: [1, 0],
      start: { kind: 'boardHole', hole:{column,row},face:underside?'bottom':'top',
        boardId:owner.id },
      end: { kind: 'open' },
    };
    return {
      ...pushDocument(state, {
        ...state.document, wires: [...state.document.wires, wire],
      }),
      activeWireId: wire.id,
      selectedWireId: wire.id,
      selectedHole: null,
      notice: null,
    };
    });
  },
  /** One validated destination resolution, shared by top and underside
   * clicked-hole completion. No inferred KiCad net is persisted here. */
  connectActiveWire:(hole)=>{
    const state=get();
    if(state.tool!=='wire'||!state.activeWireId||state.wireHandleDragging)return false;
    const wire=state.document.wires.find(w=>w.id===state.activeWireId);
    const anchor=verifiedDestination(state.document,hole);
    if(!wire||!anchor||wire.end.kind!=='open')return false;
    const physical=physicalWireOf(state.document,wire);
    const others=physicalWiresOf(state.document).filter(w=>w.id!==wire.id);
    const last=wire.points.at(-1)!,previous=wire.points.at(-2)!;
    const heading=Math.abs(last[2]-previous[2])>Math.abs(last[0]-previous[0])
      ?'z' as const:'x' as const;
    const result=connectToHole(state.document,physical,anchor,others,heading);
    if(!result.route){
      set({notice:result.reason??'No clear physical route to that hole.'});
      return false;
    }
    const connected:WirePath={...wire,points:result.route.points,
      end:endpointFromAnchor(anchor)};
    // Validate from the immutable pre-click document; the endpoint-state
    // change is intentional, so use that state for the edit validator.
    if(!isPhysicalWireEdit({...wire,end:connected.end},connected,state.document) ||
      !wireJunctionsValid(state.document,connected)){
      set({notice:'The connection collides with the board or existing solder.'});
      return false;
    }
    set({...pushDocument(state,{...state.document,wires:state.document.wires.map(w=>
      w.id===wire.id?connected:w)}),
      activeWireId:null,selectedWireId:wire.id,selectedWireSegmentIndex:null,
      notice:null});
    return true;
  },
  /** Reopening a completed end is an explicit topology edit. */
  reopenWireEnd:(id)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===id);
    if(!wire||wire.end.kind==='open'||state.wireHandleDragging ||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const next=detachConnectedEnd(physicalWireOf(state.document,wire));
    if(next.end.kind!=='open')return false;
    set({...pushDocument(state,{...state.document,wires:state.document.wires.map(w=>
      w.id===id?{...w,end:{kind:'open' as const}}:w)}),
      activeWireId:state.tool==='wire'?id:null,selectedWireId:id,notice:null});
    return true;
  },
  extendActiveWire: (direction, signedSteps) => {
    const state = get();
    const wire = state.document.wires.find((w) => w.id === state.activeWireId);
    if (!wire||wire.end.kind!=='open') return false;
    const updated = dragWireRoute(wire, axisFor(direction, wire.heading), signedSteps, state.document);
    if (!updated || !wireJunctionsValid(state.document,updated) ||
      validateWireProposal(state.document,physicalWireOf(state.document,updated),
        physicalWiresOf(state.document).filter(w=>w.id!==wire.id)).length)return false;
    set({
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.map((w) => w.id === wire.id ? updated : w),
      }),
      notice: null,
    });
    return true;
  },
  commitWireDrag: (next) => {
    const state = get();
    if(!state.activeWireId || next.id!==state.activeWireId)return false;
    const original=state.document.wires.find(wire=>wire.id===next.id);
    if(!original||!isPhysicalWireEdit(
      next.end.kind!==original.end.kind?{...original,end:next.end}:original,
      next,state.document) ||
      validateWireProposal(state.document,physicalWireOf(state.document,next),
        physicalWiresOf(state.document).filter(w=>w.id!==next.id)).length){
      set({notice:'Invalid wire drag: route must remain orthogonal, anchored and physically clear.'});
      return false;
    }
    const verified:WirePath={...next,
      throughHoles:routeThroughHoles(next,state.document)};
    if(!wireJunctionsValid(state.document,verified)){
      set({notice:'Remove the attached solder tap before moving this segment.'});
      return false;
    }
    set({
      ...pushDocument(state, {
        ...state.document,
        wires: state.document.wires.map(wire => wire.id === next.id ? verified : wire),
      }),
      activeWireId:verified.end.kind==='connected'?null:state.activeWireId,
      notice: null,
    });
    return true;
  },
  /** One validated immutable segment edit, no history on pointer movement. */
  commitWireSegmentDrag:(next)=>{
    const state=get(),old=state.document.wires.find(w=>w.id===next.id);
    if(state.tool!=='wire'||state.editSession?.kind!=='wire'||
      !old||state.selectedWireId!==next.id||state.wireHandleDragging||
      !isPhysicalWireEdit(old,next,state.document))return false;
    if(!wireJunctionsValid(state.document,next)||
      validateWireProposal(state.document,physicalWireOf(state.document,next),
        physicalWiresOf(state.document).filter(w=>w.id!==next.id)).length)return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===next.id?next:w)}),notice:null});
    return true;
  },
  selectWire: (id,segmentIndex) => set((state) => {
    const decision=editorDecision(state,'select-wire');
    if(decision.kind==='reject')return {notice:decision.reason};
    if (!state.document.wires.some((wire) => wire.id === id)) return {};
    if (state.activeWireId && state.activeWireId !== id) {
      return { notice: 'Press Space to finish the current wire before selecting another.' };
    }
    return {
      ...selectTarget({kind:'wire',id}),pendingMoveTarget:false,
      tool: state.tool==='move'?'select':state.tool,
      // A semantic selection is not a request to extrude. Only entering
      // the explicit Wire edit command or starting at a hole activates a tip.
      activeWireId: state.activeWireId===id?id:null,
      selectedWireSegmentIndex:segmentIndex===undefined?null:segmentIndex,
    };
  }),
  editWireSegment:(direction,steps)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||i===null||!Number.isInteger(steps)||Math.abs(steps)>20||
      state.wireHandleDragging||state.placementGesture||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const board=assemblyBoards(state.document).find(b=>b.id===
      (wire.start.boardId??assemblyBoards(state.document)[0].id))!;
    const step=direction==='y'?(wire.diameterMm??DEFAULT_WIRE_DIAMETER):
      board.definition.pitchMm;
    const delta:[number,number,number]=direction==='x'?[step*steps,0,0]:
      direction==='y'?[0,step*steps,0]:[0,0,step*steps];
    const changed=translateWireSegment(state.document,wire,i,delta);
    if(!changed||!wireJunctionsValid(state.document,changed) ||
      validateWireProposal(state.document,physicalWireOf(state.document,changed),
        physicalWiresOf(state.document).filter(w=>w.id!==wire.id)).length){
      set({notice:'Segment movement would collide with a conductor or board, or detach solder.'});
      return false;
    }
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),notice:null});
    return true;
  },
  insertSelectedWireBend:()=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||i===null||state.wireHandleDragging||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const changed=insertWireBend(state.document,wire,i);
    if(!changed)return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),
      selectedWireSegmentIndex:i,notice:null});
    return true;
  },
  removeSelectedWireBend:()=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===state.selectedWireId);
    const i=state.selectedWireSegmentIndex;
    if(!wire||i===null||state.wireHandleDragging||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    const vertex=i+1<wire.points.length-1?i+1:i;
    const changed=removeWireBend(state.document,wire,vertex);
    if(!changed||!wireJunctionsValid(state.document,changed))return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===wire.id?changed:w)}),
      selectedWireSegmentIndex:Math.min(i,changed.points.length-2),notice:null});
    return true;
  },
  setWireNet:(id,netId)=>{
    const state=get(),wire=state.document.wires.find(w=>w.id===id);
    if(!wire||wire.netId===netId||state.wireHandleDragging||
      (state.editSession&&state.editSession.kind!=='wire'))return false;
    if(netId&&!isRoutableKiCadNet(netId))return false;
    if(netId&&!state.document.kicad?.components.some(c=>
      Object.values(c.pins).includes(netId)))return false;
    set({...pushDocument(state,{...state.document,
      wires:state.document.wires.map(w=>w.id===id?{...w,netId}:w)}),notice:null});
    return true;
  },
  addWireTap:(firstId,secondId,pointMm)=>{
    const state=get();
    if(state.wireHandleDragging||(state.editSession&&state.editSession.kind!=='wire'))return false;
    const joint=addSolderTap(state.document,firstId,secondId,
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
    if(!validElectricalJunction(state.document,joint))return false;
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
    return {activeWireId:null, selectedWireId:null,shortcutOpen:false,notice:null};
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
    assemblySelected:false,history: [], future: [], selectedComponentId: null, selectedComponentIds:[], selectedWireId: null, selectedWireSegmentIndex:null, placementGesture: null,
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
