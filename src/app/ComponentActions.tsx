import { useEffect, useRef } from 'react';
import {
  Box, CircuitBoard, FlipHorizontal2, Focus, MapPin, MousePointer2,
  RotateCcw, Trash2,
} from 'lucide-react';
import type { KiCadComponent } from '../domain/document';

export type ComponentMenuAction =
  | 'schematic' | 'board' | 'browser' | 'place' | 'model' | 'flip' | 'unplace';

export interface ComponentMenuTarget {
  kind: 'component';
  id: string;
  x: number;
  y: number;
  source: 'browser' | 'viewport';
}

export function ComponentContextMenu({
  menu, component, placed, hasSchematicLocation, onAction, onClose,
}: {
  menu: ComponentMenuTarget;
  component: KiCadComponent;
  placed: boolean;
  hasSchematicLocation: boolean;
  onAction: (action: ComponentMenuAction, id: string) => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const focusable = root.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    focusable?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu.id, onClose]);

  const action = (id: ComponentMenuAction) => {
    onAction(id, component.id);
    onClose();
  };

  return (
    <div className="context-scrim component-menu-scrim"
      onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}
      onContextMenu={event => { event.preventDefault(); onClose(); }}>
      <div ref={root} className="context-menu component-context-menu" role="menu"
        aria-label={`${component.reference} actions`}
        style={{
          left: Math.max(8, Math.min(menu.x, window.innerWidth - 254)),
          top: Math.max(8, Math.min(menu.y, window.innerHeight - 292)),
        }}
        onPointerDown={event => event.stopPropagation()}
        onContextMenu={event => event.preventDefault()}>
        <div className="component-context-heading">
          <strong>{component.reference}</strong>
          <span>{component.value || 'No value'}</span>
        </div>
        <button role="menuitem" onClick={() => action('schematic')}
          disabled={!hasSchematicLocation}
          title={hasSchematicLocation ? 'Locate the symbol in its KiCad sheet' : 'No schematic location mapped'}>
          <CircuitBoard size={15}/> Find in schematic
        </button>
        <button role="menuitem" onClick={() => action('board')} disabled={!placed}
          title={placed ? 'Frame this component on the board' : 'This component is not on the board'}>
          <Focus size={15}/> Find in board
        </button>
        {menu.source === 'viewport' &&
          <button role="menuitem" onClick={() => action('browser')}>
            <MapPin size={15}/> Find in assembly browser
          </button>}
        {menu.source === 'browser' && !placed &&
          <button role="menuitem" onClick={() => action('place')}>
            <MousePointer2 size={15}/> Place on board
          </button>}
        <div className="context-divider"/>
        <button role="menuitem" onClick={() => action('model')}>
          <Box size={15}/> View 3D model
        </button>
        {menu.source === 'viewport' && placed && <>
          <div className="context-divider"/>
          <button role="menuitem" onClick={() => action('flip')}>
            <FlipHorizontal2 size={15}/> Flip to other side
          </button>
          <button role="menuitem" onClick={() => action('unplace')}>
            <RotateCcw size={15}/> Unplace
          </button>
        </>}
      </div>
    </div>
  );
}
