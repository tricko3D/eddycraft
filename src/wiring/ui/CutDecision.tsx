import {Scissors,X,Link2,Trash2} from 'lucide-react';
import {useEditor} from '../../app/store';
import {canResolveDoubleCut} from '../engine/cutting';

/** Cutting is the one intentional topology-choice popup. The physical
 * document remains untouched until one option commits exactly one revision. */
export function CutDecision() {
  const decision=useEditor(state=>state.wireCutDecision);
  const resolve=useEditor(state=>state.resolveWireCut);
  const cancel=useEditor(state=>state.cancelWireCut);
  const project=useEditor(state=>state.document);
  if(!decision)return null;
  const wire=project.wires.find(item=>item.id===decision.first.wireId);
  const cut={first:decision.first.segmentIndex,second:decision.second.segmentIndex,
    firstPoint:decision.first.point,secondPoint:decision.second.point,
    anchors:[decision.first.anchor,decision.second.anchor] as const};
  const availability=wire?{
    delete:canResolveDoubleCut(project,wire,{
      ...cut,anchors:[...cut.anchors]},'delete-middle'),
    connect:canResolveDoubleCut(project,wire,{
      ...cut,anchors:[...cut.anchors]},'connect-middle'),
  }:{delete:false,connect:false};
  const width=238,height=139;
  const left=Math.max(8,Math.min(decision.clientX+12,window.innerWidth-width-8));
  const top=Math.max(8,Math.min(decision.clientY+10,window.innerHeight-height-8));
  const buttonStyle={background:'#fff',border:'1px solid #d2dbe5',
    color:'#293d50',height:31,display:'flex',alignItems:'center',
    borderRadius:5,gap:8,padding:'0 9px',cursor:'pointer',width:'100%',
    textAlign:'left' as const,fontSize:12};
  return <div role="dialog" aria-label="Resolve two wire cuts"
    onPointerDown={event=>event.stopPropagation()}
    onClick={event=>event.stopPropagation()}
    style={{position:'fixed',left,top,zIndex:180,width,
      background:'#f8fafc',border:'1px solid #94a3b8',borderRadius:8,
      boxShadow:'0 6px 24px rgba(0,0,0,.25)',padding:7,color:'#253749'}}>
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',
      padding:'1px 3px 7px 5px',fontSize:12,fontWeight:700}}>
      <span style={{display:'flex',alignItems:'center',gap:6}}>
        <Scissors size={14}/>Resolve wire cuts
      </span>
      <button aria-label="Cancel cut" onClick={cancel}
        style={{border:0,background:'transparent',cursor:'pointer',
          padding:2,display:'flex'}}><X size={14}/></button>
    </div>
    <div style={{display:'grid',gap:5}}>
      <button style={{...buttonStyle,opacity:availability.delete?1:.45,
        cursor:availability.delete?'pointer':'not-allowed'}}
        disabled={!availability.delete} onClick={()=>resolve('delete-middle')}>
        <Trash2 size={15}/>Delete this wire
      </button>
      <button style={{...buttonStyle,opacity:availability.connect?1:.45,
        cursor:availability.connect?'pointer':'not-allowed'}}
        disabled={!availability.connect}
        title={!availability.connect?'Both holes must admit a collision-free physical connection':undefined}
        onClick={()=>resolve('connect-middle')}>
        <Link2 size={15}/>Connect both ends to board
      </button>
    </div>
  </div>;
}
