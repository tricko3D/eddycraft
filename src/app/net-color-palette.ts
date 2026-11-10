/** Familiar Material Design-style named colours for electrical net tracing.
 * The palette is intentionally finite; KiCad net IDs and stored overrides
 * remain unchanged when users select a swatch. */
export const NET_COLOR_SWATCHES=[
  {name:'Yellow',hex:'#ffeb3b',darkText:true},
  {name:'Green',hex:'#4caf50',darkText:false},
  {name:'Blue',hex:'#2196f3',darkText:false},
  {name:'White',hex:'#ffffff',darkText:true},
  {name:'Gray',hex:'#9e9e9e',darkText:true},
  {name:'Purple',hex:'#9c27b0',darkText:false},
  {name:'Black',hex:'#212121',darkText:false},
  {name:'Orange',hex:'#ff9800',darkText:true},
  {name:'Red',hex:'#f44336',darkText:false},
  {name:'Brown',hex:'#795548',darkText:false},
] as const;
