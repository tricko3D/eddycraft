import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {Info} from 'lucide-react';

type Tip={text:string;x:number;y:number;above:boolean;arrowX:number};
const HOVER_DELAY_MS=750;
const MAX_WIDTH=296;

/** Labels appear by the pointer after a normal delay; explicit (i) help
 * opens under the icon immediately. Both use the same pointed CAD popup. */
export function CustomTooltipLayer(){
  const [tip,setTip]=useState<Tip|null>(null);
  const timer=useRef<number|null>(null);
  const current=useRef<HTMLElement|null>(null);
  const mouse=useRef({x:0,y:0});
  useEffect(()=>{
    const prepare=(root:ParentNode)=>{
      const nodes:Element[]=[];
      if(root instanceof Element&&root.hasAttribute('title'))nodes.push(root);
      root.querySelectorAll?.('[title]').forEach(node=>nodes.push(node));
      for(const node of nodes){
        const value=node.getAttribute('title');
        if(value){node.setAttribute('data-custom-tooltip',value);node.removeAttribute('title');}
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
      const info=element.dataset.tooltipImmediate==='true';
      const rect=element.getBoundingClientRect();
      const desiredWidth=Math.min(MAX_WIDTH,Math.max(66,text.length*5.6+24));
      const anchorX=info?rect.left+rect.width/2:mouse.current.x;
      const anchorY=info?rect.bottom:mouse.current.y;
      const desiredLeft=info?anchorX-desiredWidth/2:anchorX-12;
      const x=Math.max(12,Math.min(window.innerWidth-desiredWidth-12,desiredLeft));
      const above=anchorY+105>window.innerHeight&&anchorY>115;
      const y=info?(above?rect.top-10:rect.bottom+11):
        (above?anchorY-14:anchorY+21);
      const arrowX=Math.max(10,Math.min(desiredWidth-16,anchorX-x-5));
      setTip({text,x,y,above,arrowX});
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
      const e=event as PointerEvent;
      mouse.current={x:e.clientX,y:e.clientY};
      const element=owner(event.target);
      if(!element){hide();return;}
      show(element,element.dataset.tooltipImmediate==='true');
    };
    const pointerMove=(event:Event)=>{
      const e=event as PointerEvent;
      mouse.current={x:e.clientX,y:e.clientY};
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
    document.addEventListener('pointermove',pointerMove,true);
    document.addEventListener('pointerout',pointerOut,true);
    document.addEventListener('focusin',focusIn,true);
    document.addEventListener('focusout',hide,true);
    document.addEventListener('keydown',hide,true);
    document.addEventListener('scroll',hide,true);
    window.addEventListener('resize',hide);
    return ()=>{
      cancel();observer.disconnect();
      document.removeEventListener('pointerover',pointerOver,true);
      document.removeEventListener('pointermove',pointerMove,true);
      document.removeEventListener('pointerout',pointerOut,true);
      document.removeEventListener('focusin',focusIn,true);
      document.removeEventListener('focusout',hide,true);
      document.removeEventListener('keydown',hide,true);
      document.removeEventListener('scroll',hide,true);
      window.removeEventListener('resize',hide);
    };
  },[]);
  return tip?<div className={tip.above?'custom-tooltip above':'custom-tooltip'}
    role="tooltip" style={{left:tip.x,top:tip.y,
      '--tooltip-arrow-x':tip.arrowX+'px'} as CSSProperties}>{tip.text}</div>:null;
}
export function InfoHint({text}:{text:string}){
  return <span className="cad-info-hint" tabIndex={0} role="img"
    aria-label={'Information: '+text} data-custom-tooltip={text}
    data-tooltip-immediate="true"><Info size={12}/></span>;
}
