import { useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Bounds, OrbitControls, useBounds } from '@react-three/drei';
import { Maximize2, RotateCcw, X } from 'lucide-react';
import * as THREE from 'three';
import type { KiCadComponent, PhysicalFootprint } from '../domain/document';
import { ComponentGeometry } from '../viewport/PhysicalComponent';
import { prioritizeFootprint, useModelAssets } from '../viewport/model-assets';
import {buildBacksideFootprintLegend} from '../domain/backside-footprint';
import {renderFootprintLegendCanvas} from '../viewport/BacksideFootprint';

function Fit({ revision }: { revision: number }) {
  const bounds = useBounds();
  // The view is isolated, and re-fits only when the model or user action changes.
  useEffect(() => { bounds.refresh().clip().fit(); }, [revision]);
  return null;
}
function ResetOrientation({ revision }: { revision: number }) {
  const { camera, controls } = useThree();
  useEffect(() => {
    camera.position.set(24, 18, 30);
    camera.up.set(0, 1, 0);
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (orbit) { orbit.target.set(0, 0, 0); orbit.update(); }
    else camera.lookAt(0, 0, 0);
  }, [camera, controls, revision]);
  return null;
}
function ModelScene({ footprint, state, showFootprint, revision, resetRevision,darkMode }: {
  footprint?: PhysicalFootprint;
  state?: ReturnType<typeof useModelAssets.getState>['records'][string];
  showFootprint: boolean;
  revision: number;
  resetRevision: number;
  darkMode:boolean;
}) {
  return (
    <>
      <color attach="background" args={[darkMode?'#2b2927':'#eef1f6']}/>
      <ambientLight intensity={1.65}/>
      <hemisphereLight args={['#ffffff','#8697aa',1.5]}/>
      <directionalLight position={[30,40,45]} intensity={2.0}/>
      <directionalLight position={[-30,15,-20]} intensity={0.85}/>
      <ResetOrientation revision={resetRevision}/>
      <Bounds key={revision} fit clip observe margin={1.5}>
        <ComponentGeometry footprint={footprint} record={state} showFootprint={showFootprint}/>
        <Fit revision={revision}/>
      </Bounds>
      <OrbitControls makeDefault enablePan enableRotate enableZoom minDistance={0.5} maxDistance={1000}/>
    </>
  );
}

interface MaterialInfo {
  name: string;
  color: string;
  roughness: number | null;
  metalness: number | null;
}
function availableMaterials(record: ReturnType<typeof useModelAssets.getState>['records'][string] | undefined) {
  const found = new Map<string, MaterialInfo>();
  for (const part of record?.parts ?? []) {
    part.scene.traverse(item => {
      if (!(item instanceof THREE.Mesh)) return;
      const all = Array.isArray(item.material) ? item.material : [item.material];
      for (const material of all) {
        if (!material) continue;
        const standard = material as THREE.MeshStandardMaterial;
        const name = material.name || material.type;
        const key = material.uuid;
        if (found.has(key)) continue;
        found.set(key, {
          name,
          color: standard.color ? '#' + standard.color.getHexString() : '#999999',
          roughness: typeof standard.roughness === 'number' ? standard.roughness : null,
          metalness: typeof standard.metalness === 'number' ? standard.metalness : null,
        });
      }
    });
  }
  return [...found.values()];
}

/** The exact same KiCad-derived legend texture that is placed on the board,
 * without the 3D model, materials or a fabricated bounding-box package. */
function FootprintPanel({component,footprint}:{
  component:KiCadComponent;footprint?:PhysicalFootprint;
}) {
  const [snapshot,setSnapshot]=useState<{url:string;source:string}|null>(null);
  useEffect(()=>{
    if(!footprint){setSnapshot(null);return;}
    const legend=buildBacksideFootprintLegend(footprint,component);
    if(legend.sourceLayer==='bounds'){setSnapshot(null);return;}
    try {
      setSnapshot({url:renderFootprintLegendCanvas(legend).toDataURL('image/png'),
        source:legend.sourceLayer});
    }catch{setSnapshot(null);}
  },[component,footprint]);
  return <section className="model-viewer-footprint-view" role="tabpanel"
    aria-label="Footprint only">
    {snapshot?<img src={snapshot.url}
      alt={`Imported KiCad ${snapshot.source} footprint of ${component.reference}, including pad and pin legends`}/>:
      <span>No imported KiCad footprint drawing available.</span>}
    <div className="model-viewer-footprint-caption">
      {snapshot?`Source: ${snapshot.source} · Same footprint artwork as the placed component`
        :'No source geometry available. Protobo will not invent a footprint outline.'}
    </div>
  </section>;
}

