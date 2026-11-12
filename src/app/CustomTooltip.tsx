import {useEffect,useRef,useState} from 'react';
import {Info} from 'lucide-react';

interface Tip { text:string;x:number;y:number;above:boolean }
const HOVER_DELAY_MS=750;

/** Passive labels require a deliberate hover; explicit (i) hints open immediately. */
export function CustomTooltipLayer(){
  const [tip,setTip]=useState<Tip|null>(null);
  const timer=useRef<number|null>(null);
  const current=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    const prepare=(root:ParentNode)=>{
      const nodes:Element[]=[];
      if(root instanceof Element&&root.hasAttribute('title'))nodes.push(root);
      root.querySelectorAll?.('[title]').forEach(node=>nodes.push(node));
      for(const element of nodes){
        const value=element.getAttribute('title');
        if(value){element.setAttribute('data-custom-tooltip',value);element.removeAttribute('title');}
      }
    };
    prepare(document);
    const observer=new MutationObserver(changes=>{
      for(const change of changes){
        if(change.type==='attributes'&&change.target instanceof Element)prepare(change.target);
        if(change.type==='childList')change.addedNodes.forEach(node=>{
          if(node instanceof Element)prepare(node);
        });
      }
    });
    observer.observe(document.documentElement,{
      subtree:true,childList:true,attributes:true,attributeFilter:['title'],
    });

    const owner=(node:EventTarget|null)=>
      node instanceof Element?node.closest<HTMLElement>('[data-custom-tooltip]'):null;
    const cancel=()=>{
      if(timer.current!==null){window.clearTimeout(timer.current);timer.current=null;}
    };
    const hide=()=>{cancel();current.current=null;setTip(null);};
    const position=(element:HTMLElement)=>{
      const text=element.dataset.customTooltip?.trim();
      if(!text||!element.isConnected)return;
      const rect=element.getBoundingClientRect();
      const halfWidth=Math.min(148,Math.max(12,(window.innerWidth-24)/2));
      const x=Math.max(halfWidth+12,Math.min(window.innerWidth-halfWidth-12,
        rect.left+rect.width/2));
      const above=rect.bottom+110>window.innerHeight&&rect.top>115;
      setTip({text,x,y:above?rect.top-9:rect.bottom+9,above});
    };
    const show=(element:HTMLElement,immediate:boolean)=>{
      if(current.current===element)return;
      cancel();current.current=element;setTip(null);
      if(immediate)position(element);
      else timer.current=window.setTimeout(()=>{
        timer.current=null;
        if(current.current===element)position(element);
      },HOVER_DELAY_MS);
    };
    const pointerOver=(event:Event)=>{
      const element=owner(event.target);
      if(!element){hide();return;}
      show(element,element.dataset.tooltipImmediate==='true');
    };
    const pointerOut=(event:Event)=>{
      const from=owner(event.target);
      const to=owner((event as PointerEvent).relatedTarget);
      if(from&&from!==to&&current.current===from)hide();
    };
    const focusIn=(event:Event)=>{
      const element=owner(event.target);
      if(element)show(element,true);
    };
    document.addEventListener('pointerover',pointerOver,true);
    document.addEventListener('pointerout',pointerOut,true);
    document.addEventListener('focusin',focusIn,true);
    document.addEventListener('focusout',hide,true);
    document.addEventListener('keydown',hide,true);
    document.addEventListener('scroll',hide,true);
    window.addEventListener('resize',hide);
    return ()=>{
      cancel();observer.disconnect();
      document.removeEventListener('pointerover',pointerOver,true);
      document.removeEventListener('pointerout',pointerOut,true);
      document.removeEventListener('focusin',focusIn,true);
      document.removeEventListener('focusout',hide,true);
      document.removeEventListener('keydown',hide,true);
      document.removeEventListener('scroll',hide,true);
      window.removeEventListener('resize',hide);
    };
  },[]);
  return tip?<div className={tip.above?'custom-tooltip above':'custom-tooltip'}
    role="tooltip" style={{left:tip.x,top:tip.y}}>{tip.text}</div>:null;
}

export function InfoHint({text}:{text:string}){
  return <span className="cad-info-hint" tabIndex={0} role="img"
    aria-label={'Information: '+text} data-custom-tooltip={text}
    data-tooltip-immediate="true"><Info size={12}/></span>;
}
