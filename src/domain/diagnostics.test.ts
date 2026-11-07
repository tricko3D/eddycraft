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
    const issues=collectDiagnostics(doc,{},[{componentId:'x',reference:'U1',reason:'No valid holes'}]);
    expect(issues[0].message).toContain('U1');
    expect(doc.placements).toEqual([]);
  });
  it('reports missing model records and exposes a component target',()=>{
    const doc=createDocument();
    doc.kicad={sourcePath:'x',schematicPath:'x',cliVersion:'1',sheets:[],netCount:0,
      components:[{id:'U1id',reference:'U1',value:'IC',footprint:'lib:ic',libraryId:'',sheetPath:'',pins:{}}]};
    const issues=collectDiagnostics(doc,{'lib:ic':{status:'failed',errors:['bad file']}});
    expect(issues).toEqual([expect.objectContaining({
      severity:'warning',source:'3D model',componentId:'U1id',
    })]);
  });
});
