import {describe,expect,it} from 'vitest';
import {
  ASSEMBLY_LAYERS,DISPLAY_STYLES,ASSEMBLY_VIEW_KEY,
  DEFAULT_ASSEMBLY_VIEW,loadAssemblyViewSettings,
  parseAssemblyViewSettings,saveAssemblyViewSettings,toggleAssemblyLayer,
} from './assembly-view-settings';

describe('3D viewport visibility and shading preferences',()=>{
  it('defaults all independent layers to visible and shading enabled',()=>{
    expect(ASSEMBLY_LAYERS).toEqual(['footprints','components','wires','board','grid']);
    expect(DISPLAY_STYLES).toEqual([
      'shaded','unshaded','wireframe','transparent-edges',
    ]);
    expect(loadAssemblyViewSettings(()=>null)).toEqual(DEFAULT_ASSEMBLY_VIEW);
  });
  it('hiding footprints does not hide the components, wires, board or grid',()=>{
    const changed=toggleAssemblyLayer(DEFAULT_ASSEMBLY_VIEW,'footprints');
    expect(changed.visibility).toEqual({
      footprints:false,components:true,wires:true,board:true,grid:true,
    });
    expect(DEFAULT_ASSEMBLY_VIEW.visibility.footprints).toBe(true);
    expect(toggleAssemblyLayer(changed,'footprints').visibility.footprints).toBe(true);
  });
  it('each layer has its own visibility without altering any other layer',()=>{
    for(const layer of ASSEMBLY_LAYERS) {
      const view=toggleAssemblyLayer(DEFAULT_ASSEMBLY_VIEW,layer);
      expect(view.visibility[layer]).toBe(false);
      for(const other of ASSEMBLY_LAYERS)
        if(other!==layer) expect(view.visibility[other]).toBe(true);
    }
  });
  it('stores the selected style and hidden layers across app restarts',()=>{
    const saved={
      visibility:{...DEFAULT_ASSEMBLY_VIEW.visibility,components:false,grid:false},
      style:'transparent-edges' as const,
    };
    const store=new Map<string,string>();
    saveAssemblyViewSettings(saved,(key,value)=>store.set(key,value));
    expect(store.has(ASSEMBLY_VIEW_KEY)).toBe(true);
    expect(loadAssemblyViewSettings(key=>store.get(key)??null)).toEqual(saved);
  });
  it('handles malformed, partial and newer persisted settings safely',()=>{
    expect(loadAssemblyViewSettings(()=>'{invalid json')).toEqual(DEFAULT_ASSEMBLY_VIEW);
    expect(loadAssemblyViewSettings(()=>{throw new Error('blocked');})).toEqual(DEFAULT_ASSEMBLY_VIEW);
    const partial=parseAssemblyViewSettings({
      style:'wireframe',visibility:{footprints:false,wires:'wrong',extra:false},
    });
    expect(partial.style).toBe('wireframe');
    expect(partial.visibility).toEqual({
      footprints:false,components:true,wires:true,board:true,grid:true,
    });
    expect(parseAssemblyViewSettings({style:'unsupported',visibility:42}).style).toBe('shaded');
    expect(()=>saveAssemblyViewSettings(DEFAULT_ASSEMBLY_VIEW,()=>{
      throw new Error('blocked');
    })).not.toThrow();
  });
});
