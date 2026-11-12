import {useEffect,useState} from 'react';
import {CircuitBoard,MousePointer2,Box,X,FolderOpen,RefreshCcw,Monitor,Sun,Moon} from 'lucide-react';
import {KiCadAssetSetup} from './KiCadAssetSetup';
import type {NavigationPreference} from './navigation-input';
import type {ThemePreference} from './theme-preferences';

type Page='display'|'navigation'|'kicad'|'models';
export function SettingsDialog({onClose,theme,onSetTheme,navigation,onSetNavigation,sourcePath,
  autoSync,onSetAutoSync,onLocateSource,onSyncKiCad,onCacheCleared,initialPage='navigation'}:{
  onClose:()=>void;theme:ThemePreference;onSetTheme:(value:ThemePreference)=>void;
  navigation:NavigationPreference;
  onSetNavigation:(value:NavigationPreference)=>void;
  sourcePath:string|null;autoSync:boolean;onSetAutoSync:(value:boolean)=>void;
  onLocateSource:()=>void;onSyncKiCad:()=>void;onCacheCleared:()=>void;
  initialPage?:Page;
}){
  const [page,setPage]=useState<Page>(initialPage);
  useEffect(()=>setPage(initialPage),[initialPage]);
  const names:Record<Page,string>={display:'Display',navigation:'Navigation',kicad:'KiCad',models:'3D Models'};
  return <div className="settings-modal-backdrop" role="presentation"
    onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header><h2 id="settings-title">Settings</h2>
        <button className="tiny-icon" title="Close settings" onClick={onClose}><X size={18}/></button>
      </header>
      <div className="settings-modal-body">
        <nav className="settings-navigation" aria-label="Settings categories">
          {(['display','navigation','kicad','models'] as const).map(item=>
            <button key={item} type="button" className={item===page?'active':''}
              onClick={()=>setPage(item)}>
              {item==='display'?<Monitor size={15}/>:item==='navigation'?<MousePointer2 size={15}/>: 
                item==='kicad'?<CircuitBoard size={15}/>:<Box size={15}/>}
              {names[item]}</button>)}
        </nav>
        <div className="settings-main">
          {page==='display'&&<section className="settings-section">
            <h3>Display</h3>
            <p className="settings-description">Choose how Protobo looks. System tracks your device appearance automatically.</p>
            <div className="theme-options" role="radiogroup" aria-label="Appearance">
              {(['system','light','dark'] as const).map(value=><label key={value}
                className={theme===value?'theme-option active':'theme-option'}>
                <input type="radio" name="appearance-theme" value={value}
                  checked={theme===value} onChange={()=>onSetTheme(value)}/>
                <span className="theme-option-icon">{value==='system'?<Monitor size={21}/>:
                  value==='light'?<Sun size={21}/>:<Moon size={21}/>}</span>
                <span className="theme-option-label">{value==='system'?'System':
                  value==='light'?'Light':'Dark'}</span>
              </label>)}
            </div>
            <p className="settings-description">This preference applies to the editor and is saved on this device, independently of your projects.</p>
          </section>}
          {page==='navigation'&&<section className="settings-section">
            <h3>Navigation</h3>
            <label>Input device</label>
            {(['auto','mouse','trackpad'] as const).map(value=>
              <label className="settings-radio" key={value}>
                <input type="radio" name="navigation-device" value={value}
                  checked={navigation===value} onChange={()=>onSetNavigation(value)}/>
                {value==='auto'?'Automatic':value==='mouse'?'Mouse':'Trackpad'}
              </label>)}
          </section>}
          {page==='kicad'&&<section className="settings-section">
            <h3>KiCad</h3>
            <label>Linked KiCad source</label>
            <div className="settings-path" title={sourcePath??'No KiCad source linked'}>
              {sourcePath??'No KiCad source linked'}
            </div>
            <div className="settings-actions">
              <button type="button" onClick={onLocateSource}>
                <FolderOpen size={14}/> Locate source…
              </button>
              <button type="button" onClick={onSyncKiCad} disabled={!sourcePath}>
                <RefreshCcw size={14}/> Sync KiCad
              </button>
            </div>
            <label className="settings-toggle">
              <input type="checkbox" checked={autoSync} onChange={e=>onSetAutoSync(e.target.checked)}/>
              Automatically check KiCad source changes
            </label>
          </section>}
          {page==='models'&&<KiCadAssetSetup embedded onClose={onClose}
            onCacheCleared={onCacheCleared}/>}
        </div>
      </div>
    </section>
  </div>;
}
