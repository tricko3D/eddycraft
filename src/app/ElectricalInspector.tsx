import {useMemo} from 'react';
import {useEditor} from './store';
import {electricalForProject} from '../domain/electrical';
import {displayKiCadNetName} from '../domain/kicad-nets';

/** Hole-based electrical connectivity is derived from physical endpoints.
 * Advanced free-wire solder taps are deliberately outside Phase 5. */
export function ElectricalInspector({wireId}:{wireId:string}){
  const project=useEditor(s=>s.document);
  const acknowledge=useEditor(s=>s.acknowledgeWireSourceMismatch);
  const wire=project.wires.find(w=>w.id===wireId);
  const electrical=useMemo(()=>electricalForProject(project),[project]);
  if(!wire)return null;
  const net=electrical.wireNets[wireId];
  const sourceMismatch=Boolean(project.sourceMismatchWireIds?.includes(wireId));
  const group=electrical.groups['wire:'+wireId];
  const connected=electrical.groupWires[group]??[];
  return <section className="property-section">
    <div className="property-section-title phase5-static-heading">Electrical net</div>
    <div className="property-section-body">
      <div className="property-row"><span>Derived KiCad net</span>
        <span className="property-value">{net?displayKiCadNetName(net):'Unassigned'}</span>
      </div>
      <div className="property-row"><span>Connected wires</span>
        <span className="property-value">{connected.length}</span>
      </div>
      {sourceMismatch&&<div className="wire-source-warning">
        <strong>KiCad connection changed</strong>
        <p>This physical wire was attached to a pin/net connection that changed
          in KiCad. Review its physical connections before clearing the warning.</p>
        <button type="button" onClick={()=>acknowledge(wireId)}>
          Mark wire reviewed
        </button>
      </div>}
      <p className="property-note">Connections are soldered at drilled holes.
        Start a branch from an occupied hole to extend the same electrical group.</p>
    </div>
  </section>;
}
