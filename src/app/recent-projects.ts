/** Saved project paths only, local to the user's device. */
export interface RecentProject {path:string;name:string;openedAt:number}
const KEY='eddycraft.recent-projects.v1';
export function loadRecentProjects():RecentProject[]{
  try{
    const value:unknown=JSON.parse(localStorage.getItem(KEY)??'[]');
    if(!Array.isArray(value))return [];
    return value.filter((item):item is RecentProject=>{
      if(!item||typeof item!=='object')return false;
      const row=item as Record<string,unknown>;
      return typeof row.path==='string'&&typeof row.name==='string'&&typeof row.openedAt==='number';
    }).sort((a,b)=>b.openedAt-a.openedAt).slice(0,24);
  }catch{return [];}
}
export function recordRecentProject(path:string,name:string):void{
  try{
    const items=loadRecentProjects().filter(item=>item.path!==path);
    localStorage.setItem(KEY,JSON.stringify([{path,name,openedAt:Date.now()},...items].slice(0,24)));
    window.dispatchEvent(new Event('eddycraft:recent-projects-changed'));
  }catch{/* storage may be restricted */}
}
export function forgetRecentProject(path:string):void{
  try{
    localStorage.setItem(KEY,JSON.stringify(loadRecentProjects().filter(entry=>entry.path!==path)));
    window.dispatchEvent(new Event('eddycraft:recent-projects-changed'));
  }catch{/* storage may be restricted */}
}
