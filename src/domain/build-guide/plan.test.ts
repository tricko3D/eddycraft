import {describe,it,expect} from 'vitest';
import {isProjectDocument} from '../document';
import {guideFixture} from './fixture';
import {newGuide,makeGuide,prepareWire,designSnapshot,toggleCompletion,placementGeometry,boardDot,changedObjects,segmentBox} from './plan';
import {placementPdf} from './pdf';
describe('build guide assembly dependencies',()=>{
  it('groups shared-hole wires, twists before insertion, and waits for the component pin before soldering',()=>{
    const p=guideFixture(),plan=makeGuide(p,newGuide(p)),steps=plan.slides.flatMap(s=>s.substeps);
    const twist=steps.find(s=>s.kind==='twist')!;expect(twist.wireIds).toEqual(['wire-a','wire-b']);
    const insert=steps.find(s=>s.kind==='insert')!;expect(insert.requires).toContain(twist.id);
    const joint=steps.find(s=>s.id==='solder:board-primary:2:2')!;
    expect(joint.requires).toContain('place:part-a');expect(joint.requires).toContain(insert.id);
    expect(toggleCompletion([],joint,plan)).toEqual([]);
    expect(toggleCompletion(joint.requires,joint,plan)).toContain(joint.id);
    expect(steps.find(s=>s.kind==='place')!.detail).toContain('Pins 1 share holes with wires');
    expect(steps.find(s=>s.id==='wire:wire-a:mark')).toBeDefined();
    expect(steps.find(s=>s.id==='wire:wire-a:bend:0')?.requires).toContain('wire:wire-a:mark');
    expect(plan.slides.some(s=>s.id.startsWith('joint:'))).toBe(false);
    expect(plan.slides.filter(s=>s.id.startsWith('wire:')).length).toBe(p.wires.length);
    expect(plan.slides.some(s=>s.title.startsWith('Wires '))).toBe(false);
    expect(plan.slides.some(s=>s.id==='references')).toBe(false);
    expect(steps.filter(s=>s.kind==='solder').map(s=>s.id).length).toBe(plan.joints.length);
    const activeJoint=plan.slides.find(s=>s.substeps.some(t=>t.id===joint.id))!;
    expect(activeJoint.substeps.findIndex(t=>t.kind==='flip')).toBeLessThan(activeJoint.substeps.findIndex(t=>t.id===joint.id));
    expect(plan.slides.some(s=>s.substeps.some(t=>t.kind==='flip')&&s.substeps.some(t=>t.kind==='solder'))).toBe(true);
  });
  it('invalidates physically dependent completion when an earlier operation is unchecked',()=>{
    const p=guideFixture(),plan=makeGuide(p,newGuide(p)),steps=plan.slides.flatMap(s=>s.substeps);
    let completed:string[]=[];for(const step of steps)completed=toggleCompletion(completed,step,plan);
    expect(completed).toContain('inspect');
    completed=toggleCompletion(completed,steps.find(s=>s.kind==='cut')!,plan);
    expect(completed).not.toContain('inspect');expect(completed).not.toContain('solder:board-primary:2:2');
  });
  it('schedules inaccessible wires before parts without declaring their shared joints ready',()=>{
    const p=guideFixture();p.placements![0].side='bottom';
    const state=newGuide(p),initial=makeGuide(p,state);
    expect(initial.questions).toHaveLength(2);
    const plan=makeGuide(p,state),steps=plan.slides.flatMap(s=>s.substeps);
    expect(plan.accessFindings.length).toBeGreaterThan(0);
    const ordinary=guideFixture();
    expect(makeGuide(ordinary,newGuide(ordinary)).accessFindings).toHaveLength(0);
    expect(steps.findIndex(s=>s.kind==='insert')).toBeLessThan(steps.findIndex(s=>s.kind==='place'));
    expect(steps.findIndex(s=>s.id==='solder:board-primary:2:2')).toBeGreaterThan(steps.findIndex(s=>s.kind==='place'));
  });
  it('freezes the accepted access review once assembly starts',()=>{
    const p=guideFixture(),state=newGuide(p),review=makeGuide(p,state).questions;
    state.started=true;state.reviewedQuestions=review;state.reviewedAccessFindings=makeGuide(p,newGuide(p)).accessFindings;
    const later=makeGuide(p,state,[{componentId:'part-a',min:[-100,-100,-100],max:[100,100,100]}]);
    expect(later.questions).toEqual(review);
    expect(later.accessFindings).toEqual(state.reviewedAccessFindings);
  });
  it('uses two broad reviews instead of individual confirmations or measurement forms',()=>{
    const p=guideFixture(),state=newGuide(p),plan=makeGuide(p,state);
    expect(plan.questions.map(q=>q.id)).toEqual(['review:orientation','review:access']);
    expect(plan.questions[1].wireIds.length).toBeGreaterThan(0);
    expect(plan.blockers.some(b=>b.includes('strip lengths'))).toBe(false);
    state.answers['review:orientation']='yes';state.answers['review:access']='yes';
    expect(makeGuide(p,state).blockers.filter(b=>b.includes('Check')||b.includes('Double-check'))).toEqual([]);
    state.answers['review:access']='no';
    expect(makeGuide(p,state).blockers.some(b=>b.startsWith('Revise the design:'))).toBe(true);
  });
  it('treats opposite-face ends as one hole but never twists them across the substrate',()=>{
    const p=guideFixture();p.wires[1].start.face='top';
    const plan=makeGuide(p,newGuide(p));expect(plan.joints.find(j=>j.key==='board-primary:2:2')!.wireIds).toHaveLength(2);
    expect(plan.slides.flatMap(s=>s.substeps).some(s=>s.kind==='twist')).toBe(false);
  });
  it('orders independent wire layers nearest the board first',()=>{
    const p=guideFixture();p.wires[1].start.hole={column:3,row:3};
    const plan=makeGuide(p,newGuide(p));const inserts=plan.slides.flatMap(s=>s.substeps).filter(s=>s.kind==='insert');
    expect(inserts[0].wireIds).toEqual(['wire-a']);expect(inserts[1].wireIds).toEqual(['wire-b']);
  });
  it('retains progress in project files and detects geometry edits, not navigation',()=>{
    const p=guideFixture();p.buildGuide=newGuide(p);const original=designSnapshot(p);
    p.buildGuide.activeStepId='inspect';p.buildGuide.completed=['place:part-a'];
    expect(designSnapshot(p)).toBe(original);expect(isProjectDocument(JSON.parse(JSON.stringify(p)))).toBe(true);
    p.wires[0]={...p.wires[0],diameterMm:.7};expect(changedObjects(original,p)).toContain('wire-a');
    p.buildGuide.answers={x:'garbage' as 'yes'};expect(isProjectDocument(p)).toBe(false);
  });
});
describe('physical measurements and references',()=>{
  it('uses explicit tails, merges stripping, and numbers bends from the marked cut end',()=>{
    const w=guideFixture().wires[0];w.points=[[0,0,0],[10,0,0],[10,0,20]];w.exposedIntervals=[{segmentIndex:0,startT:0,endT:.3}];
    const prep=prepareWire(w,{startMm:2,endMm:3,stripStartMm:5,stripEndMm:4});
    expect(prep.pathMm).toBe(30);expect(prep.cutMm).toBe(35);expect(prep.startStripMm).toBe(5);expect(prep.endStripMm).toBe(4);
    expect(prep.bends[0]).toMatchObject({atMm:12,segmentMm:10,angleDeg:90,direction:[0,0,1]});
  });
  it('provides standard preparation without asking for allowance inputs',()=>{
    const w=guideFixture().wires[0];w.exposedIntervals=[];const prep=prepareWire(w);expect(prep.startStripMm).toBe(5);expect(prep.cutMm).toBe(prep.pathMm+6);
  });
  it('preserves bare conductor tails as exposed',()=>{
    const w=guideFixture().wires[0];w.construction='bareWire';const prep=prepareWire(w,{startMm:2,endMm:3,stripStartMm:0,stripEndMm:0});
    expect(prep.exposed).toEqual([{fromMm:0,toMm:prep.cutMm}]);
  });
  it('follows rotated and offset board coordinates for dot, anchor and pin labels',()=>{
    const p=guideFixture(),before=placementGeometry(p,p.placements![0])!;
    p.boardInstances![0]={...p.boardInstances![0],positionMm:[100,50],rotationQuarterTurns:1};
    const after=placementGeometry(p,p.placements![0])!;
    expect(after.anchor[0]).toBeCloseTo(100+before.anchor[2]);expect(after.anchor[2]).toBeCloseTo(50-before.anchor[0]);
    expect(boardDot(p.boardInstances![0])[0]).toBeCloseTo(100-29/2+1);
  });
  it('detects crossing segments even when neither endpoint is inside an access box',()=>{
    expect(segmentBox([-10,2,0],[10,2,0],[-1,0,-1],[1,4,1])).toBe(true);
    expect(segmentBox([-10,5,0],[10,5,0],[-1,0,-1],[1,4,1])).toBe(false);
  });
});
describe('true scale PDF',()=>{
  it('writes valid byte offsets, A4 physical dimensions and disables fit scaling',()=>{
    const pdf=new TextDecoder().decode(placementPdf(guideFixture()));
    expect(pdf).toContain('/MediaBox [0 0 595.27559 841.88976]');expect(pdf).toContain('/PrintScaling /None');
    const offset=Number(pdf.match(/startxref\n(\d+)/)![1]);expect(pdf.slice(offset,offset+4)).toBe('xref');
    const entries=[...pdf.matchAll(/(\d{10}) 00000 n/g)];entries.forEach((e,i)=>expect(pdf.slice(Number(e[1]))).toMatch(new RegExp(`^${i+1} 0 obj`)));
    expect(pdf).toContain('This line must measure 50 mm');
  });
  it('tiles a large board without scaling and makes a mirrored page for bottom parts',()=>{
    const p=guideFixture();p.boardInstances![0].definition={...p.board,columns:80,outlineWidthMm:210};p.placements![0].side='bottom';
    const pdf=new TextDecoder().decode(placementPdf(p));expect(pdf.match(/\/Type \/Page /g)).toHaveLength(4);expect(pdf).toContain('SOLDER FACE - MIRRORED');
  });
});
