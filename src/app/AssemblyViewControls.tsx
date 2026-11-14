import { useEffect, useRef, useState } from 'react';
import { Box, Check, ChevronDown, Eye } from 'lucide-react';
import {
  ASSEMBLY_LAYERS, DISPLAY_STYLES,
  type AssemblyLayer, type AssemblyDisplayStyle, type AssemblyViewSettings,
} from './assembly-view-settings';

const LABELS: Record<AssemblyLayer,string>={
  footprintComponentSide:'Footprint component side',
  footprintSolderSide:'Footprint solder side',
  components:'Components',
  wires:'Wires',
  airwires:'Electrical airwires',
  board:'Board',
  copper:'Copper pads and edge fingers',
  solder:'Solder joints and fillets',
  grid:'Grid',
  holes:'Holes (physical / dot grid)',
};
const STYLES:Record<AssemblyDisplayStyle,string>={
  shaded:'Shaded',
  unshaded:'Unshaded',
  wireframe:'Wireframe',
  'transparent-edges':'See Through',
};

/** Compact SolidWorks-like assembly display controls in the tab strip. */
export function AssemblyViewControls({settings,onToggleLayer,onSetStyle,disabled=false}:{
  settings:AssemblyViewSettings;
  disabled?:boolean;
  onToggleLayer:(layer:AssemblyLayer)=>void;
  onSetStyle:(style:AssemblyDisplayStyle)=>void;
}) {
  const [opened,setOpened]=useState<'visibility'|'style'|null>(null);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(disabled) {setOpened(null);return;}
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
  },[opened,disabled]);
  return <div className="assembly-view-controls" ref={root}>
    <div className="assembly-view-control">
      <button type="button" disabled={disabled} data-view-control="visibility"
        className={'assembly-view-trigger'+(opened==='visibility'?' open':'')}
        title="Show or hide 3D circuit layers" aria-label="Circuit visibility"
        aria-expanded={!disabled && opened==='visibility'} aria-haspopup="menu"
        onClick={()=>setOpened(state=>state==='visibility'?null:'visibility')}>
        <Eye size={17}/>
        <ChevronDown size={11}/>
      </button>
      {!disabled && opened==='visibility' && <div className="assembly-view-dropdown" role="menu"
        aria-label="Circuit layer visibility">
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
      <button type="button" disabled={disabled} data-view-control="style"
        className={'assembly-view-trigger'+(opened==='style'?' open':'')}
        title={'3D display style: '+STYLES[settings.style]}
        aria-label="Circuit display style" aria-expanded={!disabled && opened==='style'}
        aria-haspopup="menu"
        onClick={()=>setOpened(state=>state==='style'?null:'style')}>
        <Box size={17}/><ChevronDown size={11}/>
      </button>
      {!disabled && opened==='style' && <div className="assembly-view-dropdown"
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
          <span>{STYLES[style]}</span>
        </button>)}
      </div>}
    </div>
  </div>;
}
