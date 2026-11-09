import {describe,expect,it} from 'vitest';
import {cadCandidates,sortCadIntersections,selectionForIntersection,
  type CadObject,type CadIntersection} from './selection-resolver';
function node(cadPick?:unknown,parent?:CadObject):CadObject {
  return {userData:cadPick?{cadPick}:{},parent};
}
function hit(distance:number,object:CadObject,instanceId?:number):CadIntersection {
  return {distance,object,...(instanceId===undefined?{}:{instanceId})};
}
describe('Phase 5.33 semantic viewport picking',()=>{
  it('prioritizes drilled holes, conductors, then model/footprint bodies',()=>{
    const component=node({kind:'component',id:'U1'});
    const wire=node({kind:'wire',id:'w',segmentIndex:2});
    const hole=node({kind:'hole',boardId:'b',columns:20,face:'bottom'});
    const candidates=cadCandidates([hit(.5,component),hit(2,wire),
      hit(3,hole,41)]);
    expect(candidates).toEqual([
      {kind:'hole',hole:{boardId:'b',column:1,row:2,side:'bottom'}},
      {kind:'wire',id:'w',segmentIndex:2},
      {kind:'component',id:'U1'},
    ]);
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
      hit(2,edge),hit(3,vertex),hit(.5,hole,42),
    ],true)).toEqual([
      {kind:'wire',id:'w',vertexIndex:2},
      {kind:'wire',id:'w',segmentIndex:1},
      {kind:'hole',hole:{boardId:'b',column:2,row:2,side:'top'}},
    ]);
  });
  it('keeps deeper selectable layers rather than deleting their ray hits',()=>{
    const near=node({kind:'wire',id:'front',segmentIndex:0});
    const far=node({kind:'wire',id:'back',segmentIndex:1});
    expect(cadCandidates([hit(8,far),hit(2,near)])).toEqual([
      {kind:'wire',id:'front',segmentIndex:0},
      {kind:'wire',id:'back',segmentIndex:1},
    ]);
  });
});
