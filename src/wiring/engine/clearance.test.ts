import {describe,expect,it} from 'vitest';
import {createDocument} from '../../domain/document';
import type {PhysicalWire} from '../model/wire';
import {validateComponentGeometry,validateWireProposal} from './collisions';

const wire=(id:string,points:PhysicalWire['points']):PhysicalWire=>({
  id,diameterMm:.54,points,
  start:{boardId:'board-primary',face:'top',hole:{column:5,row:5}},
  end:{kind:'open'},
});

describe('wire V2 component and intentional-contact clearance',()=>{
  it('rejects wire segments intersecting a loaded model envelope',()=>{
    const candidate=wire('a',[[-3,3,0],[3,3,0]]);
    const bodies=[{componentId:'U1',
      min:[-1,2,-1] as const,max:[1,4,1] as const}];
    expect(validateComponentGeometry(candidate,bodies)).toEqual([
      {code:'component',index:0,componentId:'U1'},
    ]);
    expect(validateComponentGeometry(wire('b',[[-3,3,3],[3,3,3]]),bodies))
      .toEqual([]);
  });

  it('does not exempt an entire long vertical lead from body collisions',()=>{
    const candidate=wire('a',[[0,.06,0],[0,6,0]]);
    const bodies=[{componentId:'U2',
      min:[-.5,2,-.5] as const,max:[.5,4,.5] as const}];
    expect(validateComponentGeometry(candidate,bodies)
      .some(item=>item.componentId==='U2')).toBe(true);
  });

  it('tolerates only the short endpoint solder collar',()=>{
    const candidate=wire('a',[[0,.06,0],[0,6,0]]);
    const bodies=[{componentId:'U3',
      min:[-.2,.08,-.2] as const,max:[.2,.15,.2] as const}];
    expect(validateComponentGeometry(candidate,bodies)).toEqual([]);
  });

  it('requires an explicit soldered junction for crossing conductors',()=>{
    const project=createDocument();
    const horizontal=wire('a',[[-3,3,0],[3,3,0]]);
    const vertical=wire('b',[[0,3,-3],[0,3,3]]);
    project.wires=[horizontal,vertical];
    expect(validateWireProposal(project,horizontal,[vertical])
      .some(item=>item.code==='other-wire')).toBe(true);
    project.junctions=[{
      id:'joint-1',kind:'solderedTap',wireIds:['a','b'],pointMm:[0,3,0],
    }];
    expect(validateWireProposal(project,horizontal,[vertical])
      .some(item=>item.code==='other-wire')).toBe(false);
  });
});
