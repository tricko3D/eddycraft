import {describe,expect,it} from 'vitest';
import {assemblyBoards,createDocument,type ComponentPlacement} from '../document';
import {createAdditionalBoard} from '../board-assembly';
import {PERFBOARD_PRESETS} from '../perfboard-library';
import {componentBoardOwner,normalizeBoardOwnership,placedOwner} from './board-ownership';

describe('authoritative component-to-board ownership',()=>{
  it('prefers physical placement over stale destination assignment',()=>{
    const project=createDocument();
    const primary=assemblyBoards(project)[0];
    const secondary=createAdditionalBoard(project,PERFBOARD_PRESETS[0]);
    project.boardInstances=[primary,secondary];
    project.placements=[{componentId:'A',boardId:secondary.id,
      anchorHole:{column:2,row:2},side:'top',rotationQuarterTurns:0}];
    project.componentBoardAssignments={A:primary.id,B:secondary.id};
    expect(componentBoardOwner(project,'A')).toBe(secondary.id);
    expect(componentBoardOwner(project,'B')).toBe(secondary.id);
    const normalized=normalizeBoardOwnership(project);
    expect(normalized.componentBoardAssignments).toEqual({A:secondary.id,B:secondary.id});
    expect(normalized.placements).toBe(project.placements);
    expect(normalizeBoardOwnership(normalized)).toBe(normalized);
    expect(project.componentBoardAssignments?.A).toBe(primary.id);
  });
  it('preserves legacy primary ownership even when assignment says otherwise',()=>{
    const project=createDocument();
    const primary=assemblyBoards(project)[0];
    const secondary=createAdditionalBoard(project,PERFBOARD_PRESETS[0]);
    project.boardInstances=[primary,secondary];
    const legacy:ComponentPlacement={componentId:'A',
      anchorHole:{column:2,row:2},side:'bottom',rotationQuarterTurns:0};
    project.placements=[legacy];
    project.componentBoardAssignments={A:secondary.id};
    expect(componentBoardOwner(project,'A')).toBe(primary.id);
    expect(placedOwner(project,legacy)).toBe(primary.id);
    expect(normalizeBoardOwnership(project).componentBoardAssignments?.A).toBe(primary.id);
  });
  it('does not create redundant assignments for old files or mutate wire geometry',()=>{
    const doc=createDocument();
    doc.placements=[{componentId:'A',
      anchorHole:{column:2,row:2},side:'top',rotationQuarterTurns:0}];
    const normalized=normalizeBoardOwnership(doc);
    expect(normalized).toBe(doc);
    expect(normalized.placements).toBe(doc.placements);
    expect(normalized.wires).toBe(doc.wires);
  });
});
