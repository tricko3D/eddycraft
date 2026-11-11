const KEY='protocad.kicad-auto-sync.v1';
export function loadKiCadAutoSync():boolean{
  try{return localStorage.getItem(KEY)!=='false';}catch{return true;}
}
export function saveKiCadAutoSync(value:boolean){
  try{localStorage.setItem(KEY,String(value));}catch{/* restricted storage */}
}
