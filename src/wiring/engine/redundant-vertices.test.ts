import {describe,expect,it} from 'vitest';
import {createDocument,assemblyBoards} from '../../domain/document';
import {boardHoleWorld} from '../../domain/geometry/board-frames';
import type {PhysicalWire} from '../model/wire';
import type {Vec3} from '../../domain/geometry';
import {isRedundantWireVertex,redundantWireVertices,
  mergeRedundantWireVertices} from './redundant-vertices';

const project=createDocument(),board=assemblyBoards(project)[0];
const [x0,,z0]=boardHoleWorld(board,{column:5,row:5});
const [x1]=boardHoleWorld(board,{column:6,row:5});
const [x2]=boardHoleWorld(board,{column:7,row:5});
const [x3,,z3]=boardHoleWorld(board,{column:8,row:6});
const source:PhysicalWire={
  id:'wire-a',diameterMm:.54,
  start:{boardId:board.id,face:'top',hole:{column:5,row:5}},
  end:{kind:'connected',anchor:{
    boardId:board.id,face:'top',hole:{column:8,row:6},
  }},
  points:[[x0,.06,z0],[x0,3,z0],[x1,3,z0],[x2,3,z0],
    [x2,3,z3],[x3,3,z3],[x3,.06,z3]],
};

describe('Save & Merge All collinear wire vertices',()=>{
  it('finds only straight intermediate vertices, never real bend corners or ends',()=>{
    const candidates=redundantWireVertices({...project,wires:[source]});
    expect(candidates.map(v=>v.vertexIndex)).toEqual([2]);
    expect(candidates[0].wireId).toBe('wire-a');
    expect(candidates[0].point).toEqual(source.points[2]);
    expect(isRedundantWireVertex(source,0)).toBe(false);
    expect(isRedundantWireVertex(source,3)).toBe(false);
    expect(isRedundantWireVertex(source,source.points.length-1)).toBe(false);
  });
  it('merges all straight points while preserving bends, endpoints and solder references',()=>{
    const doc={...project,wires:[source],
      junctions:[{id:'solder-a',kind:'solderedHole' as const,
        wireIds:['wire-a'] as [string],boardId:board.id,hole:{column:5,row:5}}]};
    const cleaned=mergeRedundantWireVertices(doc);
    expect(cleaned.wires[0].points).toHaveLength(source.points.length-1);
    expect(cleaned.wires[0].points).not.toContainEqual(source.points[2]);
    expect(cleaned.wires[0].points[0]).toEqual(source.points[0]);
    expect(cleaned.wires[0].points.at(-1)).toEqual(source.points.at(-1));
    expect(cleaned.wires[0].points).toContainEqual(source.points[4]);
    expect(cleaned.wires[0].start).toEqual(source.start);
    expect(cleaned.wires[0].end).toEqual(source.end);
    expect(cleaned.junctions).toBe(doc.junctions);
    expect(doc.wires[0].points).toHaveLength(source.points.length);
  });
  it('does not alter a wire with no redundant points or the reference to its document',()=>{
    const bent={...source,points:source.points.filter((_,i)=>i!==2)};
    const document={...project,wires:[bent]};
    expect(redundantWireVertices(document)).toHaveLength(0);
    expect(mergeRedundantWireVertices(document)).toBe(document);
    expect(mergeRedundantWireVertices(document).wires[0]).toBe(bent);
  });
  it('reviews multiple points across different wires in deterministic wire order',()=>{
    const second:PhysicalWire={...source,id:'wire-b',points:[
      ...source.points.slice(0,3),[
        (source.points[2][0]+source.points[3][0])/2,3,z0,
      ] as Vec3,...source.points.slice(3)]};
    const items=redundantWireVertices({...project,wires:[source,second]});
    expect(items.map(item=>[item.wireId,item.vertexIndex]))
      .toEqual([['wire-a',2],['wire-b',2],['wire-b',3]]);
    const merged=mergeRedundantWireVertices({...project,wires:[source,second]});
    expect(merged.wires.every(w=>w.points.length===source.points.length-1)).toBe(true);
  });
});
