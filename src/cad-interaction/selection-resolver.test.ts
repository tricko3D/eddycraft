import {describe,expect,it} from 'vitest';
import {wireEndpointAtHit} from './wire-endpoint-hit';
import {cadCandidates,sortCadIntersections,selectionForIntersection,
  type CadObject,type CadIntersection} from './selection-resolver';
function node(cadPick?:unknown,parent?:CadObject):CadObject {
  return {userData:cadPick?{cadPick}:{},parent};
}
function hit(distance:number,object:CadObject,instanceId?:number):CadIntersection {
  return {distance,object,...(instanceId===undefined?{}:{instanceId})};
}
describe('wire endpoint surface selection',()=>{
  const points:[number,number,number][]=[
    [0,-1.66,0],[0,-3.66,0],[2.54,-3.66,0],[2.54,-1.66,0],
  ];
  it('chooses the start and end under their visible terminal leads',()=>{
    expect(wireEndpointAtHit(points,[.2,-1.9,0])).toBe(0);
    expect(wireEndpointAtHit(points,[2.4,-1.8,0])).toBe(3);
  });
  it('preserves segment selection away from terminal leads',()=>{
    expect(wireEndpointAtHit(points,[1.27,-3.66,0])).toBeNull();
    expect(wireEndpointAtHit(points,[5,-1.66,0])).toBeNull();
  });
});

describe('Phase 5.33 semantic viewport picking',()=>{
  it('returns the visually foremost component instead of hidden pads',()=>{
    const component=node({kind:'component',id:'U1'});
    const wire=node({kind:'wire',id:'w',segmentIndex:2});
    const hole=node({kind:'hole',boardId:'b',columns:20,face:'bottom'});
    const candidates=cadCandidates([hit(.5,component),hit(2,wire),
      hit(3,hole,41)]);
    expect(candidates).toEqual([{kind:'component',id:'U1'}]);
  });
  it('deduplicates footprint and 3D body hits using the same parent identity',()=>{
    const component=node({kind:'component',id:'J1'});
    expect(cadCandidates([hit(1,node(undefined,component)),
      hit(1.5,node(undefined,component))])).toEqual([{kind:'component',id:'J1'}]);
  });
  it('retains both physical faces for the same drilled hole',()=>{
    const top=node({kind:'hole',boardId:'b',columns:10,face:'top'});
    const bottom=node({kind:'hole',boardId:'b',columns:10,face:'bottom'});
    expect(cadCandidates([hit(1,bottom,13),hit(1,top,13)])).toHaveLength(2);
  });
  it('ignores substrate/decoration, invalid instancing and gizmo overlays',()=>{
    expect(selectionForIntersection(hit(1,node(),2))).toBeNull();
    const mesh=node({kind:'hole',boardId:'b',columns:2,face:'top'});
    expect(cadCandidates([hit(1,mesh)])).toEqual([]);
    const gizmo={userData:{editorPickPriority:100}};
    expect(cadCandidates([hit(1,mesh,1),hit(2,gizmo)])).toEqual([]);
    expect(sortCadIntersections([hit(1,mesh,1),hit(2,gizmo)])[0].object).toBe(gizmo);
  });
  it('prioritizes bend vertices over their own edge and board pads in wire mode',()=>{
    const vertex=node({kind:'wire',id:'w',vertexIndex:2});
    const edge=node({kind:'wire',id:'w',segmentIndex:1});
    const hole=node({kind:'hole',boardId:'b',columns:20,face:'top'});
    expect(cadCandidates([
      hit(1.12,edge),hit(1.08,vertex),hit(1.18,hole,42),
    ],true,'w')).toEqual([
      {kind:'wire',id:'w',vertexIndex:2},
      {kind:'wire',id:'w',segmentIndex:1},
      {kind:'hole',hole:{boardId:'b',column:2,row:2,side:'top'}},
    ]);
  });
  it('selects a visible wire endpoint ahead of its segment and drilled pad in Select mode',()=>{
    const endpoint=node({kind:'wire',id:'w',vertexIndex:0,endpoint:true});
    const span=node({kind:'wire',id:'w',segmentIndex:0});
    const hole=node({kind:'hole',boardId:'board-primary',columns:10,face:'bottom'});
    expect(cadCandidates([hit(1.2,endpoint),hit(1,span),hit(1.1,hole,22)]))
      .toEqual([
        {kind:'wire',id:'w',vertexIndex:0},
        {kind:'wire',id:'w',segmentIndex:0},
        {kind:'hole',hole:{boardId:'board-primary',column:2,row:2,side:'bottom'}},
      ]);
  });
  it('does not favor wire ends hidden behind the foreground component',()=>{
    const endpoint=node({kind:'wire',id:'w',vertexIndex:1,endpoint:true});
    const component=node({kind:'component',id:'U3'});
    expect(cadCandidates([hit(1,component),hit(2,endpoint)]))
      .toEqual([{kind:'component',id:'U3'}]);
  });
  it('discards deep layers but keeps an adjacent target on the front surface',()=>{
    const near=node({kind:'wire',id:'front',segmentIndex:0});
    const adjacent=node({kind:'wire',id:'close',segmentIndex:1});
    const far=node({kind:'wire',id:'back',segmentIndex:1});
    expect(cadCandidates([hit(8,far),hit(2,near),hit(2.3,adjacent)],true))
      .toEqual([
        {kind:'wire',id:'front',segmentIndex:0},
        {kind:'wire',id:'close',segmentIndex:1},
      ]);
  });
  it('treats the nearest rendered but nonselectable component as an occluder',()=>{
    const body=node(undefined,{userData:{cadOccluder:true}});
    const wire=node({kind:'wire',id:'hidden',segmentIndex:0});
    expect(cadCandidates([hit(1,body),hit(3,wire)],true,'hidden'))
      .toEqual([]);
  });
  it('passes through both dedicated HUD controls via parent priority groups',()=>{
    const hud={userData:{editorPickPriority:150}};
    const normal=node(undefined,hud);
    const axis=node(undefined,hud);
    const worldWire=node({kind:'wire',id:'below',segmentIndex:0});
    expect(cadCandidates([hit(.1,normal),hit(1,worldWire)])).toEqual([]);
    expect(cadCandidates([hit(.1,axis),hit(1,worldWire)])).toEqual([]);
    expect(sortCadIntersections([hit(1,worldWire),hit(.1,axis)])[0].object)
      .toBe(axis);
  });
  it('keeps a stable ordering across intersecting depth tolerances',()=>{
    const hole=node({kind:'hole',boardId:'b',columns:10,face:'top'});
    const edge=node({kind:'wire',id:'w',segmentIndex:0});
    const vertex=node({kind:'wire',id:'w',vertexIndex:1});
    const hits=[hit(2,hole,11),hit(2.3,edge),hit(2.5,vertex)];
    const order=(list:ReturnType<typeof hit>[])=>sortCadIntersections(
      list,true,'w').map(item=>item.object);
    expect(order(hits)).toEqual(order([...hits].reverse()));
    expect(order(hits)[0]).toBe(edge);
  });
  it('never selects a wire hidden significantly behind a foreground component',()=>{
    const component=node({kind:'component',id:'U2'});
    const wire=node({kind:'wire',id:'w',segmentIndex:0});
    expect(cadCandidates([hit(2,component),hit(4.5,wire)],true,'w'))
      .toEqual([{kind:'component',id:'U2'}]);
  });
});
