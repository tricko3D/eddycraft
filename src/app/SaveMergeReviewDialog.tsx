import {ChevronLeft,ChevronRight,Merge,X} from 'lucide-react';
import {useEditor} from './store';

/** Compact review when accepting Wire edit mode, not a project-file save. */
export function SaveMergeReviewDialog({onConfirm,onCancel}:{
  onConfirm:()=>void;onCancel:()=>void;
}){
  const review=useEditor(state=>state.saveMergeReview);
  const setReview=useEditor(state=>state.setSaveMergeReview);
  if(!review||!review.vertices.length)return null;
  const total=review.vertices.length;
  const navigate=(direction:number)=>{
    setReview({...review,activeIndex:
      (review.activeIndex+direction+total)%total});
  };
  return <div style={{
    position:'fixed',inset:0,zIndex:9000,
    background:'rgba(12,20,32,.12)',pointerEvents:'auto',
  }}>
    <section role="dialog" aria-modal="true"
      aria-label="Review straight vertices before accepting Wire edit"
      style={{position:'absolute',top:84,right:24,width:276,maxWidth:'calc(100vw - 48px)',
        border:'1px solid #b9c5d5',borderRadius:10,
        boxShadow:'0 8px 24px #0c1c3230',
        background:'#fff',color:'#15253b',padding:12,
        fontFamily:'inherit',fontSize:13,display:'grid',gap:11}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
        <strong style={{fontSize:14}}>Merge {total} straight {total===1?'vertex':'vertices'}?</strong>
        <button type="button" aria-label="Return to Wire editing" title="Return to Wire editing"
          onClick={onCancel}
          style={{border:0,background:'transparent',padding:2,
            color:'#475569',cursor:'pointer'}}><X size={17}/></button>
      </div>
      <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:18}}>
        <button type="button" aria-label="Previous straight vertex"
          title="Previous vertex" onClick={()=>navigate(-1)}
          style={{cursor:'pointer',background:'#fff',border:'1px solid #bdc9d8',
            borderRadius:5,padding:5,display:'flex'}}>
          <ChevronLeft size={18}/>
        </button>
        <span style={{fontWeight:600,whiteSpace:'nowrap'}}>{review.activeIndex+1} / {total}</span>
        <button type="button" aria-label="Next straight vertex"
          title="Next vertex" onClick={()=>navigate(1)}
          style={{cursor:'pointer',background:'#fff',border:'1px solid #bdc9d8',
            borderRadius:5,padding:5,display:'flex'}}>
          <ChevronRight size={18}/>
        </button>
      </div>
      <div style={{display:'flex',gap:7,justifyContent:'flex-end'}}>
        <button type="button" onClick={onCancel}
          style={{cursor:'pointer',borderRadius:6,padding:'7px 11px',
            background:'#fff',color:'#34445e',border:'1px solid #c5d0dd'}}>
          Cancel
        </button>
        <button type="button" onClick={onConfirm}
          style={{cursor:'pointer',borderRadius:6,padding:'7px 11px',
            background:'#1c63d5',color:'#fff',border:'1px solid #1558c1',
            display:'flex',alignItems:'center',gap:5,fontWeight:600}}>
          <Merge size={14}/> Merge & Finish
        </button>
      </div>
    </section>
  </div>;
}
