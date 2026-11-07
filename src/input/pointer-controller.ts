/**
 * Shared native pointer lifecycle for R3F gizmos and DOM-based placements.
 * The host is injectable so cancellation/capture can be tested without a
 * browser or WebGL context. Geometry calculations belong to each caller.
 */
export interface PointerDragSession {
  /** Escape or pointercancel: finish once with commit=false. */
  cancel(): void;
  /** Unmount cleanup without committing or calling component callbacks. */
  dispose(): void;
  readonly active: boolean;
}
export interface PointerDragOptions {
  pointerId: number;
  host: Window;
  captureTarget?: Pick<Element,'setPointerCapture'|'releasePointerCapture'> | null;
  controls?: {enabled?: boolean} | null;
  cursorTarget?: {style:{cursor:string}} | null;
  cursor?: string;
  onMove: (event:PointerEvent)=>void;
  onFinish: (commit:boolean)=>void;
}
export function startPointerDrag(options:PointerDragOptions):PointerDragSession {
  const {host,pointerId,captureTarget,controls,cursorTarget,onMove,onFinish} = options;
  const previousControls=controls?.enabled;
  const previousCursor=cursorTarget?.style.cursor;
  let active=true;
  if(controls)controls.enabled=false;
  if(cursorTarget)cursorTarget.style.cursor=options.cursor??'grabbing';
  try {captureTarget?.setPointerCapture(pointerId);} catch { /* platform may decline capture */ }
  const release=()=>{
    if(!active)return false;
    active=false;
    host.removeEventListener('pointermove',move);
    host.removeEventListener('pointerup',up);
    host.removeEventListener('pointercancel',cancelPointer);
    host.removeEventListener('keydown',keyDown,true);
    try {captureTarget?.releasePointerCapture(pointerId);} catch { /* already released */ }
    if(controls&&previousControls!==undefined)controls.enabled=previousControls;
    if(cursorTarget&&previousCursor!==undefined)cursorTarget.style.cursor=previousCursor;
    return true;
  };
  const finish=(commit:boolean)=>{if(release())onFinish(commit);};
  const move=(event:PointerEvent)=>{
    if(active&&event.pointerId===pointerId)onMove(event);
  };
  const up=(event:PointerEvent)=>{
    if(event.pointerId===pointerId)finish(true);
  };
  const cancelPointer=(event:PointerEvent)=>{
    if(event.pointerId===pointerId)finish(false);
  };
  const keyDown=(event:KeyboardEvent)=>{
    if(event.key!=='Escape'||!active)return;
    event.preventDefault();
    // Prevent App's session-level Escape from ALSO discarding the checkpoint.
    event.stopImmediatePropagation();
    finish(false);
  };
  host.addEventListener('pointermove',move);
  host.addEventListener('pointerup',up);
  host.addEventListener('pointercancel',cancelPointer);
  host.addEventListener('keydown',keyDown,true);
  return {
    cancel:()=>finish(false),
    dispose:()=>{release();},
    get active(){return active;},
  };
}
