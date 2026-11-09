import {ChevronLeft,ChevronRight,Merge,X} from 'lucide-react';
import {useEditor} from './store';

/** Save-only review. The scene highlights every redundant point in red and
 * the focused point in blue. No document changes occur until confirmation. */
export function SaveMergeReviewDialog({onConfirm,onCancel}:{
  onConfirm:()=>void;onCancel:()=>void;
}){
  const review=useEditor(state=>state.saveMergeReview);
  const setReview=useEditor(state=>state.setSaveMergeReview);
  if(!review||!review.vertices.length)return null;
  const total=review.vertices.length;
  const current=review.vertices[review.activeIndex];
  const saving=Boolean(review.saving);
  const navigate=(direction:number)=>{
    if(saving)return;
    setReview({...review,activeIndex:
      (review.activeIndex+direction+total)%total});
  };
  return <div style={{
    position:'fixed',inset:0,zIndex:9000,
    background:'rgba(12,20,32,.17)',pointerEvents:'auto',
  }}>
    <section role="dialog" aria-modal="true" aria-busy={saving}
      aria-label="Review straight wire vertices before saving"
      style={{position:'absolute',top:84,right:24,width:345,maxWidth:'calc(100vw - 48px)',
        border:'1px solid #b9c5d5',borderRadius:12,
        boxShadow:'0 10px 35px #0c1c3250',
        background:'#fff',color:'#15253b',padding:16,
        fontFamily:'inherit',fontSize:13,display:'grid',gap:12}}>
      <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:10}}>
        <div>
          <strong style={{display:'block',fontSize:15}}>Review straight vertices</strong>
          <span style={{color:'#59697f',lineHeight:1.45}}>
            {total} {total===1?'vertex is':'vertices are'} on straight wire sections.
            Saving can merge them without changing the wire shape.
          </span>
        </div>
        <button type="button" title="Cancel save" aria-label="Cancel save"
          onClick={onCancel} disabled={saving}
          style={{border:0,background:'transparent',padding:2,
            color:'#475569',cursor:'pointer'}}><X size={19}/></button>
      </div>
      <div style={{display:'flex',gap:10,alignItems:'center',fontSize:12}}>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}>
          <span style={{display:'inline-block',width:10,height:10,
            borderRadius:2,background:'#38bdf8',boxShadow:'0 0 7px #38bdf8'}}/>
          Current
        </span>
        <span style={{display:'inline-flex',alignItems:'center',gap:5}}>
          <span style={{display:'inline-block',width:10,height:10,
            borderRadius:2,background:'#ff4364',boxShadow:'0 0 7px #ff4364'}}/>
          Other vertices
        </span>
      </div>
      <div style={{border:'1px solid #dce4ee',borderRadius:7,padding:'9px 10px',
        background:'#f5f8fc',display:'flex',alignItems:'center',
        justifyContent:'space-between',gap:8}}>
        <button type="button" aria-label="Previous straight vertex"
          title="Previous vertex" onClick={()=>navigate(-1)}
          disabled={saving}
          style={{cursor:'pointer',background:'#fff',border:'1px solid #bdc9d8',
            borderRadius:5,padding:6,display:'flex'}}>
          <ChevronLeft size={17}/>
        </button>
        <div style={{textAlign:'center',minWidth:0}}>
          <strong>{review.activeIndex+1} / {total}</strong>
          <div style={{color:'#566579',overflow:'hidden',textOverflow:'ellipsis',
            whiteSpace:'nowrap',fontSize:11}} title={current.wireId}>
            Wire {current.wireId.slice(0,8)} · Vertex {current.vertexIndex+1}
          </div>
        </div>
        <button type="button" aria-label="Next straight vertex"
          title="Next vertex" onClick={()=>navigate(1)}
          disabled={saving}
          style={{cursor:'pointer',background:'#fff',border:'1px solid #bdc9d8',
            borderRadius:5,padding:6,display:'flex'}}>
          <ChevronRight size={17}/>
        </button>
      </div>
      <div style={{color:'#59697f',fontSize:12,lineHeight:1.5}}>
        {saving?'Merging redundant points and writing the project…':
          'The blue cube is the vertex currently in view. Use the arrows to find the next one. Cancel keeps every vertex editable.'}
      </div>
      <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
        <button type="button" onClick={onCancel} disabled={saving}
          style={{cursor:'pointer',borderRadius:7,padding:'9px 12px',
            background:'#fff',color:'#34445e',border:'1px solid #c5d0dd'}}>
          Cancel
        </button>
        <button type="button" onClick={onConfirm} disabled={saving}
          style={{cursor:'pointer',borderRadius:7,padding:'9px 12px',
            background:'#1c63d5',color:'#fff',border:'1px solid #1558c1',
            display:'flex',alignItems:'center',gap:7,fontWeight:600}}>
          <Merge size={15}/> {saving?'Saving…':'Save & Merge All'}
        </button>
      </div>
    </section>
  </div>;
}
