import { componentFrame } from './physical-placement';
import {boardToWorldXZ} from './geometry/board-frames';
import { describe, expect, it } from 'vitest';
import {
  boardFaceFromCameraY, nearestBoardHole, snapComponent, placementExtent, drilledHoles, validatePlacement,
} from './placement-validation';
import {
  assemblyBoards, createDocument, holePosition, isProjectDocument, type ComponentPlacement,
  type PhysicalFootprint, type ProjectDocument,
} from './document';

const DIP: PhysicalFootprint = {
  id:'Custom:DIP4', anchorPad:'1', graphics:[], models:[],
  boundsMm:[-1.27,-1.27,4.2,4.2],
  pads:[
    {number:'1',kind:'thru_hole',shape:'circle',atMm:[-1.27,-1.27],
      rotationDeg:0,sizeMm:[1.6,1.6],drillMm:[0.8,0.8],layers:['*.Cu']},
    {number:'2',kind:'thru_hole',shape:'circle',atMm:[1.27,-1.27],
      rotationDeg:0,sizeMm:[1.6,1.6],drillMm:[0.8,0.8],layers:['*.Cu']},
    {number:'3',kind:'thru_hole',shape:'circle',atMm:[-1.27,1.27],
      rotationDeg:0,sizeMm:[1.6,1.6],drillMm:[0.8,0.8],layers:['*.Cu']},
  ],
};
function setup(): ProjectDocument {
  const project=createDocument();
  project.kicad={
    sourcePath:'x.kicad_pro',schematicPath:'x.kicad_sch',cliVersion:'10',
    sheets:[],netCount:0,
    components:[
      {id:'a',reference:'U1',value:'Driver',footprint:'Custom:DIP4',
        libraryId:'Module:Driver',sheetPath:'/',pins:{}},
      {id:'b',reference:'U2',value:'Driver',footprint:'Custom:DIP4',
        libraryId:'Module:Driver',sheetPath:'/',pins:{}},
    ],
    footprints:{'Custom:DIP4':DIP},
  };
  return project;
}
function at(componentId='a',column=8,row=5,turn:0|1|2|3=0,
  side:'top'|'bottom'='top'): ComponentPlacement {
  return {componentId,anchorHole:{column,row},rotationQuarterTurns:turn,side};
}
describe('footprint-based placement and snapping',()=>{
  it('snaps arbitrary board-plane positions to nearest existing drilled hole',()=>{
    const {board}=setup();
    const center=holePosition(board,{column:7,row:6});
    const nearest=nearestBoardHole(board,center[0]+0.65,center[2]-0.5);
    expect(nearest).toEqual({column:7,row:6});
    expect(nearestBoardHole(board,1e9,0)).toBeNull();
    expect(nearestBoardHole(board,Number.NaN,0)).toBeNull();
    expect(snapComponent(board,'a',center[0],center[2],'bottom',3)).toEqual({
      componentId:'a',anchorHole:{column:7,row:6},
      side:'bottom',rotationQuarterTurns:3,
    });
  });
  it('always snaps within board, but stays freely positioned outside its outline',()=>{
    const p=setup();
    const [hx,,hz]=holePosition(p.board,{column:7,row:6});
    const onBoard=snapComponent(p.board,'a',hx+0.9,hz+0.2,'top',0);
    expect(onBoard?.freePositionMm).toBeUndefined();
    expect(onBoard?.anchorHole).toEqual({column:7,row:6});
    const outerX=(p.board.columns+1)*p.board.pitchMm/2;
    const offBoard=snapComponent(p.board,'a',outerX+0.1,hz,'top',0);
    expect(offBoard?.freePositionMm).toEqual([outerX+0.1,hz]);
    expect(validatePlacement(p,offBoard!).canPlace).toBe(true);
    const reenter=snapComponent(p.board,'a',outerX-0.1,hz,'top',0);
    expect(reenter?.freePositionMm).toBeUndefined();
    expect(reenter?.anchorHole.column).toBe(p.board.columns-1);
  });
  it('can stage real components beyond board edges without snapping or losing location',()=>{
    const p=setup();
    const loose=snapComponent(p.board,'a',87.5,-62.25,'top',2);
    expect(loose?.freePositionMm).toEqual([87.5,-62.25]);
    expect(loose?.rotationQuarterTurns).toBe(2);
    expect(validatePlacement(p,loose!)).toEqual({
      canPlace:true,errors:[],warnings:[],
    });
    p.placements=[loose!];
    expect(isProjectDocument(p)).toBe(true);
    expect(JSON.parse(JSON.stringify(p)).placements[0].freePositionMm).toEqual([87.5,-62.25]);
    const frame=componentFrame(p.board,loose!,DIP);
    expect(frame.position[0]).toBe(87.5);
    expect(frame.position[2]).toBe(-62.25);
    const back=snapComponent(p.board,'a',87.5,-62.25,'bottom',2);
    expect(back?.side).toBe('bottom');
    expect(back?.freePositionMm).toEqual([87.5,-62.25]);
  });
  it('aligns all drilled pads at 2.54 mm in four rotations',()=>{
    const p=setup();
    for (const turn of [0,1,2,3] as const) {
      const placement=at('a',8,5,turn);
      expect(validatePlacement(p,placement).warnings).toEqual([]);
      expect(drilledHoles(p.board,placement,DIP)).toHaveLength(3);
      const extent=placementExtent(p.board,placement,DIP);
      expect(extent.right).toBeGreaterThan(extent.left);
    }
  });
  it('chooses the bottom face when the camera views the substrate from below',()=>{
    const {board}=setup();
    expect(boardFaceFromCameraY(board,75)).toBe('top');
    expect(boardFaceFromCameraY(board,0)).toBe('top');
    expect(boardFaceFromCameraY(board,-70)).toBe('bottom');
    expect(boardFaceFromCameraY(board,-board.thicknessMm)).toBe('bottom');
  });
  it('allows placement from underside without treating the face as an invalid pose',()=>{
    const p=setup();
    expect(validatePlacement(p,at('a',8,5,1,'bottom'))).toEqual({
      canPlace:true,errors:[],warnings:[],
    });
  });
  it('warns for off-grid pin pitch instead of silently claiming snap',()=>{
    const p=setup();
    p.kicad!.footprints!['Custom:DIP4']={
      ...DIP,pads:DIP.pads.map(pad=>pad.number==='2'
        ? {...pad,atMm:[1.35,-1.27] as [number,number]}:pad),
    };
    const result=validatePlacement(p,at());
    expect(result.canPlace).toBe(true);
    // 0.08 mm is within the permitted tolerance.
    expect(result.warnings).toHaveLength(0);
    p.kicad!.footprints!['Custom:DIP4'].pads[1].atMm=[2,-1.27];
    // The slightly off-grid lead is allowed to bend into a nearby hole,
    // rather than being treated as disconnected.
    expect(validatePlacement(p,at()).warnings.join(' ')).toMatch(/Pad 2 needs a 0\.73 mm bent lead/);
    expect(drilledHoles(p.board,at(),p.kicad!.footprints!['Custom:DIP4'])).toHaveLength(3);
  });
  it('warns when a drill is wider than the drilled board hole',()=>{
    const p=setup();
    p.kicad!.footprints!['Custom:DIP4']={
      ...DIP,pads:DIP.pads.map((pad,i)=>i===0
        ? {...pad,drillMm:[1.7,1.7] as [number,number]}:pad),
    };
    expect(validatePlacement(p,at()).warnings.join(' ')).toMatch(/drill exceeds/);
  });
  it('warns when a footprint extends past the edge',()=>{
    const p=setup();
    const result=validatePlacement(p,at('a',p.board.columns-1,p.board.rows-1));
    expect(result.canPlace).toBe(true);
    expect(result.warnings).toContain('Component outline extends beyond board edges');
  });
  it('reports same-face courtyard overlap and occupancy on reverse face',()=>{
    const p=setup();
    p.placements=[at('b',8,5)];
    const top=validatePlacement(p,at('a',8,5));
    expect(top.warnings.join(' ')).toContain('Possible body/courtyard overlap with U2');
    expect(top.warnings.join(' ')).toContain('Drilled hole shared with U2 (top face)');
    const bottom=validatePlacement(p,at('a',8,5,0,'bottom'));
    expect(bottom.warnings.join(' ')).toContain('Drilled hole shared with U2 (top face)');
    expect(bottom.warnings.join(' ')).not.toContain('body/courtyard overlap');
  });
  it('keeps physically separate unnumbered mounting holes distinct',()=>{
    const p=setup();
    p.kicad!.footprints!['Custom:DIP4']={
      ...DIP,anchorPad:'',
      pads:[
        {...DIP.pads[0],number:'',atMm:[-1.27,-1.27]},
        {...DIP.pads[0],number:'',atMm:[1.27,-1.27]},
      ],
    };
    const holes=drilledHoles(p.board,at(),p.kicad!.footprints!['Custom:DIP4']);
    expect(holes).toHaveLength(2);
    expect(holes[0]).not.toEqual(holes[1]);
    expect(validatePlacement(p,at()).warnings).toEqual([]);
  });
  it('does not mistake an anchored drilled-pad contact for body interference',()=>{
    const p=setup(),candidate=at();
    p.wires.push({id:'wire',diameterMm:.54,points:[[0,1,0],[1,1,0]],
      start:{boardId:'board-primary',face:'top',hole:candidate.anchorHole},
      end:{kind:'open'}});
    expect(validatePlacement(p,candidate).warnings.join(' ')).not.toMatch(/Existing.*wire/);
  });
  it('ignores flush solder bridges on component pins on either board face',()=>{
    const p=setup(),candidate=at();
    const [first,second]=drilledHoles(p.board,candidate,DIP);
    const [ax,,az]=holePosition(p.board,first),[bx,,bz]=holePosition(p.board,second);
    const y=-p.board.thicknessMm-.06;
    const a={boardId:'board-primary',face:'bottom' as const,hole:first};
    const b={boardId:'board-primary',face:'bottom' as const,hole:second};
    p.wires=[{id:'bridge',diameterMm:.54,start:a,solderBridgeStart:a,
      end:{kind:'connected',anchor:b},points:[[ax,y,az],[bx,y,bz]]}];
    expect(validatePlacement(p,candidate).warnings.join(' ')).not.toMatch(/Existing.*wire|solder joint/);
    expect(validatePlacement(p,{...candidate,side:'bottom'}).warnings.join(' '))
      .not.toMatch(/Existing.*wire|solder joint/);
  });
  it('still catches elevated conductor crossings, but not opposite-face wires',()=>{
    const p=setup(),candidate=at(),bounds=placementExtent(p.board,candidate,DIP);
    const z=(bounds.top+bounds.bottom)/2;
    p.wires=[{id:'raised',diameterMm:.54,
      start:{boardId:'board-primary',face:'top',hole:{column:2,row:3}},
      end:{kind:'open'},points:[[bounds.left-1,2,z],[bounds.right+1,2,z]]}];
    expect(validatePlacement(p,candidate).warnings).toContain(
      'Existing raised wire may intersect the component body');
    p.wires[0].points=[[bounds.left-1,-p.board.thicknessMm-3,z],
      [bounds.right+1,-p.board.thicknessMm-3,z]];
    expect(validatePlacement(p,candidate).warnings.join(' ')).not.toMatch(/Existing.*wire/);
    expect(validatePlacement(p,{...candidate,side:'bottom'}).warnings).toContain(
      'Existing raised wire may intersect the component body');
  });
  it('checks rotated multi-board assemblies in local rather than global coordinates',()=>{
    const p=setup(),first=assemblyBoards(p)[0];
    const second={...first,id:'secondary',positionMm:[150,60] as [number,number],
      rotationQuarterTurns:1 as const};
    p.boardInstances=[first,second];
    const candidate={...at(),boardId:'secondary'};
    const bounds=placementExtent(second.definition,candidate,DIP);
    const z=(bounds.top+bounds.bottom)/2;
    const [ax,az]=boardToWorldXZ(second,bounds.left-1,z);
    const [bx,bz]=boardToWorldXZ(second,bounds.right+1,z);
    p.wires=[{id:'secondary-wire',diameterMm:.54,
      start:{boardId:'secondary',face:'top',hole:{column:2,row:3}},
      end:{kind:'open'},points:[[ax,2,az],[bx,2,bz]]}];
    expect(validatePlacement(p,candidate).warnings).toContain(
      'Existing raised wire may intersect the component body');
    p.wires[0].points=[[ax-150,2,az-60],[bx-150,2,bz-60]];
    expect(validatePlacement(p,candidate).warnings.join(' ')).not.toMatch(/Existing.*wire/);
  });
  it('blocks an out-of-board anchor but does not block questionable physical constraints',()=>{
    const p=setup();
    expect(validatePlacement(p,at('a',-1,5)).canPlace).toBe(false);
    expect(validatePlacement(p,{...at(),componentId:'missing'}).canPlace).toBe(false);
  });
  it('does not flag the part as colliding with its own previously committed placement',()=>{
    const p=setup();
    p.placements=[at('a',8,5)];
    expect(validatePlacement(p,at('a',8,5)).warnings).toEqual([]);
  });
});
