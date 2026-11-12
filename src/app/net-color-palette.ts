/** Preset insulation swatches. Custom choices persist across projects on this device. */
export const NET_COLOR_SWATCHES=[
  {name:'Black',hex:'#212121',darkText:false},
  {name:'Charcoal',hex:'#455a64',darkText:false},
  {name:'Gray',hex:'#9e9e9e',darkText:true},
  {name:'White',hex:'#ffffff',darkText:true},
  {name:'Red',hex:'#f44336',darkText:false},
  {name:'Crimson',hex:'#b71c1c',darkText:false},
  {name:'Pink',hex:'#ec407a',darkText:false},
  {name:'Orange',hex:'#ff9800',darkText:true},
  {name:'Amber',hex:'#ffc107',darkText:true},
  {name:'Yellow',hex:'#ffeb3b',darkText:true},
  {name:'Lime',hex:'#cddc39',darkText:true},
  {name:'Green',hex:'#4caf50',darkText:false},
  {name:'Forest',hex:'#2e7d32',darkText:false},
  {name:'Mint',hex:'#80cbc4',darkText:true},
  {name:'Teal',hex:'#009688',darkText:false},
  {name:'Cyan',hex:'#00bcd4',darkText:true},
  {name:'Sky',hex:'#03a9f4',darkText:false},
  {name:'Blue',hex:'#2196f3',darkText:false},
  {name:'Navy',hex:'#283593',darkText:false},
  {name:'Indigo',hex:'#3f51b5',darkText:false},
  {name:'Purple',hex:'#9c27b0',darkText:false},
  {name:'Violet',hex:'#673ab7',darkText:false},
  {name:'Brown',hex:'#795548',darkText:false},
  {name:'Copper',hex:'#bf7b38',darkText:false},
] as const;
const KEY='protocad.custom-net-swatches.v1';
export function loadCustomNetSwatches():string[]{
  try{
    const value:unknown=JSON.parse(localStorage.getItem(KEY)??'[]');
    return Array.isArray(value)?value.filter((v):v is string=>
      typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)).slice(0,32):[];
  }catch{return [];}
}
export function saveCustomNetSwatches(swatches:string[]){
  try{localStorage.setItem(KEY,JSON.stringify(swatches));}catch{/* restricted storage */}
}

/** A lock reserves the colour for one electrical net, not the net's selection UI. */
export function reservedColourOwner(
  project:Pick<import('../domain/document').ProjectDocument,
    'netColors'|'netColorLocks'>,
  hex:string,exceptNet?:string,
):string|null{
  const normalized=hex.toLowerCase();
  for(const [netId,locked] of Object.entries(project.netColorLocks??{})){
    if(!locked||netId===exceptNet)continue;
    if(project.netColors?.[netId]?.toLowerCase()===normalized)return netId;
  }
  return null;
}
