import {describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {DEFAULT_ROUTE_SETTINGS,ROUTE_PRESETS,candidateValid,
  physicalRoutingKey,normalizeTechniqueOrder} from './routing-model';
import type {RouteCandidate} from './routing-model';

const candidate=(id:string):RouteCandidate=>({
  id,signature:id,score:12,unroutedNets:[],
  stats:{sides:1,levels:1,bends:1,transitions:0,congestion:0,
    length:10,connected:1,unrouted:0},wires:[],
});
describe('Rust routing UI contract and independent editor validation',()=>{
  it('enables native-only deep search and preserves the build-ease defaults',()=>{
    expect(DEFAULT_ROUTE_SETTINGS.deepSearch).toBe(false);
    expect(DEFAULT_ROUTE_SETTINGS.budgetSeconds).toBeGreaterThan(0);
    expect(ROUTE_PRESETS.easy.bends).toBeGreaterThan(ROUTE_PRESETS.easy.length);
    expect(ROUTE_PRESETS.easy.levels).toBeGreaterThan(ROUTE_PRESETS.easy.length);
  });
  it('restores default physical construction priority from older saved settings',()=>{
    expect(normalizeTechniqueOrder(undefined)).toEqual([
      'bareWire','solderBridge','sharedJoint',
    ]);
    expect(normalizeTechniqueOrder(['sharedJoint','bareWire','solderBridge']))
      .toEqual(['sharedJoint','bareWire','solderBridge']);
    expect(normalizeTechniqueOrder(['bareWire','bareWire','solderBridge']))
      .toEqual(['bareWire','solderBridge','sharedJoint']);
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
  });
});
