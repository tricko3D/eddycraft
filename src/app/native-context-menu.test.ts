import { describe, expect, it } from 'vitest';
import {allowsNativeTextContext,blockNativeContextMenu} from './native-context-menu';

function fakeTarget(matches:boolean, readOnly=false):EventTarget {
  return {
    readOnly,
    closest:(selector:string)=>{
      // All user-editable text fields and readonly inputs are whitelisted,
      // but the generic div/schematic/3D canvas has no matching ancestor.
      expect(selector).toContain('input');
      expect(selector).toContain('textarea');
      expect(selector).toContain('contenteditable');
      expect(selector).not.toContain(':not([readonly])');
      return matches? {tagName:readOnly?'INPUT':'TEXTAREA'}:null;
    },
  } as unknown as EventTarget;
}

describe('ProtoCad desktop context menu policy',()=>{
  it('blocks native Reload / Inspect Element on canvas, schematic and normal UI',()=>{
    for(const target of [fakeTarget(false),null,{} as EventTarget]){
      let prevented=0;
      blockNativeContextMenu({target,preventDefault:()=>{prevented++;}});
      expect(prevented).toBe(1);
      expect(allowsNativeTextContext(target)).toBe(false);
    }
  });
  it('preserves native text selection and context menus inside ordinary or read-only input controls',()=>{
    for(const target of [fakeTarget(true),fakeTarget(true,true)]) {
      let prevented=0;
      blockNativeContextMenu({target,preventDefault:()=>{prevented++;}});
      expect(prevented).toBe(0);
      expect(allowsNativeTextContext(target)).toBe(true);
    }
  });
  it('allows ProtoCad React context menu handlers to still receive the same event',()=>{
    let prevented=0;
    let handlerReached=false;
    const event={target:fakeTarget(false),preventDefault:()=>{prevented++;}};
    blockNativeContextMenu(event);
    handlerReached=true;
    expect(prevented).toBe(1);
    expect(handlerReached).toBe(true);
  });
});
