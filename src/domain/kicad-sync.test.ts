import {describe,expect,it} from 'vitest';
import {createDocument,holePosition, type KiCadComponent, type KiCadImport, type PhysicalFootprint} from './document';
import {applyKiCadSource,compareKiCadSources} from './kicad-sync';

const part=(id:string,reference:string,footprint='Lib:Part'):KiCadComponent=>({
  id,reference,value:'10k',footprint,libraryId:'Device:R',
  sheetPath:'/main',pins:{'1':'GND','2':'VCC'},
});
const footprint=(padNumber='1'):PhysicalFootprint=>({
  id:'Lib:Part',anchorPad:padNumber,boundsMm:[0,0,5,5],
  pads:[{number:padNumber,kind:'thru_hole',shape:'circle',atMm:[0,0],
    rotationDeg:0,sizeMm:[1,1],drillMm:[.7,.7],layers:['*.Cu']}],
  graphics:[],models:[],
});
const source=(components:KiCadComponent[]=[part('uuid-1','R1')]):KiCadImport=>({
  sourcePath:'/my/project.kicad_pro',schematicPath:'/my/project.kicad_sch',
  cliVersion:'10.0',components,
  footprints:{'Lib:Part':footprint()},
  sheets:[{id:'main',name:'main',svg:'<svg/>',locations:[]}],netCount:2,
});
const assembly=()=>{
  const project=createDocument();
  project.kicad=source();
  return project;
};

