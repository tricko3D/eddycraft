import {invoke,isTauri} from '@tauri-apps/api/core';

/** OS-specific shortcut, without changing the standard browser shortcuts.
 * macOS: Option+I. Windows: Ctrl+Shift+I. Debug builds only. */
export function matchesInspectorShortcut(event:Pick<KeyboardEvent,
  'key'|'altKey'|'ctrlKey'|'shiftKey'|'metaKey'>,platform:string):boolean {
  if(event.key.toLowerCase()!=='i')return false;
  const mac=/mac|iphone|ipad/i.test(platform);
  return mac
    ? event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey
    : event.ctrlKey&&event.shiftKey&&!event.altKey&&!event.metaKey;
}
export function installDevtoolsShortcut():()=>void {
  if(!import.meta.env.DEV||!isTauri())return ()=>{};
  const platform=navigator.platform||navigator.userAgent;
  const handler=(event:KeyboardEvent)=>{
    if(!matchesInspectorShortcut(event,platform))return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void invoke('open_proto_devtools').catch(error=>
      console.error('Unable to open ProtoCAD developer tools:',error));
  };
  // Capture before React keyboard handling; continues working after render errors.
  window.addEventListener('keydown',handler,true);
  return ()=>window.removeEventListener('keydown',handler,true);
}
