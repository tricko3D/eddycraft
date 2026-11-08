/** Per-device viewport display preferences, deliberately not embedded in the
 * KiCad/ProtoCad project document. Hidden objects remain part of the design. */
export type AssemblyLayer = 'footprintComponentSide'|'footprintSolderSide'|'components'|'wires'|'airwires'|'board'|'grid';
export type AssemblyDisplayStyle = 'shaded'|'unshaded'|'wireframe'|'transparent-edges';
export type AssemblyVisibility = Record<AssemblyLayer,boolean>;
export interface AssemblyViewSettings {
  visibility:AssemblyVisibility;
  style:AssemblyDisplayStyle;
}
export const ASSEMBLY_VIEW_KEY='protocad.assembly-view';
export const DEFAULT_ASSEMBLY_VIEW:AssemblyViewSettings={
  visibility:{
    footprintComponentSide:false,
    footprintSolderSide:true,
    components:true,
    wires:true,
    airwires:true,
    board:true,
    grid:true,
  },
  style:'shaded',
};
export const ASSEMBLY_LAYERS:readonly AssemblyLayer[]=[
  'footprintComponentSide','footprintSolderSide','components','wires','airwires','board','grid',
];
export const DISPLAY_STYLES:readonly AssemblyDisplayStyle[]=[
  'shaded','unshaded','wireframe','transparent-edges',
];

export function isAssemblyDisplayStyle(value:unknown):value is AssemblyDisplayStyle {
  return DISPLAY_STYLES.some(style=>style===value);
}

export function parseAssemblyViewSettings(value:unknown):AssemblyViewSettings {
  if(!value || typeof value!=='object' || Array.isArray(value))
    return {visibility:{...DEFAULT_ASSEMBLY_VIEW.visibility},style:'shaded'};
  const input=value as Record<string,unknown>;
  const rawVisibility=input.visibility && typeof input.visibility==='object'
    && !Array.isArray(input.visibility)
    ? input.visibility as Record<string,unknown>:{};
  const visibility={...DEFAULT_ASSEMBLY_VIEW.visibility};
  // Migrate the earlier single Footprints toggle to the solder-side view,
  // preserving the user's hidden state without turning on the new overlay.
  if(typeof rawVisibility.footprints==='boolean')
    visibility.footprintSolderSide=rawVisibility.footprints;
  for(const layer of ASSEMBLY_LAYERS) {
    if(typeof rawVisibility[layer]==='boolean') visibility[layer]=rawVisibility[layer];
  }
  return {
    visibility,
    style:isAssemblyDisplayStyle(input.style)?input.style:'shaded',
  };
}
export function loadAssemblyViewSettings(
  getItem:(key:string)=>string|null,
):AssemblyViewSettings {
  try {
    const raw=getItem(ASSEMBLY_VIEW_KEY);
    return raw?parseAssemblyViewSettings(JSON.parse(raw))
      :parseAssemblyViewSettings(null);
  } catch {
    return parseAssemblyViewSettings(null);
  }
}
export function saveAssemblyViewSettings(
  value:AssemblyViewSettings,
  setItem:(key:string,value:string)=>void,
):void {
  try {setItem(ASSEMBLY_VIEW_KEY,JSON.stringify(value));}
  catch { /* Tauri WebView can disable storage. Do not block rendering. */ }
}
export function toggleAssemblyLayer(
  view:AssemblyViewSettings,layer:AssemblyLayer,
):AssemblyViewSettings {
  const next=!view.visibility[layer];
  if(layer==='components' && !next) {
    // Footprint-only inspection must remain useful from either face of the
    // board, regardless of whether the mounted component is above or below.
    // Individual footprint toggles are still independent after this action.
    return {...view,visibility:{
      ...view.visibility,components:false,
      footprintComponentSide:true,footprintSolderSide:true,
    }};
  }
  return {...view,visibility:{...view.visibility,[layer]:next}};
}