describe('KiCad source comparison and safe physical merge',()=>{
  it('matches UUIDs, not references, after a reference rename',()=>{
    const project=assembly();
    const refreshed=source([part('uuid-1','R42')]);
    const diff=compareKiCadSources(project.kicad!,refreshed,project);
    expect(diff.conflicts).toEqual([]);
    expect(diff.changes.filter(c=>c.entity==='component')).toEqual([
      expect.objectContaining({kind:'modified',label:'R1 → R42'}),
    ]);
  });

  it('reports new and removed identities even if a new part reuses R1',()=>{
    const project=assembly();
    const refreshed=source([part('uuid-2','R1')]);
    const diff=compareKiCadSources(project.kicad!,refreshed,project);
    expect(diff.changes.filter(c=>c.entity==='component').map(c=>c.kind).sort())
      .toEqual(['added','removed']);
  });

  it('preserves untouched physical entities and produces one source change',()=>{
    const project=assembly();
    const refreshed=source([part('uuid-1','R1'),part('uuid-2','R2')]);
    const beforeWires=project.wires,beforeBoards=project.boardInstances;
    project.netColors={GND:'#111111'};
    project.componentBoardAssignments={'uuid-1':'board-primary'};
    const next=applyKiCadSource(project,refreshed);
    expect(next).not.toBe(project);
    expect(next.kicad).toBe(refreshed);
    expect(next.boardInstances).toBe(beforeBoards);
    expect(next.wires).toBe(beforeWires);
    expect(next.netColors).toBe(project.netColors);
    expect(next.componentBoardAssignments).toBe(project.componentBoardAssignments);
    expect(project.kicad?.components).toHaveLength(1);
  });

  it('flags a removed component when placed, without deleting the placement',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:1,row:1},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const refreshed=source([]);
    const diff=compareKiCadSources(project.kicad!,refreshed,project);
    expect(diff.conflicts).toEqual([expect.objectContaining({
      id:'component:uuid-1',kind:'removed',
    })]);
    expect(()=>applyKiCadSource(project,refreshed)).toThrow(/conflict/);
    expect(project.placements).toHaveLength(1);
  });

  it('also protects unplaced components with an explicit board assignment',()=>{
    const project=assembly();
    project.componentBoardAssignments={'uuid-1':'board-primary'};
    const diff=compareKiCadSources(project.kicad!,source([]),project);
    expect(diff.conflicts.map(c=>c.id)).toContain('component:uuid-1');
  });

  it('blocks footprint identity changes on placed components',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const refreshed=source([part('uuid-1','R1','New:Footprint')]);
    expect(compareKiCadSources(project.kicad!,refreshed,project).conflicts
      .map(c=>c.id)).toContain('component:uuid-1');
  });

  it('blocks footprint pad geometry changes for placed components',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const refreshed=source();
    refreshed.footprints!['Lib:Part']=footprint('2');
    expect(compareKiCadSources(project.kicad!,refreshed,project).conflicts
      .map(c=>c.id)).toContain('footprint:Lib:Part');
  });

  it('allows net reassignment, reports pad/net changes and preserves wiring',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const updated=part('uuid-1','R1');
    updated.pins={'1':'SIGNAL','2':'VCC'};
    const refreshed=source([updated]);
    const diff=compareKiCadSources(project.kicad!,refreshed,project);
    expect(diff.conflicts).toEqual([]);
    expect(diff.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({entity:'pad',label:'R1 pad 1'}),
      expect.objectContaining({entity:'net',label:'SIGNAL'}),
    ]));
    const next=applyKiCadSource(project,refreshed);
    expect(next.placements).toBe(project.placements);
    expect(next.wires).toBe(project.wires);
    expect(next.kicad!.components[0].pins['1']).toBe('SIGNAL');
  });

  it('compares schematic artwork and does not reapply identical snapshots',()=>{
    const project=assembly();
    expect(compareKiCadSources(project.kicad!,source(),project).changes).toEqual([]);
    expect(applyKiCadSource(project,source())).toBe(project);
    const modified=source();modified.sheets[0].svg='<svg id="new"/>';
    expect(compareKiCadSources(project.kicad!,modified,project).changes)
      .toContainEqual(expect.objectContaining({entity:'sheet',kind:'modified'}));
  });

  it('rejects another source and duplicate component identities',()=>{
    const project=assembly();
    const other=source();other.sourcePath='/other/project.kicad_pro';
    expect(compareKiCadSources(project.kicad!,other,project).conflicts)
      .toContainEqual(expect.objectContaining({id:'identity:source'}));
    const duplicate=source([part('same','R1'),part('same','R2')]);
    expect(compareKiCadSources(project.kicad!,duplicate,project).conflicts)
      .toContainEqual(expect.objectContaining({id:'identity:duplicate'}));
  });
  it('allows explicit unplacement, but never silently removes a placed component',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    project.componentBoardAssignments={'uuid-1':'board-primary'};
    const refreshed=source([]);
    const conflicts=compareKiCadSources(project.kicad!,refreshed,project).conflicts;
    expect(conflicts[0].affectedComponentIds).toEqual(['uuid-1']);
    expect(()=>applyKiCadSource(project,refreshed)).toThrow(/conflict/);
    const updated=applyKiCadSource(project,refreshed,['component:uuid-1']);
    expect(updated.kicad!.components).toHaveLength(0);
    expect(updated.placements).toEqual([]);
    expect(updated.componentBoardAssignments).toEqual({});
    expect(project.placements).toHaveLength(1);
    expect(project.componentBoardAssignments).toHaveProperty('uuid-1');
  });

  it('marks attached physical wires when a KiCad pad loses its net',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const [x,y,z]=holePosition(project.board,{column:2,row:2});
    project.wires=[{id:'wire-1',diameterMm:0.8,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:2}},
      points:[[x,y,z],[x+2.54,y,z]],end:{kind:'open'}}];
    const component=part('uuid-1','R1');
    component.pins={'1':'','2':'VCC'};
    const next=applyKiCadSource(project,source([component]));
    expect(next.wires).toBe(project.wires);
    expect(next.sourceMismatchWireIds).toContain('wire-1');
    expect(project.sourceMismatchWireIds).toBeUndefined();
  });

  it('refuses to resolve identity conflicts by unplacing unrelated parts',()=>{
    const project=assembly();
    const changed=source();changed.sourcePath='/other/source.kicad_pro';
    expect(()=>applyKiCadSource(project,changed,['identity:source'])).toThrow(/conflict/);
    expect(()=>applyKiCadSource(project,source(),['component:unknown']))
      .toThrow(/outdated/);
  });

  it('automatically clears the warning when KiCad restores the original net',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const [x,y,z]=holePosition(project.board,{column:2,row:2});
    project.wires=[{id:'wire-1',diameterMm:0.8,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:2}},
      points:[[x,y,z],[x+2.54,y,z]],end:{kind:'open'}}];
    // First KiCad edit deletes the pad-1 connection, without touching wires.
    const removed=part('uuid-1','R1');
    removed.pins={'1':'','2':'VCC'};
    const disconnected=applyKiCadSource(project,source([removed]));
    expect(disconnected.sourceMismatchWireIds).toEqual(['wire-1']);
    expect(disconnected.sourceMismatchContacts?.['wire-1']).toContain('uuid-1:1=GND');

    // Undo in KiCad and accept a second synchronization.
    const restored=applyKiCadSource(disconnected,source());
    expect(restored.wires).toBe(project.wires);
    expect(restored.sourceMismatchWireIds).toBeUndefined();
    expect(restored.sourceMismatchContacts).toBeUndefined();
    expect(restored.kicad!.components[0].pins['1']).toBe('GND');
  });

  it('keeps the original warning if KiCad reconnects to a different net',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const [x,y,z]=holePosition(project.board,{column:2,row:2});
    project.wires=[{id:'wire-1',diameterMm:0.8,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:2}},
      points:[[x,y,z],[x+2.54,y,z]],end:{kind:'open'}}];
    const changed=part('uuid-1','R1');
    changed.pins={'1':'','2':'VCC'};
    const disconnected=applyKiCadSource(project,source([changed]));
    const alternate=part('uuid-1','R1');
    alternate.pins={'1':'NEW_NET','2':'VCC'};
    const reassigned=applyKiCadSource(disconnected,source([alternate]));
    expect(reassigned.sourceMismatchWireIds).toEqual(['wire-1']);
    expect(reassigned.sourceMismatchContacts?.['wire-1']).toContain('uuid-1:1=GND');
  });

  it('clears earlier warnings for unaffected wires when the correct nets return',()=>{
    const project=assembly();
    project.placements=[{componentId:'uuid-1',anchorHole:{column:2,row:2},
      boardId:'board-primary',rotationQuarterTurns:0,side:'top'}];
    const [x,y,z]=holePosition(project.board,{column:2,row:2});
    project.wires=[{id:'wire-1',diameterMm:0.8,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:2}},
      points:[[x,y,z],[x+2.54,y,z]],end:{kind:'open'}}];
    const changed=part('uuid-1','R1');
    changed.pins={'1':'','2':'VCC'};
    const disconnected=applyKiCadSource(project,source([changed]));
    const otherChanges=source([changed]);
    otherChanges.sheets[0].svg='<svg id="new"/>';
    const stillDisconnected=applyKiCadSource(disconnected,otherChanges);
    expect(stillDisconnected.sourceMismatchWireIds).toEqual(['wire-1']);
    const restored=applyKiCadSource(stillDisconnected,source());
    expect(restored.sourceMismatchWireIds).toBeUndefined();
  });

});
