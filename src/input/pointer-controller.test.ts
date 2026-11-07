import {describe,expect,it,vi} from 'vitest';
import {startPointerDrag} from './pointer-controller';

function host(){
  const listeners=new Map<string,Set<(event:any)=>void>>();
  return {
    addEventListener(type:string,fn:(event:any)=>void){
      const all=listeners.get(type)??new Set();
      all.add(fn);listeners.set(type,all);
    },
    removeEventListener(type:string,fn:(event:any)=>void){
      listeners.get(type)?.delete(fn);
    },
    emit(type:string,event:any){
      for(const fn of [...(listeners.get(type)??[])])fn(event);
    },
    count(type:string){return listeners.get(type)?.size??0;},
  };
}

describe('shared pointer lifecycle',()=>{
  it('tracks only the owning pointer and commits exactly once on release',()=>{
    const windowHost=host(),onMove=vi.fn(),onFinish=vi.fn();
    const capture={setPointerCapture:vi.fn(),releasePointerCapture:vi.fn()};
    const controls={enabled:true};
    const cursor={style:{cursor:'grab'}};
    const session=startPointerDrag({
      host:windowHost as unknown as Window,pointerId:4,
      captureTarget:capture as unknown as Element,controls,cursorTarget:cursor,
      onMove,onFinish,
    });
    expect(controls.enabled).toBe(false);
    expect(cursor.style.cursor).toBe('grabbing');
    windowHost.emit('pointermove',{pointerId:5});
    windowHost.emit('pointermove',{pointerId:4});
    expect(onMove).toHaveBeenCalledTimes(1);
    windowHost.emit('pointerup',{pointerId:5});
    expect(onFinish).not.toHaveBeenCalled();
    windowHost.emit('pointerup',{pointerId:4});
    windowHost.emit('pointerup',{pointerId:4});
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onFinish).toHaveBeenCalledWith(true);
    expect(controls.enabled).toBe(true);
    expect(cursor.style.cursor).toBe('grab');
    expect(capture.setPointerCapture).toHaveBeenCalledWith(4);
    expect(capture.releasePointerCapture).toHaveBeenCalledWith(4);
    expect(session.active).toBe(false);
    expect(windowHost.count('pointermove')).toBe(0);
  });
  it('Escape cancels a drag before the app can discard its editing session',()=>{
    const windowHost=host(),onFinish=vi.fn();
    startPointerDrag({host:windowHost as unknown as Window,pointerId:7,
      onMove:vi.fn(),onFinish});
    const e={key:'Escape',preventDefault:vi.fn(),stopImmediatePropagation:vi.fn()};
    windowHost.emit('keydown',e);
    expect(e.preventDefault).toHaveBeenCalledOnce();
    expect(e.stopImmediatePropagation).toHaveBeenCalledOnce();
    expect(onFinish).toHaveBeenCalledWith(false);
    windowHost.emit('pointerup',{pointerId:7});
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
  it('pointercancel cancels, and unmount disposal cannot silently commit',()=>{
    const windowHost=host(),onFinish=vi.fn();
    const session=startPointerDrag({host:windowHost as unknown as Window,
      pointerId:2,onMove:vi.fn(),onFinish});
    windowHost.emit('pointercancel',{pointerId:2});
    expect(onFinish).toHaveBeenCalledWith(false);
    const next=startPointerDrag({host:windowHost as unknown as Window,
      pointerId:3,onMove:vi.fn(),onFinish});
    next.dispose();
    windowHost.emit('pointerup',{pointerId:3});
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(session.active).toBe(false);
  });
});
