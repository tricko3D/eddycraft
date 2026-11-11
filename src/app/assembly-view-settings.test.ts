import {describe,expect,it} from 'vitest';
import {
  ASSEMBLY_LAYERS,DISPLAY_STYLES,ASSEMBLY_VIEW_KEY,
  DEFAULT_ASSEMBLY_VIEW,loadAssemblyViewSettings,
  parseAssemblyViewSettings,saveAssemblyViewSettings,toggleAssemblyLayer,
} from './assembly-view-settings';

describe('3D viewport visibility and shading preferences',()=>{
  it('defaults footprint solder side on and component side off, with shaded rendering',()=>{
    expect(ASSEMBLY_LAYERS).toEqual([
      'footprintComponentSide','footprintSolderSide','components','wires','airwires','board','copper','solder','grid','holes',
    ]);
    expect(DISPLAY_STYLES).toEqual([
      'shaded','unshaded','wireframe','transparent-edges',
    ]);
    expect(loadAssemblyViewSettings(()=>null)).toEqual(DEFAULT_ASSEMBLY_VIEW);
  });
  it('independently enables both footprint sides without changing other layers',()=>{
    expect(DEFAULT_ASSEMBLY_VIEW.visibility.footprintSolderSide).toBe(true);
    expect(DEFAULT_ASSEMBLY_VIEW.visibility.footprintComponentSide).toBe(false);
    const both=toggleAssemblyLayer(DEFAULT_ASSEMBLY_VIEW,'footprintComponentSide');
    expect(both.visibility).toEqual({
      footprintComponentSide:true,footprintSolderSide:true,
      components:true,wires:true,airwires:true,board:true,copper:true,solder:true,grid:true,holes:true,
    });
    const hiddenSolder=toggleAssemblyLayer(both,'footprintSolderSide');
    expect(hiddenSolder.visibility.footprintComponentSide).toBe(true);
    expect(hiddenSolder.visibility.footprintSolderSide).toBe(false);
    expect(DEFAULT_ASSEMBLY_VIEW.visibility.footprintSolderSide).toBe(true);
  });
  it('each layer has its own visibility without altering any other layer',()=>{
    for(const layer of ASSEMBLY_LAYERS) {
      const view=toggleAssemblyLayer(DEFAULT_ASSEMBLY_VIEW,layer);
      expect(view.visibility[layer]).toBe(!DEFAULT_ASSEMBLY_VIEW.visibility[layer]);
      for(const other of ASSEMBLY_LAYERS)
        if(other!==layer)
          expect(view.visibility[other]).toBe(DEFAULT_ASSEMBLY_VIEW.visibility[other]);
    }
  });
  it('can independently hide copper and solder without changing board or wiring visibility',()=>{
    const hideCopper=toggleAssemblyLayer(DEFAULT_ASSEMBLY_VIEW,'copper');
    expect(hideCopper.visibility.copper).toBe(false);
    expect(hideCopper.visibility.solder).toBe(true);
    expect(hideCopper.visibility.board).toBe(true);
    expect(hideCopper.visibility.wires).toBe(true);
    const hideSolder=toggleAssemblyLayer(hideCopper,'solder');
    expect(hideSolder.visibility.solder).toBe(false);
    expect(hideSolder.visibility.copper).toBe(false);
    expect(hideSolder.visibility.wires).toBe(true);
    expect(DEFAULT_ASSEMBLY_VIEW.visibility.copper).toBe(true);
  });
  it('loads saved settings predating copper and solder layers with both visible',()=>{
    const legacy=parseAssemblyViewSettings({
      visibility:{components:false,footprintSolderSide:true,board:true},
    });
    expect(legacy.visibility.components).toBe(false);
    expect(legacy.visibility.copper).toBe(true);
    expect(legacy.visibility.solder).toBe(true);
    expect(legacy.projection).toBe('perspective');
  });
  it('stores the selected style and hidden layers across app restarts',()=>{
    const saved={
      visibility:{...DEFAULT_ASSEMBLY_VIEW.visibility,components:false,grid:false},
      style:'transparent-edges' as const,
      projection:'orthographic' as const,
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
      style:'wireframe',visibility:{footprintSolderSide:false,wires:'wrong',extra:false},
    });
    expect(partial.style).toBe('wireframe');
    expect(partial.projection).toBe('perspective');
    expect(partial.visibility).toEqual({
      footprintComponentSide:false,footprintSolderSide:false,
      components:true,wires:true,airwires:true,board:true,copper:true,solder:true,grid:true,holes:true,
    });
    expect(parseAssemblyViewSettings({
      style:'shaded',visibility:{footprints:false},
    }).visibility).toEqual({
      footprintComponentSide:false,footprintSolderSide:false,
      components:true,wires:true,airwires:true,board:true,copper:true,solder:true,grid:true,holes:true,
    });
    // The old single Footprints preference migrates onto the solder side.
    const migrated=parseAssemblyViewSettings({
      visibility:{footprints:true,footprintComponentSide:true},
    });
    expect(migrated.visibility.footprintSolderSide).toBe(true);
    expect(migrated.visibility.footprintComponentSide).toBe(true);
    expect(parseAssemblyViewSettings({style:'unsupported',visibility:42}).style).toBe('shaded');
    expect(parseAssemblyViewSettings({projection:'orthographic'}).projection).toBe('orthographic');
    expect(parseAssemblyViewSettings({projection:'wrong'}).projection).toBe('perspective');
    expect(()=>saveAssemblyViewSettings(DEFAULT_ASSEMBLY_VIEW,()=>{
      throw new Error('blocked');
    })).not.toThrow();
  });
});
