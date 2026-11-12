/** Neutral CAD viewport palettes. Geometry, materials and net colors are independent. */
export interface ViewportPalette {
  background: string;
  gridMajor: string;
  gridMinor: string;
}
export function viewportPalette(dark: boolean): ViewportPalette {
  return dark
    ? { background: '#2b2927', gridMajor: '#4f4c46', gridMinor: '#373530' }
    : { background: '#f1f3f6', gridMajor: '#d5d9e1', gridMinor: '#e0e4ea' };
}
