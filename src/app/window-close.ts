/** The first close request is the only one allowed to show Save/Discard.
 * Tauri Window.close() emits a new close-request, so once confirmed, use
 * Window.destroy() to terminate without a second interception. */
export function requestSafeClose(event:{preventDefault():void},options:{
  dirty:boolean;
  busy:boolean;
  confirm:()=>Promise<boolean>;
  destroy:()=>Promise<void>;
}):Promise<boolean>|null {
  if(!options.dirty)return null;
  event.preventDefault();
  if(options.busy)return null;
  return (async()=>{
    if(!await options.confirm())return false;
    await options.destroy();
    return true;
  })();
}
