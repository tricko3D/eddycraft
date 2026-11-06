import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type { KiCadImport } from '../domain/document';

/** Read-only: the KiCad-exported SVG is rendered as an inert image, not inline markup. */
export function SchematicViewer({ source }: { source: KiCadImport }) {
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => { setPage(0); setZoom(1); }, [source.sourcePath]);

  const sheet = source.sheets[page] ?? source.sheets[0];
  const src = useMemo(() => sheet
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheet.svg)}` : '', [sheet]);
  const changePage = (next: number) => {
    setPage(next);
    if (scroll.current) { scroll.current.scrollLeft = 0; scroll.current.scrollTop = 0; }
  };
  if (!sheet) return <div className="schematic-empty">No schematic sheets are available.</div>;

  return (
    <div className="schematic-viewer" aria-label="Read-only KiCad schematic">
      <div className="schematic-toolbar">
        <span className="schematic-toolbar-label">Sheet</span>
        <select aria-label="Schematic sheet" value={page} onChange={event => changePage(Number(event.target.value))}>
          {source.sheets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
        </select>
        <span className="schematic-toolbar-count">{page + 1} / {source.sheets.length}</span>
        <span className="schematic-toolbar-spacer" />
        <button title="Zoom out" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.3, z / 1.2))}><Minus size={16} /></button>
        <span className="schematic-zoom">{Math.round(zoom * 100)}%</span>
        <button title="Zoom in" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(6, z * 1.2))}><Plus size={16} /></button>
        <button title="Fit sheet" aria-label="Fit sheet" onClick={() => setZoom(1)}><Maximize2 size={15} /></button>
        <span className="schematic-readonly">Read only</span>
      </div>
      <div className="schematic-scroll" ref={scroll}
        onPointerDown={event => {
          if (event.button !== 0) return;
          drag.current = { x: event.clientX, y: event.clientY,
            left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!drag.current) return;
          event.currentTarget.scrollLeft = drag.current.left + drag.current.x - event.clientX;
          event.currentTarget.scrollTop = drag.current.top + drag.current.y - event.clientY;
        }}
        onPointerUp={event => {
          drag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
        onPointerCancel={() => { drag.current = null; }}
        onWheel={event => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          setZoom(z => Math.max(0.3, Math.min(6, z * (event.deltaY < 0 ? 1.1 : 1 / 1.1))));
        }}>
        <img className="schematic-svg" src={src} alt={`KiCad sheet: ${sheet.name}`}
          draggable={false} style={{ width: `${zoom * 100}%` }} />
      </div>
    </div>
  );
}
