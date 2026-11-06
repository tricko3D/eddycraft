import { useEffect, useRef, useState } from 'react';
import { Box, Check, ChevronDown, Eye, EyeOff, Layers3 } from 'lucide-react';
import {
  ASSEMBLY_LAYERS, DISPLAY_STYLES,
  type AssemblyLayer, type AssemblyDisplayStyle, type AssemblyViewSettings,
} from './assembly-view-settings';

const LABELS: Record<AssemblyLayer,string>={
  footprints:'Footprints',
  components:'Components',
  wires:'Wires',
  board:'Board',
  grid:'Grid',
};
const STYLES:Record<AssemblyDisplayStyle,{label:string;description:string}>={
  shaded:{label:'Shaded',description:'Materials and lighting'},
  unshaded:{label:'Unshaded',description:'Flat colors without lighting'},
  wireframe:{label:'Wireframe',description:'Show geometry as lines'},
  'transparent-edges':{
    label:'Transparent with edges',
    description:'See through parts with feature outlines',
  },
};

/** Compact SolidWorks-like assembly display controls in the tab strip. */
export function AssemblyViewControls({settings,onToggleLayer,onSetStyle}:{
  settings:AssemblyViewSettings;
  onToggleLayer:(layer:AssemblyLayer)=>void;
  onSetStyle:(style:AssemblyDisplayStyle)=>void;
}) {
  const [opened,setOpened]=useState<'visibility'|'style'|null>(null);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!opened) return;
    const onOutside=(event:PointerEvent)=>{
      if(event.target instanceof Node && !root.current?.contains(event.target))
        setOpened(null);
    };
    const onEscape=(event:KeyboardEvent)=>{
      if(event.key==='Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpened(null);
        root.current?.querySelector<HTMLButtonElement>(
          opened==='visibility'?'[data-view-control="visibility"]':'[data-view-control="style"]',
        )?.focus();
      }
    };
    window.addEventListener('pointerdown',onOutside,true);
    window.addEventListener('keydown',onEscape,true);
    return ()=>{
      window.removeEventListener('pointerdown',onOutside,true);
      window.removeEventListener('keydown',onEscape,true);
    };
  },[opened]);
  const allVisible=ASSEMBLY_LAYERS.every(layer=>settings.visibility[layer]);
  return <div className="assembly-view-controls" ref={root}>
    <div className="assembly-view-control">
      <button type="button" data-view-control="visibility"
        className={'assembly-view-trigger'+(opened==='visibility'?' open':'')}
        title="Show or hide 3D assembly layers" aria-label="Assembly visibility"
        aria-expanded={opened==='visibility'} aria-haspopup="menu"
        onClick={()=>setOpened(state=>state==='visibility'?null:'visibility')}>
        {allVisible?<Eye size={17}/>:<EyeOff size={17}/>}
        <ChevronDown size={11}/>
      </button>
      {opened==='visibility' && <div className="assembly-view-dropdown" role="menu"
        aria-label="Assembly layer visibility">
        <div className="assembly-view-menu-heading">Show / Hide</div>
        {ASSEMBLY_LAYERS.map(layer=><button type="button" role="menuitemcheckbox"
          aria-checked={settings.visibility[layer]} key={layer}
          onClick={()=>onToggleLayer(layer)}>
          <span className="assembly-view-check">
            {settings.visibility[layer] && <Check size={14}/>}
          </span>
          <span>{LABELS[layer]}</span>
        </button>)}
      </div>}
    </div>
    <div className="assembly-view-control">
      <button type="button" data-view-control="style"
        className={'assembly-view-trigger'+(opened==='style'?' open':'')}
        title={'3D display style: '+STYLES[settings.style].label}
        aria-label="Assembly display style" aria-expanded={opened==='style'}
        aria-haspopup="menu"
        onClick={()=>setOpened(state=>state==='style'?null:'style')}>
        <Box size={17}/><ChevronDown size={11}/>
      </button>
      {opened==='style' && <div className="assembly-view-dropdown assembly-view-styles"
        role="menu" aria-label="3D display style">
        <div className="assembly-view-menu-heading">Display Style</div>
        {DISPLAY_STYLES.map(style=><button type="button" role="menuitemradio"
          aria-checked={settings.style===style} key={style}
          onClick={()=>{
            onSetStyle(style);
            setOpened(null);
          }}>
          <span className="assembly-view-check">
            {settings.style===style && <Check size={14}/>}
          </span>
          <span className="assembly-view-style-label">
            <strong>{STYLES[style].label}</strong>
            <small>{STYLES[style].description}</small>
          </span>
        </button>)}
        <div className="assembly-view-menu-footnote">
          <Layers3 size={12}/> Feature edges omit most tessellation triangles
        </div>
      </div>}
    </div>
  </div>;
}
