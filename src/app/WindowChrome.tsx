import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Copy, Minus, Square, X } from 'lucide-react';
import { isDocumentDirty, useEditor } from './store';
import { displayedProjectFilename, displayedProjectStem } from './project-file';

/**
 * EddyCraft's single Windows title bar. Only blank space and the project
 * title initiate window dragging; the CAD menus and window buttons do not.
 */
export function WindowChrome({ projectName, showDocument=true,nativeMac=false }: {
  projectName: string; showDocument?:boolean;nativeMac?:boolean;
}) {
  const [maximized, setMaximized] = useState(false);
  const modified = useEditor(isDocumentDirty);
  const projectPath=useEditor(state=>state.projectPath);
  const nativeFilename=displayedProjectFilename(projectPath,projectName);
  const documentStem=displayedProjectStem(projectPath,projectName);
  const appWindow = useMemo(() => isTauri() ? getCurrentWindow() : null, []);

  useEffect(() => {
    if (!appWindow) return;
    let mounted = true;
    let unlisten: (() => void) | undefined;

    const refreshMaximized = () => {
      void appWindow.isMaximized()
        .then((value) => { if (mounted) setMaximized(value); })
        .catch((error: unknown) => console.error('Could not read window state:', error));
    };

    refreshMaximized();
    void appWindow.onResized(refreshMaximized)
      .then((cleanup) => { if (mounted) unlisten = cleanup; else cleanup(); })
      .catch((error: unknown) => console.error('Could not observe window resizing:', error));

    return () => { mounted = false; unlisten?.(); };
  }, [appWindow]);

  const callNative = (action: () => Promise<void>) => {
    void action().catch((error: unknown) => console.error('Window action failed:', error));
  };

  const dragHeader = (event: MouseEvent<HTMLDivElement>) => {
    if (!appWindow || event.button !== 0) return;

    // Standard title bar gesture: dragging moves; double-click toggles maximize.
    if (event.detail === 2) callNative(() => appWindow.toggleMaximize());
    else callNative(() => appWindow.startDragging());
  };

  return (
    <>
      <div
        className={nativeMac?'window-drag-region macos-window-drag':'window-drag-region'}
        onMouseDown={dragHeader}
        aria-label="Window title"
      >
        {nativeMac&&<span className="macos-title-logo"><img className="macos-brand-icon" src="/eddycraft-icon.svg" alt="" /> EddyCraft</span>}
        {showDocument && (nativeMac
          ?<span className="document-name macos-document-name" title={nativeFilename}>
            {nativeFilename}{modified&&' *'}
          </span>
          :<span className="document-name"
            title={modified ? `${projectName} (unsaved changes)` : projectName}>
            {documentStem}{modified&&<span title="Unsaved changes"> *</span>}
            <span className="doc-extension">.eddy</span>
          </span>)}
      </div>
      {!nativeMac&&<div className="window-controls" aria-label="Window controls">
        <button
          type="button"
          className="window-control"
          title="Minimize"
          aria-label="Minimize window"
          disabled={!appWindow}
          onClick={() => { if (appWindow) callNative(() => appWindow.minimize()); }}
        >
          <Minus size={15} strokeWidth={1.4} />
        </button>
        <button
          type="button"
          className="window-control"
          title={maximized ? 'Restore' : 'Maximize'}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          disabled={!appWindow}
          onClick={() => { if (appWindow) callNative(() => appWindow.toggleMaximize()); }}
        >
          {maximized ? <Copy size={13} strokeWidth={1.5} /> : <Square size={12} strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          className="window-control window-control-close"
          title="Close"
          aria-label="Close window"
          disabled={!appWindow}
          onClick={() => { if (appWindow) callNative(() => appWindow.close()); }}
        >
          <X size={17} strokeWidth={1.45} />
        </button>
      </div>}
    </>
  );
}
