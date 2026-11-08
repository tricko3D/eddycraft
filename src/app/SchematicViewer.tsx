import {CadSelect} from './CadSelect';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { KiCadImport } from '../domain/document';
import {
  fitSchematic, panSchematic, zoomSchematicAt, constrainSchematicPan,
  MAX_ZOOM, MIN_ZOOM, type SchematicCamera,
} from './schematic-camera';
import {
  cameraForSymbol, pickSchematicSymbol, schematicSymbolRect,
} from './schematic-mapping';

export interface SchematicFocusRequest {
  componentId: string;
  revision: number;
}

interface SchematicViewerProps {
  source: KiCadImport;
  selectedComponentId: string | null;
  selectedComponentIds?:readonly string[];
  interactionLocked?:boolean;
  focusRequest: SchematicFocusRequest | null;
  onSelectComponent: (id: string,additive:boolean) => void;
  onComponentContextMenu?: (id: string, x: number, y: number) => void;
}

/**
 * The KiCad SVG is an inert vector image. Hit targets come from the native
 * source schematic positions, not text recognition or injected SVG markup.
 */
export function SchematicViewer({
  source, selectedComponentId, selectedComponentIds=[], focusRequest,
  onSelectComponent, onComponentContextMenu, interactionLocked=false,
}: SchematicViewerProps) {
  const [page, setPage] = useState(0);
  const [camera, setCamera] = useState<SchematicCamera>({ scale: 1, x: 0, y: 0 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [sheetMenu,setSheetMenu]=useState<{x:number;y:number}|null>(null);
  const sheetMenuRef=useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const fittedScale = useRef(1);
  const hasManualView = useRef(false);
  const pendingFocus = useRef<string | null>(null);
  const pointer = useRef<{
    id: number;
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  useEffect(()=>{
    if(!interactionLocked)return;
    setSheetMenu(null);
    setHoveredId(null);
  },[interactionLocked]);
  const previousSize = useRef({ width: 0, height: 0 });
  const [imageDimensions, setImageDimensions] = useState({ width: 0, height: 0 });

  useEffect(() => {
    setPage(0);
    pendingFocus.current = null;
    setHoveredId(null);
    setSheetMenu(null);
  }, [source]);
  useEffect(() => {
    if (!sheetMenu) return;
    sheetMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onEscape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setSheetMenu(null);
    };
    window.addEventListener('keydown',onEscape,true);
    return ()=>window.removeEventListener('keydown',onEscape,true);
  },[sheetMenu]);

  const sheet = source.sheets[page] ?? source.sheets[0];
  const locations = sheet?.locations ?? [];
  const src = useMemo(() => sheet
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheet.svg)}` : '', [sheet]);

  const constrain = useCallback((candidate: SchematicCamera): SchematicCamera => {
    const node = viewport.current;
    const img = image.current;
    if (!node || !img?.naturalWidth || !img?.naturalHeight) return candidate;
    const { width, height } = node.getBoundingClientRect();
    return constrainSchematicPan(candidate, width, height, img.naturalWidth, img.naturalHeight);
  }, []);

  const fit = useCallback(() => {
    const rect = viewport.current?.getBoundingClientRect();
    const img = image.current;
    if (!rect || !img?.naturalWidth || !img?.naturalHeight) return;
    const next = fitSchematic(rect.width, rect.height, img.naturalWidth, img.naturalHeight);
    fittedScale.current = next.scale;
    hasManualView.current = false;
    setCamera(next);
    setImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
  }, []);

  const focusSymbol = useCallback((id: string): boolean => {
    const img = image.current;
    const rect = viewport.current?.getBoundingClientRect();
    const target = source.sheets[page]?.locations?.find(loc => loc.componentId === id);
    if (!img?.naturalWidth || !img?.naturalHeight || !rect || !target) return false;
    const fitted = fitSchematic(rect.width, rect.height, img.naturalWidth, img.naturalHeight);
    fittedScale.current = fitted.scale;
    hasManualView.current = true;
    setImageDimensions({ width: img.naturalWidth, height: img.naturalHeight });
    setCamera(cameraForSymbol(target, fitted.scale,
      rect.width, rect.height, img.naturalWidth, img.naturalHeight));
    return true;
  }, [page, source]);

  const zoomAt = useCallback((factor: number, x: number, y: number) => {
    if (!imageDimensions.width) return;
    hasManualView.current = true;
    setCamera(current => constrain(zoomSchematicAt(current, { x, y }, factor,
      fittedScale.current * MIN_ZOOM, fittedScale.current * MAX_ZOOM)));
  }, [constrain, imageDimensions.width]);

  const zoomAtCenter = (factor: number) => {
    const rect = viewport.current?.getBoundingClientRect();
    if (rect) zoomAt(factor, rect.width / 2, rect.height / 2);
  };

  useEffect(() => {
    const plane = viewport.current;
    if (!plane) return;
    const observer = new ResizeObserver(() => {
      const rect = plane.getBoundingClientRect();
      const prev = previousSize.current;
      previousSize.current = { width: rect.width, height: rect.height };
      const img = image.current;
      if (!img?.naturalWidth || !img?.naturalHeight) return;
      const fitted = fitSchematic(rect.width, rect.height, img.naturalWidth, img.naturalHeight);
      fittedScale.current = fitted.scale;
      if (!hasManualView.current) {
        setCamera(fitted);
      } else if (prev.width && prev.height) {
        setCamera(current => constrain(panSchematic(current,
          (rect.width - prev.width) / 2, (rect.height - prev.height) / 2)));
      }
    });
    observer.observe(plane);
    return () => observer.disconnect();
  }, [constrain]);

  const changePage = (next: number) => {
    pointer.current = null;
    hasManualView.current = false;
    setHoveredId(null);
    setImageDimensions({ width: 0, height: 0 });
    setPage(next);
  };

  // A browser click navigates to the appropriate page and centres the item.
  // A revision counter allows clicking an already-selected item to refocus it.
  useEffect(() => {
    if (!focusRequest) return;
    const nextPage = source.sheets.findIndex(sheet =>
      sheet.locations?.some(loc => loc.componentId === focusRequest.componentId));
    if (nextPage < 0) return;
    pendingFocus.current = focusRequest.componentId;
    if (nextPage !== page) {
      changePage(nextPage);
    } else if (focusSymbol(focusRequest.componentId)) {
      pendingFocus.current = null;
    }
  }, [focusRequest?.revision, source]);

  if (!sheet) return <div className="schematic-empty">No schematic sheets are available.</div>;

  const currentSelections = locations.filter(loc =>
    loc.componentId===selectedComponentId||selectedComponentIds.includes(loc.componentId));
  const pointerLocation = (clientX: number, clientY: number) => {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect) return null;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };
  const hitAt = (clientX: number, clientY: number) => {
    const point = pointerLocation(clientX, clientY);
    return point && pickSchematicSymbol(
      locations, camera, imageDimensions.width, imageDimensions.height, point);
  };

  return (
    <div className="schematic-viewer" aria-label="Read-only KiCad schematic">
      <div className="schematic-toolbar">
        <span className="schematic-toolbar-label">Sheet</span>
        <CadSelect ariaLabel="Schematic sheet" className="schematic-sheet-select"
          value={String(page)} onChange={value=>changePage(Number(value))}
          options={source.sheets.map((item,index)=>({value:String(index),label:item.name}))}/>
        <span className="schematic-toolbar-count">{page + 1} / {source.sheets.length}</span>
        <span className="schematic-toolbar-spacer" />
        <button title="Zoom out" aria-label="Zoom out"
          onClick={() => zoomAtCenter(1 / 1.2)}><Minus size={16} /></button>
        <span className="schematic-zoom">
          {Math.round(camera.scale / fittedScale.current * 100)}%
        </span>
        <button title="Zoom in" aria-label="Zoom in"
          onClick={() => zoomAtCenter(1.2)}><Plus size={16} /></button>
        <button title="Fit schematic" aria-label="Fit schematic" onClick={fit}>
          <Maximize2 size={15} />
        </button>
        <span className="schematic-readonly">
          {interactionLocked?'Editing mode active · Schematic navigation only' :
            sheet.locations?.length ? 'Click a symbol to select' :
            'Read only · Reimport for component mapping'}
        </span>
      </div>
      <div className="schematic-plane" ref={viewport}
        style={{ cursor: pointer.current ? 'grabbing' : hoveredId ? 'pointer' : 'grab' }}
        onContextMenu={event=>{
          event.preventDefault();
          if(interactionLocked)return;
          const hit=hitAt(event.clientX,event.clientY);
          if(hit && onComponentContextMenu) {
            setSheetMenu(null);
            onComponentContextMenu(hit.componentId,event.clientX,event.clientY);
          } else {
            setSheetMenu({x:event.clientX,y:event.clientY});
          }
        }}
        onPointerDown={event => {
          if (event.button !== 0 && event.button !== 1) return;
          event.preventDefault();
          pointer.current = {
            id: event.pointerId, clientX: event.clientX, clientY: event.clientY,
            startX: event.clientX, startY: event.clientY, moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const active = pointer.current;
          if (!active || active.id !== event.pointerId) {
            const hit = hitAt(event.clientX, event.clientY);
            setHoveredId(current => current === hit?.componentId ? current : hit?.componentId ?? null);
            return;
          }
          const dx = event.clientX - active.clientX;
          const dy = event.clientY - active.clientY;
          pointer.current = {
            ...active, clientX: event.clientX, clientY: event.clientY,
            moved: active.moved || Math.hypot(
              event.clientX - active.startX, event.clientY - active.startY) > 4,
          };
          if (dx || dy) {
            hasManualView.current = true;
            setCamera(current => constrain(panSchematic(current, dx, dy)));
          }
        }}
        onPointerUp={event => {
          const active = pointer.current;
          if (!active || active.id !== event.pointerId) return;
          pointer.current = null;
          if (!interactionLocked && !active.moved && event.button === 0) {
            const hit = hitAt(event.clientX, event.clientY);
            if (hit) onSelectComponent(hit.componentId,event.ctrlKey||event.metaKey);
          }
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerLeave={() => setHoveredId(null)}
        onPointerCancel={() => { pointer.current = null; }}
        onLostPointerCapture={() => { pointer.current = null; }}
        onWheel={event => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          zoomAt(Math.exp(-event.deltaY * 0.0015),
            event.clientX - rect.left, event.clientY - rect.top);
        }}>
        <img key={`${source.sourcePath}:${sheet.id}:${page}`} ref={image}
          className="schematic-svg" src={src} alt={`KiCad sheet: ${sheet.name}`}
          draggable={false} onLoad={() => {
            fit();
            if (pendingFocus.current && focusSymbol(pendingFocus.current)) {
              pendingFocus.current = null;
            }
          }}
          style={{
            left: camera.x, top: camera.y,
            width: imageDimensions.width ? imageDimensions.width * camera.scale : undefined,
            height: imageDimensions.height ? imageDimensions.height * camera.scale : undefined,
          }} />
        {currentSelections.map((loc, index) => (
          <div key={`${loc.componentId}:${index}`} className="schematic-selected-symbol"
            aria-hidden="true"
            style={schematicSymbolRect(loc, camera, imageDimensions.width, imageDimensions.height)} />
        ))}
      </div>
      {sheetMenu && <div className="context-scrim schematic-context-scrim"
        onPointerDown={event=>{
          if(event.target===event.currentTarget) setSheetMenu(null);
        }}
        onContextMenu={event=>{event.preventDefault();setSheetMenu(null);}}>
        <div ref={sheetMenuRef} role="menu" aria-label="Schematic view actions"
          className="context-menu schematic-context-menu"
          style={{
            left:Math.max(8,Math.min(sheetMenu.x,window.innerWidth-210)),
            top:Math.max(8,Math.min(sheetMenu.y,window.innerHeight-150)),
          }}
          onPointerDown={event=>event.stopPropagation()}
          onContextMenu={event=>event.preventDefault()}>
          <button role="menuitem" onClick={()=>{fit();setSheetMenu(null);}}>
            <Maximize2 size={15}/> Fit schematic
          </button>
          <button role="menuitem" onClick={()=>{zoomAtCenter(1.2);setSheetMenu(null);}}>
            <Plus size={15}/> Zoom in
          </button>
          <button role="menuitem" onClick={()=>{zoomAtCenter(1/1.2);setSheetMenu(null);}}>
            <Minus size={15}/> Zoom out
          </button>
        </div>
      </div>}
    </div>
  );
}
