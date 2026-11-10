import {describe,expect,it} from 'vitest';
import {createDocument,isProjectDocument,type ProjectDocument,type PhysicalFootprint} from '../domain/document';
import {analyzeElectrical} from '../domain/electrical';
import {diagnoseRoutingCandidate} from './route-diagnostics';
import {DEFAULT_ROUTE_SETTINGS,ROUTE_PRESETS,candidateValid,
  generateRoutingAlternatives,physicalRoutingKey,routingScore} from './autorouter';

function twoPinCircuit():ProjectDocument{
  const doc=createDocument();
  const footprint:PhysicalFootprint={
    id:'Fixture:OnePin',anchorPad:'1',boundsMm:[-1,-1,1,1],
    models:[],graphics:[],pads:[{number:'1',kind:'thru_hole',shape:'circle',
      atMm:[0,0],rotationDeg:0,sizeMm:[1.5,1.5],drillMm:[.8,.8],layers:['*.Cu']}],
  };
  doc.kicad={sourcePath:'fixture.kicad_pro',schematicPath:'fixture.kicad_sch',
    cliVersion:'10',netCount:1,sheets:[],footprints:{[footprint.id]:footprint},
    components:['A','B'].map(id=>({id,reference:id,value:'pin',footprint:footprint.id,
      libraryId:footprint.id,sheetPath:'/',pins:{'1':'SIGNAL'}}))};
  doc.placements=[
    {componentId:'A',anchorHole:{column:3,row:3},rotationQuarterTurns:0,side:'top'},
    {componentId:'B',anchorHole:{column:7,row:6},rotationQuarterTurns:0,side:'top'},
  ];
  return doc;
}

