import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Check,ChevronDown} from 'lucide-react';

export interface CadOption {value:string;label:string;disabled?:boolean}
interface CadSelectProps {
  value:string;
  options:readonly CadOption[];
  onChange:(value:string)=>void;
  ariaLabel:string;
  className?:string;
  disabled?:boolean;
  placeholder?:string;
}

/** Shared non-native dropdown for desktop app and modal content.
 * Options use a single portal, so listboxes are not clipped by scrolling
 * sections or the containing dialog's overflow. Fully keyboard operable. */
export function CadSelect({value,options,onChange,ariaLabel,className='',
  disabled=false,placeholder='Select…'}:CadSelectProps) {
  const listId=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(0);
  const [rect,setRect]=useState<{top:number;left:number;width:number;maxHeight:number}|null>(null);
  const current=options.find(o=>o.value===value);
  function close(){setOpen(false);setRect(null);}
  function toggle(){
    if(disabled)return;
    if(open){close();return;}
    const bounds=trigger.current?.getBoundingClientRect();
    if(!bounds)return;
    const availableBelow=window.innerHeight-bounds.bottom-12;
    const maxHeight=Math.min(280,Math.max(120,options.length*34+8));
    const height=Math.min(maxHeight,options.length*34+8);
    const flip=availableBelow<height && bounds.top>availableBelow;
    setRect({left:Math.min(bounds.left,window.innerWidth-Math.max(160,bounds.width)-8),
      width:Math.max(bounds.width,160),
      top:flip?Math.max(8,bounds.top-height-5):bounds.bottom+5,
      maxHeight});
    const currentIndex=options.findIndex(o=>o.value===value&&!o.disabled);
    setActive(Math.max(0,currentIndex));
    setOpen(true);
  }
  function choose(option:CadOption){
    if(option.disabled)return;
    onChange(option.value);
    close();
    trigger.current?.focus();
  }
  useEffect(()=>{
    if(!open)return;
    function keyDown(event:KeyboardEvent){
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();
        close();trigger.current?.focus();return;}
      if(event.key==='Tab'){close();return;}
      if(event.key==='ArrowDown'||event.key==='ArrowUp'||event.key==='Home'||event.key==='End'){
        event.preventDefault();event.stopPropagation();
        const enabled=options.map((o,i)=>o.disabled?-1:i).filter(i=>i>=0);
        if(!enabled.length)return;
        const index=enabled.indexOf(active);
        const next=event.key==='Home'?enabled[0]:
          event.key==='End'?enabled[enabled.length-1]:
          enabled[(index+(event.key==='ArrowDown'?1:-1)+enabled.length)%enabled.length];
        setActive(next);
      }
      if(event.key==='Enter'||event.key===' '){
        event.preventDefault();event.stopPropagation();
        if(options[active])choose(options[active]);
      }
    }
    function outside(event:PointerEvent){
      const target=event.target as Node;
      if(!trigger.current?.contains(target)&&!list.current?.contains(target))close();
    }
    function dismissOnScroll(event:Event){
      if(list.current?.contains(event.target as Node))return;
      close();
    }
    document.addEventListener('keydown',keyDown,true);
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('resize',close);
    window.addEventListener('scroll',dismissOnScroll,true);
    return ()=>{
      document.removeEventListener('keydown',keyDown,true);
      document.removeEventListener('pointerdown',outside,true);
      window.removeEventListener('resize',close);
      window.removeEventListener('scroll',dismissOnScroll,true);
    };
  },[open,active,options,value]);
  useEffect(()=>{
    if(!open)return;
    list.current?.querySelector<HTMLElement>(`[data-option-index="${active}"]`)
      ?.scrollIntoView({block:'nearest'});
  },[open,active]);
  return <>
    <button type="button" ref={trigger}
      role="combobox" aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open?listId:undefined} aria-label={ariaLabel}
      className={`cad-select ${className}`} disabled={disabled}
      onClick={toggle}>
      <span>{current?.label??placeholder}</span>
      <ChevronDown size={14} className={open?'cad-select-chevron open':'cad-select-chevron'}/>
    </button>
    {open&&rect&&createPortal(
      <div ref={list} id={listId} role="listbox" aria-label={ariaLabel}
        className="cad-select-popover"
        style={{top:rect.top,left:Math.max(8,rect.left),width:rect.width,maxHeight:rect.maxHeight}}>
        {options.map((option,index)=>
          <button key={option.value} type="button" role="option"
            aria-selected={value===option.value} disabled={option.disabled}
            data-option-index={index}
            className={`cad-select-option ${index===active?'active':''}`}
            onPointerEnter={()=>setActive(index)}
            onClick={()=>choose(option)}>
            <span>{option.label}</span>
            {value===option.value&&<Check size={13}/>}
          </button>)}
      </div>,document.body)}
  </>;
}
