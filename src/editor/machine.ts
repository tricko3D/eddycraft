/**
 * Transitional pure editor mode/command policy.
 *
 * The legacy Zustand store still owns document/history checkpoints; this
 * module is the single decision point for commands migrated from App/store.
 * Do not add another persistent mode flag alongside the legacy editSession.
 */
export type EditorModeKind = 'idle' | 'component-move' | 'wire-edit' | 'board-join';
export type EditorCommand =
  | 'select-components' | 'select-board' | 'select-assembly'
  | 'select-wire' | 'select-hole' | 'clear-selection'
  | 'place-selected' | 'change-lock' | 'assign-board' | 'rename' | 'rename-board' | 'modify-board'
  | 'transform-selected' | 'begin-browser-drag' | 'enter-move'
  | 'enter-wire' | 'enter-board-join' | 'place-all' | 'unplace'
  | 'accept' | 'discard' | 'undo' | 'redo' | 'delete-wire' | 'finish-current-wire';

export interface ModeContext {
  mode: EditorModeKind;
  dragging: boolean;
}

export type CommandDecision =
  | { kind: 'allow' }
  | { kind: 'accept-first' }
  | { kind: 'cancel-drag-first' }
  | { kind: 'reject'; reason: string };

export function modeFromSession(session: { kind: 'move'|'wire'|'board-join' } | null):
  EditorModeKind {
  if (!session) return 'idle';
  return session.kind === 'move' ? 'component-move'
    : session.kind === 'wire' ? 'wire-edit' : 'board-join';
}

const lockedMode = 'Accept or discard the active editing mode first.';
const activeDrag = 'Release the current drag before running this command.';

/** Decision is pure. Callers execute the returned effect synchronously,
 * before opening a modal or committing exactly one document transaction. */
export function decideEditorCommand(context: ModeContext, command: EditorCommand):
  CommandDecision {
  const {mode,dragging} = context;
  if (command === 'discard')
    return dragging ? {kind:'cancel-drag-first'} : {kind:'allow'};
  if (command === 'accept')
    return dragging ? {kind:'reject',reason:activeDrag} : {kind:'allow'};

  if (dragging)
    return {kind:'reject',reason:activeDrag};

  // History is independent of the editing mode, but never of a live gesture.
  if (command==='undo'||command==='redo') return {kind:'allow'};
  if (command==='delete-wire'||command==='finish-current-wire')
    return mode==='idle'||mode==='wire-edit'
      ? {kind:'allow'}:{kind:'reject',reason:lockedMode};

  if (command === 'select-components')
    return mode === 'idle' || mode === 'component-move'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  if (command === 'select-hole' || command === 'select-wire')
    return mode === 'idle' || mode === 'wire-edit'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  // Clearing a wire selection is a local viewport operation, not an exit
  // from the Wire edit transaction. The store protects an active extrusion
  // separately and drops any transient vertex preview on deselection.
  if (command === 'clear-selection')
    return mode === 'idle' || mode === 'wire-edit'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  if(command==='select-board')
    return mode==='idle'||mode==='board-join'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  if(command==='select-assembly')
    return mode==='idle'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};

  if(command==='rename-board')
    return mode==='idle'||mode==='board-join'
      ?{kind:'allow'}:{kind:'reject',reason:lockedMode};

  if (command === 'begin-browser-drag' || command==='place-selected' ||
      command==='change-lock' || command==='assign-board' ||
      command==='rename' || command==='modify-board')
    return mode==='idle'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  if(command==='transform-selected')
    return mode==='idle'||mode==='component-move'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};

  if (command === 'unplace' || command === 'place-all') {
    if (mode === 'component-move') return {kind:'accept-first'};
    return mode === 'idle'
      ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
  }

  const expected = command === 'enter-move' ? 'component-move'
    : command === 'enter-wire' ? 'wire-edit' : 'board-join';
  return mode === 'idle' || mode === expected
    ? {kind:'allow'} : {kind:'reject',reason:lockedMode};
}
