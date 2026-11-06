import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { KiCadImport } from '../domain/document';
import {
  fitSchematic, panSchematic, zoomSchematicAt, constrainSchematicPan,
  MAX_ZOOM, MIN_ZOOM, type SchematicCamera,
} from './schematic-camera';

/**
 * The SVG is an inert, non-interactive image on a borderless pan/zoom plane.
 * No scrollbars. Pan extends up to 50% of the viewport beyond the page,
 * and zoom is bounded relative to the fitted sheet.
 */
export function SchematicViewer({ source }: { source: KiCadImport }) {
  const [page, setPage] = useState(0);
  const [camera, setCamera] = useState<SchematicCamera>({ scale: 1, x: 0, y: 0 });
  const viewport = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const fittedScale = useRef(1);
  const hasManualView = useRef(false);
  const pointer = useRef<{ id: number; clientX: number; clientY: number } | null>(null);
  const previousSize = useRef({ width: 0, height: 0 });
  const [imageDimensions, setImageDimensions] = useState({ width: 0, height: 0 });

  useEffect(() => { setPage(0); }, [source]);
  const sheet = source.sheets[page] ?? source.sheets[0];
  const src = useMemo(() => sheet
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheet.svg)}` : '', [sheet]);

  const fit = useCallback(() => {
    const rect = viewport.current?.getBoundingClientRect();
    const img = image.current;
    if (!rect || !img) return;
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) return;
    const next = fitSchematic(rect.width, rect.height, width, height);
    fittedScale.current = next.scale;
    hasManualView.current = false;
    setCamera(next);
    setImageDimensions({ width, height });
  }, []);

  const constrain = useCallback((candidate: SchematicCamera): SchematicCamera => {
    const node = viewport.current;
    const img = image.current;
    if (!node || !img?.naturalWidth || !img?.naturalHeight) return candidate;
    const { width, height } = node.getBoundingClientRect();
    return constrainSchematicPan(candidate, width, height, img.naturalWidth, img.naturalHeight);
  }, []);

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

  // Resizing the pane preserves pan/zoom after user interaction. Before that,
  // the diagram remains fitted and centered on any window or splitter resize.
  useEffect(() => {
    const canvas = viewport.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect();
      const prev = previousSize.current;
      previousSize.current = { width: rect.width, height: rect.height };
      const img = image.current;
      if (!img?.naturalWidth || !img?.naturalHeight) return;
      const nextFit = fitSchematic(rect.width, rect.height, img.naturalWidth, img.naturalHeight);
      fittedScale.current = nextFit.scale;
      if (!hasManualView.current) {
        setCamera(nextFit);
      } else if (prev.width && prev.height) {
        setCamera(current => constrain(panSchematic(current,
          (rect.width - prev.width) / 2, (rect.height - prev.height) / 2)));
      }
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [constrain]);

  const changePage = (next: number) => {
    pointer.current = null;
    hasManualView.current = false;
    setImageDimensions({ width: 0, height: 0 });
    setPage(next);
  };

  if (!sheet) return <div className="schematic-empty">No schematic sheets are available.</div>;

  return (
    <div className="schematic-viewer" aria-label="Read-only KiCad schematic">
      <div className="schematic-toolbar">
        <span className="schematic-toolbar-label">Sheet</span>
        <select aria-label="Schematic sheet" value={page}
          onChange={event => changePage(Number(event.target.value))}>
          {source.sheets.map((item, index) =>
            <option key={index} value={index}>{item.name}</option>)}
        </select>
        <span className="schematic-toolbar-count">{page + 1} / {source.sheets.length}</span>
        <span className="schematic-toolbar-spacer" />
        <button title="Zoom out" aria-label="Zoom out" onClick={() => zoomAtCenter(1 / 1.2)}>
          <Minus size={16} />
        </button>
        <span className="schematic-zoom">
          {Math.round(camera.scale / fittedScale.current * 100)}%
        </span>
        <button title="Zoom in" aria-label="Zoom in" onClick={() => zoomAtCenter(1.2)}>
          <Plus size={16} />
        </button>
        <button title="Fit schematic" aria-label="Fit schematic" onClick={fit}>
          <Maximize2 size={15} />
        </button>
        <span className="schematic-readonly">Read only</span>
      </div>
      <div className="schematic-plane" ref={viewport}
        onPointerDown={event => {
          if (event.button !== 0 && event.button !== 1) return;
          event.preventDefault();
          pointer.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const active = pointer.current;
          if (!active || active.id !== event.pointerId) return;
          const dx = event.clientX - active.clientX;
          const dy = event.clientY - active.clientY;
          pointer.current = { ...active, clientX: event.clientX, clientY: event.clientY };
          if (dx || dy) {
            hasManualView.current = true;
            setCamera(current => constrain(panSchematic(current, dx, dy)));
          }
        }}
        onPointerUp={event => {
          if (pointer.current?.id !== event.pointerId) return;
          pointer.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={() => { pointer.current = null; }}
        onLostPointerCapture={() => { pointer.current = null; }}
        onWheel={event => {
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          zoomAt(Math.exp(-event.deltaY * 0.0015),
            event.clientX - rect.left, event.clientY - rect.top);
        }}>
        <img key={`${source.sourcePath}:${sheet.id}:${page}`} ref={image} className="schematic-svg"
          src={src} alt={`KiCad sheet: ${sheet.name}`} draggable={false}
          onLoad={fit}
          style={{
            // Resize the SVG image itself so the browser rasterises vector
            // glyphs at the target resolution instead of stretching a
            // low-resolution WebView2 compositing texture.
            left: camera.x,
            top: camera.y,
            width: imageDimensions.width ? imageDimensions.width * camera.scale : undefined,
            height: imageDimensions.height ? imageDimensions.height * camera.scale : undefined,
          }} />
      </div>
    </div>
  );
}
