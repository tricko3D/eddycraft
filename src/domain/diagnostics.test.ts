import {describe,expect,it} from 'vitest';
import {createDocument} from './document';
import {collectDiagnostics} from './diagnostics';

describe('assembly diagnostics',()=>{
  it('includes unresolved KiCad footprint and mapping failures',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'1',components:[],sheets:[],netCount:0,
      mappingWarnings:['Mapping not found'],
      missingFootprints:[{id:'Missing:Footprint',references:['U2'],reason:'Library unavailable',searched:[]}]};
    const issues=collectDiagnostics(doc);
    expect(issues.some(x=>x.severity==='error'&&x.source==='KiCad footprint')).toBe(true);
    expect(issues.some(x=>x.source==='KiCad mapping')).toBe(true);
  });
  it('reports placement rejects without mutating project',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'test',schematicPath:'test',cliVersion:'1',sheets:[],netCount:0,
      components:[{id:'x',reference:'U1',value:'Test',footprint:'Test:DIP',
        libraryId:'Test:DIP',sheetPath:'/',pins:{}}]};
    const issues=collectDiagnostics(doc,{},[{componentId:'x',reference:'U1',reason:'No valid holes'}]);
    expect(issues[0].message).toContain('U1');
    expect(doc.placements).toEqual([]);
  });
  it('reports missing model records and exposes a component target',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'1',sheets:[],netCount:0,
      components:[{id:'U1id',reference:'U1',value:'IC',footprint:'lib:ic',libraryId:'',sheetPath:'',pins:{}}]};
    const issues=collectDiagnostics(doc,{'lib:ic':{status:'failed',parts:[],errors:['bad file']}});
    expect(issues).toEqual([expect.objectContaining({
      severity:'warning',source:'3D model',componentId:'U1id',
    })]);
  });
  it('reports component footprint collisions as errors and clears after undo-style document updates',()=>{
    const doc=createDocument();
    const fp={id:'Test:DIP',boundsMm:[-1,-1,4.5,1] as [number,number,number,number],
      anchorPad:'1',graphics:[],models:[],
      pads:[{number:'1',kind:'thru_hole' as const,shape:'circle' as const,
        atMm:[0,0] as [number,number],rotationDeg:0,sizeMm:[1.5,1.5] as [number,number],
        drillMm:[.8,.8] as [number,number],layers:['*.Cu']}]};
    doc.kicad={sourcePath:'a',schematicPath:'a',cliVersion:'10',sheets:[],netCount:0,
      components:['A','B'].map(id=>({id,reference:id,value:'Part',
        footprint:'Test:DIP',libraryId:'Test:DIP',sheetPath:'/',pins:{}})),
      footprints:{'Test:DIP':fp}};
    const a={componentId:'A',anchorHole:{column:5,row:5},
      rotationQuarterTurns:0 as const,side:'top' as const};
    const b={...a,componentId:'B',anchorHole:{column:6,row:5}};
    doc.placements=[a,b];
    expect(collectDiagnostics(doc).some(issue=>
      issue.source==='Component collision'&&issue.severity==='error')).toBe(true);
    expect(collectDiagnostics({...doc,placements:[a]}).some(issue=>
      issue.source==='Component collision')).toBe(false);
  });
  it('does not retain stale overflow warnings after removing the staged placement',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'a',schematicPath:'a',cliVersion:'10',sheets:[],netCount:0,
      components:[{id:'X',reference:'X',value:'Part',footprint:'Test:X',
        libraryId:'Test:X',sheetPath:'/',pins:{}}]};
    doc.placements=[{componentId:'X',anchorHole:{column:0,row:0},
      rotationQuarterTurns:0,side:'top',freePositionMm:[500,0],stagedByPlaceAll:true}];
    const withStage=collectDiagnostics(doc);
    expect(withStage.some(issue=>issue.source==='Place All')).toBe(true);
    expect(collectDiagnostics({...doc,placements:[]}).some(issue=>
      issue.source==='Place All')).toBe(false);
  });

});
