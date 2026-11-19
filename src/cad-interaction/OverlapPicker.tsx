import {useLayoutEffect,useRef,type RefObject} from 'react';
import {Cable,CircleArrowDown,CircleArrowUp,Cpu} from 'lucide-react';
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
    const wire=index>=0?project.wires[index]:undefined;
    const bridge=Boolean(wire?.solderBridgeStart);
    const name=bridge?'Solder bridge':'Wire';
    const label=index>=0?name+' '+String(index+1).padStart(3,'0'):name;
    return bridge||selection.segmentIndex===undefined?label:
      label+', segment '+(selection.segmentIndex+1);
  }
  const {hole}=selection;
  return (hole.side==='bottom'?'Bottom':'Top')+' hole '+(hole.column+1)+', '+(hole.row+1);
}

function CandidateIcon({selection}:{selection:CadSelection}) {
  if(selection.kind==='component')return <Cpu size={16} strokeWidth={1.9} aria-hidden/>;
  if(selection.kind==='wire')return <Cable size={16} strokeWidth={1.9} aria-hidden/>;
  if(selection.hole.side==='bottom')return <CircleArrowDown size={16}
    strokeWidth={1.9} aria-hidden/>;
  return <CircleArrowUp size={16} strokeWidth={1.9} aria-hidden/>;
}

/** An interactive but ephemeral suggestion list. Hovering (or clicking) an
 * item selects it immediately, no separate confirmation step. W and wheel
 * remain owned by the outer viewport controller, not this presentation.
 */
export function OverlapPicker({state,project,popupRef,onHover,onActivate}:{
  state:OverlapCycle;
  project:ProjectDocument;
  popupRef:RefObject<HTMLDivElement|null>;
  onHover:(index:number)=>void;
  onActivate:(index:number)=>void;
}) {
  const items=useRef<Array<HTMLButtonElement|null>>([]);
  useLayoutEffect(()=>{
    items.current[state.index]?.scrollIntoView({block:'nearest'});
  },[state.index,state.candidates]);
  const width=244;
  const menuHeight=Math.min(state.candidates.length*34+12,window.innerHeight*.55);
  const left=Math.max(8,Math.min(state.x+12,window.innerWidth-width-8));
  const top=Math.max(8,Math.min(state.y+12,window.innerHeight-menuHeight-8));

  return <div ref={popupRef} role="listbox" aria-label="Overlapping CAD selection" className="cad-overlap-picker"
    style={{position:'fixed',left,top,width,zIndex:120,pointerEvents:'auto',
      borderRadius:8,background:'var(--surface)',
      border:'1px solid var(--edge)',boxShadow:'0 5px 18px rgba(0,0,0,.2)',
      padding:5,fontSize:12,color:'var(--text)',maxHeight:'55vh',overflowY:'auto'}}>
    {state.candidates.map((candidate,index)=>{
      const active=index===state.index;
      const label=labelFor(candidate,project);
      return <button key={candidate.kind+':'+index} type="button" role="option" className="cad-overlap-option"
        ref={element=>{items.current[index]=element;}}
        aria-selected={active} title={label}
        onPointerEnter={()=>onHover(index)}
        onClick={event=>{
          event.stopPropagation();
          onActivate(index);
        }}
        style={{display:'flex',alignItems:'center',gap:9,width:'100%',height:33,
          padding:'0 9px',border:0,borderRadius:5,
          font:'inherit',textAlign:'left',appearance:'none',cursor:'pointer',
          background:active?'var(--surface-strong)':'transparent',
          color:active?'var(--accent-ink)':'var(--text)',fontWeight:active?650:400}}>
        <span style={{display:'flex',alignItems:'center',justifyContent:'center',
          width:18,flexShrink:0}}><CandidateIcon selection={candidate}/></span>
        <span style={{minWidth:0,flex:1,whiteSpace:'nowrap',overflow:'hidden',
          textOverflow:'ellipsis'}}>{label}</span>
      </button>;
    })}
  </div>;
}
