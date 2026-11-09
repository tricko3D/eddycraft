import {useMemo} from 'react';
import {useEditor} from './store';
import {electricalForProject} from '../domain/electrical';
import {candidateSolderTaps as candidateWireJunctions,candidateHoleTaps as candidateWireHoleTaps} from '../wiring/engine/electrical';
import {displayKiCadNetName} from '../domain/kicad-nets';

function nameOfWire(index:number){return 'Wire '+String(index+1).padStart(3,'0');}

/** Physical wire properties derive membership from real attached pins,
 * not user-assigned KiCad net strings or visual conductor proximity. */
export function ElectricalInspector({wireId}:{wireId:string}){
  const project=useEditor(s=>s.document);
  const segment=useEditor(s=>s.selectedWireSegmentIndex);
  const insertBend=useEditor(s=>s.insertSelectedWireBend);
  const removeBend=useEditor(s=>s.removeSelectedWireBend);
  const reopen=useEditor(s=>s.reopenWireEnd);
  const addWireTap=useEditor(s=>s.addWireTap);
  const addWireHoleTap=useEditor(s=>s.addWireHoleTap);
  const removeJunction=useEditor(s=>s.removeJunction);
  const wire=project.wires.find(w=>w.id===wireId);
  const electrical=useMemo(()=>electricalForProject(project),[project]);
  const candidates=useMemo(()=>candidateWireJunctions(project,wireId),[project,wireId]);
  const candidateHoles=useMemo(()=>candidateWireHoleTaps(project,wireId),[project,wireId]);
  if(!wire)return null;
  const net=electrical.wireNets[wireId];
  const group=electrical.groups['wire:'+wireId];
  const connected=electrical.groupWires[group]??[];
  const joints=(project.junctions??[]).filter(j=>j.wireIds.includes(wireId));
  const pending=candidates.filter(candidate=>!joints.some(j=>
    j.kind==='solderedTap'&&j.wireIds.includes(candidate.otherWireId)&&
    Math.hypot(j.pointMm[0]-candidate.pointMm[0],
      j.pointMm[1]-candidate.pointMm[1],
      j.pointMm[2]-candidate.pointMm[2])<0.1));
  const activeSegment=segment!==null&&segment>=0&&segment<wire.points.length-1
    ?segment:null;
  return <>
    <section className="property-section">
      <div className="property-section-title phase5-static-heading">Electrical net</div>
      <div className="property-section-body">
        <div className="property-row"><span>Derived KiCad net</span>
          <span className="property-value">{net?displayKiCadNetName(net):'Unassigned'}</span>
        </div>
        <div className="property-row"><span>Connected wires</span>
          <span className="property-value">{connected.length}</span>
        </div>
        <p className="property-note">Net identity comes from actual attached component pins. Crossing conductors do not connect without intentional solder.</p>
      </div>
    </section>
    <section className="property-section">
      <div className="property-section-title phase5-static-heading">Segment editing</div>
      <div className="property-section-body">
        <p className="property-note">Hover for black/yellow construction stripes. Click a segment to edit it, Shift/Ctrl-click additional segments to move a group, or double-click to select the whole wire. Grab the arrows to move the selection, with soldered ends staying anchored.</p>
        <div className="phase5-actions">
          <button type="button" disabled={activeSegment===null}
            onClick={insertBend}>Insert bend</button>
          <button type="button" disabled={activeSegment===null||wire.points.length<3}
            onClick={removeBend}>Remove bend</button>
        </div>
        {wire.end.kind==='connected'&&<button type="button"
          className="phase5-tap-button" onClick={()=>reopen(wire.id)}>
          Reopen connected endpoint for retraction
        </button>}
      </div>
    </section>
    <section className="property-section">
      <div className="property-section-title phase5-static-heading">Solder taps</div>
      <div className="property-section-body">
        {joints.length===0&&<p className="property-note">No explicit taps.</p>}
        {joints.map(j=><div className="phase5-junction" key={j.id}>
          <span>{j.kind==='solderedTap'
            ?'Wire-to-wire solder':('Hole C'+(j.hole.column+1)+', R'+(j.hole.row+1))}</span>
          <button type="button" onClick={()=>removeJunction(j.id)}
            title="Remove explicit electrical joint">Remove</button>
        </div>)}
        {candidateHoles.length>0&&<div className="property-control-label">Unsoldered board-hole contacts</div>}
        {candidateHoles.map(({boardId,hole})=><button key={boardId+':'+hole.column+':'+hole.row}
          type="button" className="phase5-tap-button"
          onClick={()=>addWireHoleTap(wireId,boardId,hole)}>
          Solder to {boardId===project.boardInstances?.[0].id?'Board 1':
            (project.boardInstances?.find(b=>b.id===boardId)?.name??boardId)},
          C{hole.column+1}, R{hole.row+1}
        </button>)}
        {pending.length>0&&<div className="property-control-label">Unsoldered conductor crossings</div>}
        {pending.slice(0,8).map(candidate=>{
          const index=project.wires.findIndex(w=>w.id===candidate.otherWireId);
          return <button type="button" className="phase5-tap-button"
            key={candidate.otherWireId+candidate.pointMm.join(':')}
            onClick={()=>addWireTap(wireId,candidate.otherWireId,candidate.pointMm)}>
            Solder crossing with {nameOfWire(index)}
          </button>;
        })}
        {pending.length>8&&<p className="property-note">{pending.length-8} additional crossing(s).</p>}
      </div>
    </section>
  </>;
}
