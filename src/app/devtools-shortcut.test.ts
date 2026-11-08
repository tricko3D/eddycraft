import {describe,it,expect} from 'vitest';
import {matchesInspectorShortcut} from './devtools-shortcut';
const key=(options:Partial<KeyboardEvent>={})=>({
  key:'i',altKey:false,ctrlKey:false,shiftKey:false,metaKey:false,...options,
} as KeyboardEvent);
describe('developer inspector shortcuts',()=>{
  it('uses Option+I on macOS without requiring Command',()=>{
    expect(matchesInspectorShortcut(key({altKey:true}),'MacIntel')).toBe(true);
    expect(matchesInspectorShortcut(key({metaKey:true,altKey:true}),'MacIntel')).toBe(false);
    expect(matchesInspectorShortcut(key({key:'Dead',code:'KeyI',altKey:true}),'MacIntel')).toBe(true);
  });
  it('uses Ctrl+Shift+I on Windows',()=>{
    expect(matchesInspectorShortcut(key({ctrlKey:true,shiftKey:true}),'Win32')).toBe(true);
    expect(matchesInspectorShortcut(key({altKey:true}),'Win32')).toBe(false);
  });
});
