import { useEffect, useRef } from 'react';
import {
  Box, CircuitBoard, FlipHorizontal2, Focus, Lock, Unlock, MapPin,
  RotateCcw, Trash2, Plus,
} from 'lucide-react';
import type { KiCadComponent } from '../domain/document';

export type ComponentMenuAction =
  | 'schematic' | 'board' | 'browser' | 'model' | 'flip' | 'unplace'
  | 'lock' | 'unlock' | 'place';

export interface ComponentMenuTarget {
  kind: 'component';
  id: string;
  x: number;
  y: number;
  source: 'browser' | 'viewport' | 'schematic';
}

export function ComponentContextMenu({
  menu, component, placed, locked = false, staged = false,
  hasSchematicLocation, onAction, onClose,
}: {
  menu: ComponentMenuTarget;
  component: KiCadComponent;
  placed: boolean;
  locked?: boolean;
  staged?: boolean;
  hasSchematicLocation: boolean;
  onAction: (action: ComponentMenuAction, id: string) => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const focusable = root.current?.querySelector<HTMLButtonElement>('button');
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
        {hasSchematicLocation && menu.source!=='schematic' && <button role="menuitem" onClick={() => action('schematic')}>
          <CircuitBoard size={15}/> Find in schematic
        </button>}
        {placed && <button role="menuitem" onClick={() => action('board')}>
          <Focus size={15}/> {staged?'Find in workspace':'Find in board'}
        </button>}
        {menu.source !== 'browser' &&
          <button role="menuitem" onClick={() => action('browser')}>
            <MapPin size={15}/> Find in assembly browser
          </button>}
        <div className="context-divider"/>
        <button role="menuitem" onClick={() => action('model')}>
          <Box size={15}/> View 3D model
        </button>
        {!placed && <button role="menuitem" onClick={()=>action('place')}>
          <Plus size={15}/> Place on assigned board
        </button>}
        {placed && <>
          <div className="context-divider"/>
          <button role="menuitem" onClick={() => action(locked?'unlock':'lock')}>
            {locked?<Unlock size={15}/>:<Lock size={15}/>}
            {locked?'Unlock placement':'Lock placement'}
          </button>
          {!locked && <>
            <button role="menuitem" onClick={() => action('flip')}>
              <FlipHorizontal2 size={15}/> Flip to other side
            </button>
            <button role="menuitem" onClick={() => action('unplace')}>
              <RotateCcw size={15}/> Unplace
            </button>
          </>}
        </>}
      </div>
    </div>
  );
}

/** Bulk selection context: deliberately exposes only actions that operate on
 * the selection as a whole. Individual actions must not clear multi-select. */
export function MultiComponentContextMenu({
  menu,count,unplaceable,placeable,onUnplace,onPlace,onClose,
}:{
  menu:ComponentMenuTarget;count:number;unplaceable:number;placeable:number;
  onUnplace:()=>void;onPlace:()=>void;onClose:()=>void;
}) {
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    root.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();onClose();}
    };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[onClose]);
  return <div className="context-scrim component-menu-scrim"
    onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}}
    onContextMenu={event=>{event.preventDefault();onClose();}}>
    <div ref={root} role="menu" className="context-menu component-context-menu"
      aria-label="Selected component actions"
      style={{left:Math.max(8,Math.min(menu.x,window.innerWidth-254)),
        top:Math.max(8,Math.min(menu.y,window.innerHeight-145))}}
      onPointerDown={event=>event.stopPropagation()}
      onContextMenu={event=>event.preventDefault()}>
      <div className="component-context-heading">
        <strong>{count} components selected</strong>
        <span>Selection actions</span>
      </div>
      {placeable>0&&<button type="button" role="menuitem"
        onClick={()=>{onPlace();onClose();}}>
        <Plus size={15}/> Place selected ({placeable})
      </button>}
      {unplaceable>0&&<button type="button" role="menuitem"
        onClick={()=>{onUnplace();onClose();}}>
        <Trash2 size={15}/> Unplace selected ({unplaceable})
      </button>}
    </div>
  </div>;
}
