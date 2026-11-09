import {useLayoutEffect,useRef} from 'react';
import type {ProjectDocument} from '../domain/document';
import type {OverlapCycle} from './overlap-cycler';
import type {CadSelection} from './selection-resolver';

function labelFor(selection:CadSelection,project:ProjectDocument):string {
  if(selection.kind==='component'){
    const component=project.kicad?.components.find(item=>item.id===selection.id);
    return component?component.reference+' · '+component.value:selection.id;
  }
  if(selection.kind==='wire'){
    const index=project.wires.findIndex(item=>item.id===selection.id);
    const label=index>=0?'Wire '+String(index+1).padStart(3,'0'):'Wire';
    return label+(selection.segmentIndex===undefined?'':', segment '+(selection.segmentIndex+1));
  }
  const {hole}=selection;
  return (hole.side==='bottom'?'Bottom':'Top')+' hole '+(hole.column+1)+', '+(hole.row+1);
}

/** Read-only information overlay. Wheel input immediately changes the real
 * selection in Workspace3D; this panel has no confirm or Escape behavior. */
export function OverlapPicker({state,project}:{state:OverlapCycle;project:ProjectDocument}) {
  const items=useRef<Array<HTMLDivElement|null>>([]);
  useLayoutEffect(()=>{
    items.current[state.index]?.scrollIntoView({block:'nearest'});
  },[state.index,state.candidates]);
  const width=224;
  const left=Math.max(8,Math.min(state.x+12,window.innerWidth-width-8));
  const top=Math.max(8,Math.min(state.y+12,window.innerHeight-
    (state.candidates.length*30+16)-8));
  return <div role="status" aria-label="Overlapping CAD selection"
    style={{position:'fixed',left,top,width,zIndex:120,pointerEvents:'none',
      borderRadius:7,background:'rgba(245,248,252,.97)',
      border:'1px solid #8999aa',boxShadow:'0 4px 17px rgba(0,0,0,.17)',
      padding:5,fontSize:12,color:'#233346',maxHeight:'55vh',overflowY:'auto'}}>
    {state.candidates.map((candidate,index)=>
      <div key={candidate.kind+':'+index} ref={element=>{items.current[index]=element;}}
        aria-current={index===state.index?'true':undefined}
        style={{height:29,display:'flex',alignItems:'center',padding:'0 8px',
          borderRadius:4,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',
          background:index===state.index?'#d8e7fc':'transparent',
          fontWeight:index===state.index?650:400}}>
        {labelFor(candidate,project)}
      </div>)}
  </div>;
}
