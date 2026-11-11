import {describe,expect,it} from 'vitest';
import boardText from '../../benchmarks/botty-fisher/board.protocad?raw';
import type {ProjectDocument} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import {buildNativeRequest} from './native-autorouter';
import {DEFAULT_ROUTE_SETTINGS} from './routing-model';

describe('owner-supplied Botty Fisher benchmark input',()=>{
  it('accounts for the whole circuit, including the contact excluded from routing',()=>{
    const document=JSON.parse(boardText) as ProjectDocument;
    const before=JSON.stringify(document);
    const graph=analyzeElectrical(document);
    // This is a connectivity fixture. Empty obstacles are NOT evidence that
    // the real assembly is collision-free; model meshes are external assets.
    const {request,missingContacts}=buildNativeRequest(document,
      DEFAULT_ROUTE_SETTINGS,[],0);
    expect(document.wires).toHaveLength(0);
    expect(graph.airwires).toHaveLength(45);
    expect(request.nets).toHaveLength(25);
    const routable=request.nets.reduce((n,net)=>n+net.groups.length-1,0);
    expect(routable).toBe(44);
    expect(missingContacts).toEqual(['GND']);
    expect(graph.pins.filter(pin=>!pin.hole).map(pin=>({
      reference:pin.reference,pad:pin.padNumber,net:pin.netId,
    }))).toEqual([{reference:'C1',pad:'2',net:'GND'}]);
    expect(graph.faults.filter(fault=>fault.code==='unsoldered-pin')).toHaveLength(1);
    // Never silently move a part or invent a contact to improve the benchmark.
    expect(JSON.stringify(document)).toBe(before);
  });
});
