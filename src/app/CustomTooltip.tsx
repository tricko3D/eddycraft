import {useEffect,useState} from 'react';
import {Info} from 'lucide-react';

interface Tip { text:string; x:number; y:number }
/** Central replacement for native title hover popups. */
export function CustomTooltipLayer(){
  const [tip,setTip]=useState<Tip|null>(null);
  useEffect(()=>{
    const prepare=(root:ParentNode)=>{
      const nodes:Element[]=[];
      if(root instanceof Element && root.hasAttribute('title'))nodes.push(root);
      root.querySelectorAll?.('[title]').forEach(node=>nodes.push(node));
      for(const node of nodes){
        const value=node.getAttribute('title');
        if(value){node.setAttribute('data-custom-tooltip',value);node.removeAttribute('title');}
      }
    };
    prepare(document);
    const observer=new MutationObserver(mutations=>{
      for(const change of mutations){
        if(change.type==='attributes'&&change.target instanceof Element)prepare(change.target);
        if(change.type==='childList')change.addedNodes.forEach(node=>{
          if(node instanceof Element)prepare(node);
        });
      }
    });
    observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['title']});
    const find=(event:Event)=>event.target instanceof Element
      ?event.target.closest('[data-custom-tooltip]') as HTMLElement|null:null;
    const show=(event:Event)=>{
      const element=find(event),text=element?.dataset.customTooltip;
      if(!element||!text){setTip(null);return;}
      const rect=element.getBoundingClientRect();
      setTip({text,x:Math.max(18,Math.min(window.innerWidth-18,rect.left+rect.width/2)),
        y:rect.bottom+12<window.innerHeight-70?rect.bottom+9:Math.max(8,rect.top-58)});
    };
    const hide=()=>setTip(null);
    const pointerLeave=(event:Event)=>{
      const next=(event as PointerEvent).relatedTarget;
      if(next instanceof Node&&find(event)?.contains(next))return;
      hide();
    };
    document.addEventListener('pointerover',show,true);
    document.addEventListener('pointerout',pointerLeave,true);
    document.addEventListener('focusin',show,true);
    document.addEventListener('focusout',hide,true);
    document.addEventListener('keydown',hide,true);
    document.addEventListener('scroll',hide,true);
    return ()=>{
      observer.disconnect();
      document.removeEventListener('pointerover',show,true);
      document.removeEventListener('pointerout',pointerLeave,true);
      document.removeEventListener('focusin',show,true);
      document.removeEventListener('focusout',hide,true);
      document.removeEventListener('keydown',hide,true);
      document.removeEventListener('scroll',hide,true);
    };
  },[]);
  return tip?<div className="custom-tooltip" role="tooltip"
    style={{left:tip.x,top:tip.y}}>{tip.text}</div>:null;
}
export function InfoHint({text}:{text:string}){
  return <span className="cad-info-hint" tabIndex={0} role="img"
    aria-label={'Information: '+text} data-custom-tooltip={text}><Info size={12}/></span>;
}
