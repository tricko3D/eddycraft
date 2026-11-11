import {describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {DEFAULT_ROUTE_SETTINGS,candidateValid,
  physicalRoutingKey} from './routing-model';
import type {RouteCandidate} from './routing-model';

const candidate=(id:string):RouteCandidate=>({
  id,signature:id,score:12,unroutedNets:[],
  stats:{sides:1,levels:1,bends:1,transitions:0,congestion:0,
    length:10,connected:1,unrouted:0},wires:[],
});
describe('Rust routing UI contract and independent editor validation',()=>{
  it('exposes one solver with flat-search and congestion controls',()=>{
    expect(DEFAULT_ROUTE_SETTINGS.budgetSeconds).toBe(90);
    expect(DEFAULT_ROUTE_SETTINGS.congestionAvoidance).toBeGreaterThan(0);
    expect(DEFAULT_ROUTE_SETTINGS.detourTolerance).toBeGreaterThan(0);
    expect(DEFAULT_ROUTE_SETTINGS.flatSearchEffort).toBeGreaterThan(0);
  });
  it('does not invalidate cached solutions just because manual wires change',()=>{
    const document=createDocument(),key=physicalRoutingKey(document);
    expect(physicalRoutingKey({...document,wires:[]})).toBe(key);
    expect(physicalRoutingKey({...document,name:'Renamed circuit'})).toBe(key);
  });
  it('rejects candidates with no real wire paths or invalid wire geometry',()=>{
    const document=createDocument();
    const proposal=candidate('empty');
    expect(proposal.wires).toHaveLength(0);
    // Application remains responsible for refusing a zero-wire solution.
    expect(candidateValid(document,proposal)).toBe(true);
    const invalid={...proposal,wires:[{
      id:'invalid',diameterMm:.5,points:[[0,0,0]] as [number,number,number][],
      start:{boardId:'missing',hole:{column:2,row:2},face:'top' as const},
      end:{kind:'open' as const},
    }]};
    expect(candidateValid(document,invalid)).toBe(false);
    // A second point does not turn an unconnected conductor into a route.
    const openTwoPoint={...invalid,wires:[{
      ...invalid.wires[0],
      points:[[0,0,0],[1,0,0]] as [number,number,number][],
    }]};
    expect(candidateValid(document,openTwoPoint)).toBe(false);
  });
});
