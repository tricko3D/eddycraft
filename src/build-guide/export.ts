import {isTauri,invoke} from '@tauri-apps/api/core';
import {save} from '@tauri-apps/plugin-dialog';
import type {ProjectDocument} from '../domain/document';
import {placementPdf} from '../domain/build-guide/pdf';
export async function exportPlacementPdf(project:ProjectDocument):Promise<boolean>{
  const bytes=placementPdf(project),name=`${project.name.replace(/[^a-zA-Z0-9_-]/g,'_')}-placement-1to1.pdf`;
  if(isTauri()){
    const path=await save({title:'Export 1:1 placement PDF',defaultPath:name,filters:[{name:'PDF',extensions:['pdf']}]});
    if(!path)return false;
    await invoke('save_build_guide_pdf',{path,bytes:Array.from(bytes)});
  }else{
    const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:'application/pdf'}));
    const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return true;
}