export function ModelPreviewModal({ component, footprint, onClose,initialTab='model',darkMode=false }: {
  component: KiCadComponent;
  footprint?: PhysicalFootprint;
  onClose: () => void;
  initialTab?: 'model'|'footprint';
  darkMode?:boolean;
}) {
  const record = useModelAssets(state => state.records[component.footprint]);
  const resolvedFootprint = footprint ?? record?.footprint;
  const [showFootprint, setShowFootprint] = useState(false);
  const [tab,setTab]=useState<'model'|'footprint'>(initialTab);
  const [revision, setRevision] = useState(0);
  const [resetRevision, setResetRevision] = useState(0);
  const materials = useMemo(() => availableMaterials(record), [record]);

  useEffect(() => { prioritizeFootprint(component.footprint); }, [component.footprint]);

  return (
    <div className="model-viewer-overlay" role="presentation" onPointerDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="model-viewer-dialog" role="dialog" aria-modal="true"
        aria-label={`3D model of ${component.reference}`}>
        <header className="model-viewer-header">
          <div>
            <strong>{component.reference} · {component.value || 'Component'}</strong>
            <small>{component.footprint || 'No KiCad footprint'}</small>
          </div>
          <button aria-label="Close model viewer" title="Close" onClick={onClose}><X size={18}/></button>
        </header>

        <div className="model-viewer-tabs" role="tablist" aria-label="Component inspection views">
          <button type="button" role="tab" aria-selected={tab==='model'}
            onClick={()=>setTab('model')}>3D Model</button>
          <button type="button" role="tab" aria-selected={tab==='footprint'}
            onClick={()=>setTab('footprint')}>Footprint</button>
        </div>
        {tab==='model'?<>
          <div className="model-viewer-canvas" role="tabpanel" aria-label="3D model">
            <Canvas camera={{ position: [24,18,30], fov: 42, near: 0.01, far: 200000 }}>
              <ModelScene darkMode={darkMode} footprint={resolvedFootprint} state={record} showFootprint={showFootprint}
                revision={revision + (record?.parts.length ?? 0) * 100}
                resetRevision={resetRevision}/>
            </Canvas>
            <div className="model-viewer-hint">
              {record?.status === 'preparing' ? 'Preparing model…'
                : record?.status === 'failed' ? 'Model unavailable, see diagnostics in Settings'
                : !record?.parts.length ? 'No prepared 3D model, showing footprint' : ''}
            </div>
          </div>
          <div className="model-viewer-controls">
            <label><input type="checkbox" checked={showFootprint}
              onChange={event => { setShowFootprint(event.target.checked); setRevision(i=>i+1); }}/>
              Show footprint and pads</label>
            <button onClick={() => setRevision(i => i+1)}><Maximize2 size={14}/> Fit view</button>
            <button onClick={() => {
              setResetRevision(i => i+1);
              setRevision(i => i+1);
            }}><RotateCcw size={14}/> Reset view</button>
          </div>
          <div className="model-viewer-materials">
            <strong>Materials ({materials.length})</strong>
            {materials.length === 0 ? <span>No 3D materials available.</span>
              : materials.map((m,i) => <div key={i} className="model-viewer-material">
                <span className="model-material-swatch" style={{ background:m.color }}/>
                <span>{m.name}</span>
                <small>{m.roughness !== null ? `Roughness ${m.roughness.toFixed(2)}` : ''}
                  {m.metalness !== null ? ` · Metal ${m.metalness.toFixed(2)}` : ''}</small>
              </div>)}
          </div>
        </>:<FootprintPanel component={component} footprint={resolvedFootprint}/>}

      </div>
    </div>
  );
}
