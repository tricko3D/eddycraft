import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {createDocument, holePosition, type ComponentPlacement,
  type PhysicalFootprint} from '../domain/document';
import {componentGizmoLayout} from './component-gizmo-layout';
import type {ModelRecord} from './model-assets';

const board=createDocument().board;
const footprint:PhysicalFootprint={
  id:'Custom:Offset',anchorPad:'1',graphics:[],
  boundsMm:[-4,-4,14,8],
  pads:[{number:'1',kind:'thru_hole',shape:'circle',
    atMm:[-4,-4],sizeMm:[1.5,1.5],rotationDeg:0,
    drillMm:[0.8,0.8],layers:['*.Cu']}],
  models:[{path:'test.glb',offsetMm:[6,0,2],scale:[1,1,1],rotationDeg:[0,0,0]}],
};
const placement:ComponentPlacement={
  componentId:'a',anchorHole:{column:10,row:8},rotationQuarterTurns:0,side:'top',
};
const model=new THREE.Group();
model.add(new THREE.Mesh(new THREE.BoxGeometry(0.01,0.005,0.008)));
const record:ModelRecord={
  status:'ready',errors:[],parts:[{index:0,cacheKey:'test',scene:model}],
};
describe('component gizmo geometry',()=>{
  it('centers on the visible model, not pad 1 or footprint origin',()=>{
    const [ax,,az]=holePosition(board,placement.anchorHole);
    const layout=componentGizmoLayout(board,placement,footprint,record);
    // Offset X=+6 mm in addition to the -4 mm anchor pad translation.
    expect(layout.center[0]).toBeCloseTo(ax+10);
    expect(layout.center[2]).toBeCloseTo(az+4);
    expect(layout.radius).toBeLessThanOrEqual(14);
    expect(layout.radius).toBeGreaterThan(3);
  });
  it('keeps ring and translation coplanar on each board face, with flip extending out',()=>{
    const layout=componentGizmoLayout(board,placement,footprint,record);
    expect(layout.center[1]).toBeCloseTo(layout.base[1]);
    expect(layout.center[1]).toBe(0);
    expect(layout.top[1]).toBeGreaterThan(layout.center[1]);
    const underside=componentGizmoLayout(board,{
      ...placement,side:'bottom',
    },footprint,record);
    expect(underside.center[1]).toBeCloseTo(underside.base[1]);
    expect(underside.center[1]).toBeCloseTo(-board.thicknessMm);
    expect(underside.top[1]).toBeLessThan(underside.center[1]);
  });
  it('keeps the ring centered after quarter-turn board rotation',()=>{
    const base=componentGizmoLayout(board,placement,footprint,record);
    const rotated=componentGizmoLayout(board,{
      ...placement,rotationQuarterTurns:1,
    },footprint,record);
    const [ax,,az]=holePosition(board,placement.anchorHole);
    expect(rotated.center[0]-ax).toBeCloseTo(base.center[2]-az);
    expect(rotated.center[2]-az).toBeCloseTo(-(base.center[0]-ax));
    expect(rotated.radius).toBe(base.radius);
  });
  it('uses a small ring for a huge module and still centers a staged part',()=>{
    const long=new THREE.Group();
    long.add(new THREE.Mesh(new THREE.BoxGeometry(0.024,0.004,0.075)));
    const actual={...record,parts:[{index:0,cacheKey:'big',scene:long}]};
    const layout=componentGizmoLayout(board,{
      ...placement,freePositionMm:[95,-63],
    },footprint,actual);
    expect(layout.radius).toBeLessThanOrEqual(14);
    expect(layout.center[0]).toBeCloseTo(105);
    expect(layout.center[2]).toBeCloseTo(-59);
  });
});