describe('Phase 7 physical autorouter',()=>{
  it('finds a real anchored, orthogonal conductor and completes the electrical net',()=>{
    const doc=twoPinCircuit();
    expect(analyzeElectrical(doc).airwires).toHaveLength(1);
    const result=generateRoutingAlternatives(doc,DEFAULT_ROUTE_SETTINGS);
    expect(result.candidates.length).toBeGreaterThan(0);
    const selected=result.candidates[0];
    expect(candidateValid(doc,selected)).toBe(true);
    expect(selected.wires.every(w=>w.end.kind==='connected')).toBe(true);
    expect(analyzeElectrical({...doc,wires:selected.wires}).airwires).toHaveLength(0);
    expect(doc.wires).toHaveLength(0);
    expect(isProjectDocument({...doc,wires:selected.wires})).toBe(true);
  });
  it('streams actual search milestones and verified candidates',()=>{
    const doc=twoPinCircuit();
    const stages:string[]=[];
    const completed:number[]=[];
    const streamed:string[]=[];
    const result=generateRoutingAlternatives(doc,
      {...DEFAULT_ROUTE_SETTINGS,alternatives:3},[],{
        onProgress:progress=>{
          stages.push(progress.phase);
          completed.push(progress.completedAttempts);
          expect(progress.completedAttempts).toBeLessThanOrEqual(progress.totalAttempts);
        },
        onCandidate:candidate=>{
          streamed.push(candidate.id);
          expect(candidateValid(doc,candidate)).toBe(true);
        },
      });
    expect(stages).toContain('preparing');
    expect(stages).toContain('searching');
    expect(stages).toContain('validating');
    expect(completed.at(-1)).toBeGreaterThan(0);
    expect(streamed.length).toBeGreaterThan(0);
    expect(result.candidates[0].stats.unrouted)
      .toBe(analyzeElectrical({...doc,wires:result.candidates[0].wires}).airwires.length);
  });
  it('diagnoses an easy missing link as feasible without changing circuit',()=>{
    const doc=twoPinCircuit();
    const result=diagnoseRoutingCandidate(doc,DEFAULT_ROUTE_SETTINGS,{
      id:'empty',wires:[],signature:'',score:0,
      stats:{sides:0,levels:0,bends:0,transitions:0,congestion:0,
        length:0,connected:0,unrouted:1},
      unroutedNets:['SIGNAL'],
    });
    expect(result.initialAirwireCount).toBe(1);
    expect(result.remainingAirwireCount).toBe(1);
    expect(result.summary.missedSimple).toBe(1);
    expect(result.links[0]).toMatchObject({
      netId:'SIGNAL',
      finding:'simple-route-missed',
      withoutGeneratedWires:{viable:true},
      withGeneratedWires:{viable:true},
    });
    expect(doc.wires).toHaveLength(0);
  });
  it('diagnoses completed candidates with no remaining airwires',()=>{
    const doc=twoPinCircuit();
    const candidate=generateRoutingAlternatives(doc,DEFAULT_ROUTE_SETTINGS)
      .candidates[0];
    expect(candidate).toBeDefined();
    const report=diagnoseRoutingCandidate(doc,DEFAULT_ROUTE_SETTINGS,candidate);
    expect(report.remainingAirwireCount).toBe(0);
    expect(report.links).toEqual([]);
    expect(report.summary.missedSimple).toBe(0);
  });
  it('the legacy TS reference reports genuine multi-terminal routing completeness',()=>{
    const doc=twoPinCircuit();
    doc.kicad!.components.push({
      ...doc.kicad!.components[0],id:'C',reference:'C',
    },{
      ...doc.kicad!.components[0],id:'D',reference:'D',
    });
    doc.placements!.push(
      {componentId:'C',anchorHole:{column:11,row:9},
        rotationQuarterTurns:0,side:'top'},
      {componentId:'D',anchorHole:{column:15,row:12},
        rotationQuarterTurns:0,side:'top'},
    );
    expect(analyzeElectrical(doc).airwires).toHaveLength(3);
    const result=generateRoutingAlternatives(doc,{
      ...DEFAULT_ROUTE_SETTINGS,side:'bottom',maxLevels:2,
      maximumHeightMm:2,alternatives:3,
    });
    expect(result.candidates.length).toBeGreaterThan(0);
    const winner=result.candidates[0];
    // The production autorouter is Rust. This retained TypeScript solver is
    // only a reference for diagnostics, and it can return partial solutions.
    // Its result must describe actual, not invented, electrical connectivity.
    const actualRemaining=analyzeElectrical({
      ...doc,wires:[...winner.wires],
    }).airwires.length;
    expect(winner.stats.unrouted).toBe(actualRemaining);
    expect(winner.stats.unrouted).toBeLessThan(3);
    expect(winner.stats.levels).toBeLessThanOrEqual(2);
    expect(candidateValid(doc,winner)).toBe(true);
  });
  it('routes independent nets without leaving connections open on a spacious board',()=>{
    const doc=twoPinCircuit();
    for(const [id,col,row] of [
      ['C',3,15],['D',9,18],
    ] as const){
      doc.kicad!.components.push({
        ...doc.kicad!.components[0],id,reference:id,pins:{'1':'OTHER'},
      });
      doc.placements!.push({
        componentId:id,anchorHole:{column:col,row},
        rotationQuarterTurns:0,side:'top',
      });
    }
    const result=generateRoutingAlternatives(doc,{
      ...DEFAULT_ROUTE_SETTINGS,side:'bottom',maxLevels:2,
      maximumHeightMm:2,alternatives:3,
    });
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates[0].stats.unrouted).toBe(0);
    expect(candidateValid(doc,result.candidates[0])).toBe(true);
    expect(analyzeElectrical({...doc,wires:result.candidates[0].wires}).airwires)
      .toHaveLength(0);
  });
  it('honours a solder-side-only hard constraint',()=>{
    const doc=twoPinCircuit();
    const result=generateRoutingAlternatives(doc,{
      ...DEFAULT_ROUTE_SETTINGS,side:'bottom',alternatives:3,
    });
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.every(c=>c.wires.every(w=>w.start.face==='bottom'))).toBe(true);
  });
  it('connects placed pins across independent physical boards',()=>{
    const doc=twoPinCircuit();
    const first=doc.boardInstances![0];
    doc.boardInstances!.push({...first,id:'second-board',name:'Board 2',
      positionMm:[180,0],rotationQuarterTurns:1});
    doc.placements![1]={...doc.placements![1],boardId:'second-board'};
    const result=generateRoutingAlternatives(doc,{...DEFAULT_ROUTE_SETTINGS,alternatives:3});
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(candidateValid(doc,result.candidates[0])).toBe(true);
    expect(analyzeElectrical({...doc,wires:result.candidates[0].wires}).airwires)
      .toHaveLength(0);
  });
  it('finds meaningfully different height or side alternatives when space permits',()=>{
    const doc=twoPinCircuit();
    const result=generateRoutingAlternatives(doc,{...DEFAULT_ROUTE_SETTINGS,alternatives:8});
    expect(result.candidates.length).toBeGreaterThan(1);
    expect(new Set(result.candidates.map(c=>c.signature)).size)
      .toBe(result.candidates.length);
  });
  it('rejects cached candidates that already exist in the live circuit',()=>{
    const doc=twoPinCircuit();
    const candidate=generateRoutingAlternatives(doc,DEFAULT_ROUTE_SETTINGS).candidates[0];
    expect(candidate).toBeDefined();
    expect(candidateValid({...doc,wires:[...candidate.wires]},candidate)).toBe(false);
  });
  it('keeps cached route identity after manual wiring, not after moving a component',()=>{
    const doc=twoPinCircuit(),key=physicalRoutingKey(doc);
    expect(physicalRoutingKey({...doc,wires:[{id:'existing',start:{
      boardId:'board-primary',face:'top',hole:{column:0,row:0}},
      end:{kind:'open'},diameterMm:.54,points:[[0,.06,0],[0,1,0]]}]})).toBe(key);
    expect(physicalRoutingKey({...doc,placements:[
      {...doc.placements![0],anchorHole:{column:4,row:3}},doc.placements![1],
    ]})).not.toBe(key);
  });
  it('weights construction objectives above length in the default preset',()=>{
    const flat={sides:1,levels:1,bends:2,transitions:0,congestion:0,length:200,
      connected:1,unrouted:0};
    const difficult={...flat,sides:2,levels:3,bends:7,length:120,transitions:1};
    expect(routingScore(flat,ROUTE_PRESETS.easy)).toBeLessThan(
      routingScore(difficult,ROUTE_PRESETS.easy));
  });
  it('reports circuits without routable contacts rather than fabricating routes',()=>{
    const doc=createDocument();
    expect(generateRoutingAlternatives(doc,DEFAULT_ROUTE_SETTINGS).candidates).toHaveLength(0);
  });
});
