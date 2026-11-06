import { describe, expect, it } from 'vitest';
import { componentAcceptsPointer } from './component-interaction';

describe('3D component pointer priority',()=>{
  it('does not register component pointer/raycast targets while wiring',()=>{
    // Wire-mode clicks must fall through visible component meshes and reach
    // perfboard hole hit targets below them.
    expect(componentAcceptsPointer('wire',false)).toBe(false);
    expect(componentAcceptsPointer('wire',true)).toBe(false);
  });
  it('retains component hover, selection and context actions outside Wire mode',()=>{
    expect(componentAcceptsPointer('select',false)).toBe(true);
    expect(componentAcceptsPointer('move',false)).toBe(true);
  });
  it('does not permit preview geometry to intercept board clicks in any tool',()=>{
    for(const tool of ['select','move','wire'] as const) {
      expect(componentAcceptsPointer(tool,true)).toBe(false);
    }
  });
});
