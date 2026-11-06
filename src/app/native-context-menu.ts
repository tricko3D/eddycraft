/** A desktop CAD canvas should never show the underlying WebView's
 * "Reload / Inspect Element" menu. Native text-field context menus remain
 * available, including on read-only input and textarea controls. */
const TEXT_INPUT_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"]';

export function allowsNativeTextContext(target: EventTarget | null): boolean {
  if (!target || !('closest' in target)) return false;
  const closest = (target as Element).closest;
  return typeof closest === 'function'
    && Boolean(closest.call(target, TEXT_INPUT_SELECTOR));
}

export function blockNativeContextMenu(
  event: Pick<MouseEvent, 'target' | 'preventDefault'>,
): void {
  if (!allowsNativeTextContext(event.target)) event.preventDefault();
}

/** Capture first, prevent only the native menu. Do not stop propagation:
 * schematic/browser/3D React handlers still need to open ProtoCad menus. */
export function installNativeContextMenuGuard(): () => void {
  window.addEventListener('contextmenu', blockNativeContextMenu, true);
  return () => window.removeEventListener('contextmenu', blockNativeContextMenu, true);
}
