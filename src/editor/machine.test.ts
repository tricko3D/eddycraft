import {describe,expect,it} from 'vitest';
import {decideEditorCommand,modeFromSession,type EditorModeKind} from './machine';

describe('one mode decision point for migrated editor commands',()=>{
  it('derives mode from existing edit checkpoints without a second state flag',()=>{
    expect(modeFromSession(null)).toBe('idle');
    expect(modeFromSession({kind:'move'})).toBe('component-move');
    expect(modeFromSession({kind:'wire'})).toBe('wire-edit');
    expect(modeFromSession({kind:'board-join'})).toBe('board-join');
  });
  for(const mode of ['idle','component-move','wire-edit','board-join'] as EditorModeKind[]){
    it(`blocks all incompatible commands while a gesture is active in ${mode}`,()=>{
      for(const command of ['place-all','unplace','select-components',
        'begin-browser-drag','enter-move','enter-wire','enter-board-join'] as const){
        expect(decideEditorCommand({mode,dragging:true},command).kind).toBe('reject');
      }
      expect(decideEditorCommand({mode,dragging:true},'discard')).toEqual(
        {kind:'cancel-drag-first'});
    });
  }
  it('accepts Move before Place All or Unplace, with no stale rollback checkpoint',()=>{
    const context={mode:'component-move' as const,dragging:false};
    expect(decideEditorCommand(context,'place-all')).toEqual({kind:'accept-first'});
    expect(decideEditorCommand(context,'unplace')).toEqual({kind:'accept-first'});
  });
  it('resolves all selection targets through the same mode policy',()=>{
    const actions=['select-components','select-wire','select-hole',
      'select-board','select-assembly','clear-selection'] as const;
    for(const mode of ['idle','component-move','wire-edit','board-join'] as EditorModeKind[]){
      for(const command of actions){
        const allowed=mode==='idle' ||
          (mode==='component-move' && command==='select-components') ||
          (mode==='wire-edit' && (command==='select-wire'||command==='select-hole'||
            command==='clear-selection')) ||
          (mode==='board-join' && command==='select-board');
        expect(decideEditorCommand({mode,dragging:false},command).kind).toBe(
          allowed?'allow':'reject');
        expect(decideEditorCommand({mode,dragging:true},command).kind).toBe('reject');
      }
    }
  });
  it('permits ordinary selection without entering any transaction',()=>{
    for(const mode of ['idle','component-move'] as const)
      expect(decideEditorCommand({mode,dragging:false},'select-components'))
        .toEqual({kind:'allow'});
  });
  it('never opens dialogs for commands rejected in Wire or Board Join',()=>{
    for(const mode of ['wire-edit','board-join'] as const) {
      for(const command of ['place-all','unplace','enter-move'] as const)
        expect(decideEditorCommand({mode,dragging:false},command).kind).toBe('reject');
    }
  });
  it('permits panel-to-viewport staging only from idle',()=>{
    expect(decideEditorCommand({mode:'idle',dragging:false},'begin-browser-drag'))
      .toEqual({kind:'allow'});
    expect(decideEditorCommand({mode:'component-move',dragging:false},'begin-browser-drag')
      .kind).toBe('reject');
  });
  it('uses one decision for wire operations and history in all modes',()=>{
    for(const mode of ['idle','component-move','wire-edit','board-join'] as EditorModeKind[]){
      expect(decideEditorCommand({mode,dragging:false},'undo')).toEqual({kind:'allow'});
      expect(decideEditorCommand({mode,dragging:false},'redo')).toEqual({kind:'allow'});
      for(const action of ['delete-wire','finish-current-wire'] as const){
        const decision=decideEditorCommand({mode,dragging:false},action);
        expect(decision.kind).toBe(mode==='idle'||mode==='wire-edit'?'allow':'reject');
      }
      for(const action of ['undo','redo','delete-wire','finish-current-wire'] as const)
        expect(decideEditorCommand({mode,dragging:true},action).kind).toBe('reject');
    }
  });
  it('prevents structural mutations, lock changes and legacy placement while editing',()=>{
    for(const action of ['place-selected','change-lock','assign-board',
      'rename'] as const){
      expect(decideEditorCommand({mode:'idle',dragging:false},action).kind).toBe('allow');
      for(const mode of ['component-move','wire-edit','board-join'] as const)
        expect(decideEditorCommand({mode,dragging:false},action).kind).toBe('reject');
      expect(decideEditorCommand({mode:'idle',dragging:true},action).kind).toBe('reject');
    }
    expect(decideEditorCommand({mode:'component-move',dragging:false},'transform-selected')
      .kind).toBe('allow');
    expect(decideEditorCommand({mode:'wire-edit',dragging:false},'transform-selected')
      .kind).toBe('reject');
  });
  it('allows board replacement within Board edit mode, not during Move or Wire',()=>{
    expect(decideEditorCommand({mode:'idle',dragging:false},'modify-board'))
      .toEqual({kind:'allow'});
    expect(decideEditorCommand({mode:'board-join',dragging:false},'modify-board'))
      .toEqual({kind:'allow'});
    for(const mode of ['component-move','wire-edit'] as const)
      expect(decideEditorCommand({mode,dragging:false},'modify-board').kind)
        .toBe('reject');
    expect(decideEditorCommand({mode:'board-join',dragging:true},'modify-board').kind)
      .toBe('reject');
  });
  it('allows renaming a board during Board editing, but not during Move or Wire',()=>{
    expect(decideEditorCommand({mode:'idle',dragging:false},'rename-board'))
      .toEqual({kind:'allow'});
    expect(decideEditorCommand({mode:'board-join',dragging:false},'rename-board'))
      .toEqual({kind:'allow'});
    for(const mode of ['component-move','wire-edit'] as const)
      expect(decideEditorCommand({mode,dragging:false},'rename-board').kind)
        .toBe('reject');
    expect(decideEditorCommand({mode:'board-join',dragging:true},'rename-board').kind)
      .toBe('reject');
    // Project renames are deliberately distinct from board renames.
    expect(decideEditorCommand({mode:'board-join',dragging:false},'rename').kind)
      .toBe('reject');
  });
  it('blocks implicit mode switches, but accepts explicit matching modes',()=>{
    expect(decideEditorCommand({mode:'component-move',dragging:false},'enter-wire')
      .kind).toBe('reject');
    expect(decideEditorCommand({mode:'wire-edit',dragging:false},'enter-board-join')
      .kind).toBe('reject');
    expect(decideEditorCommand({mode:'wire-edit',dragging:false},'enter-wire')
      .kind).toBe('allow');
  });
});
