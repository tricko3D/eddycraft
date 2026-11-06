import { beforeEach, describe, expect, it } from 'vitest';
import { useEditor } from './store';
import { createDocument } from '../domain/document';

describe('editor document commands', () => {
  beforeEach(() => {
    useEditor.getState().setDocument(createDocument());
  });

  it('selects a board hole without drawing in select mode', () => {
    useEditor.getState().startWire({ column: 2, row: 4 });
    expect(useEditor.getState().selectedHole).toEqual({ column: 2, row: 4 });
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });

  it('allows starting, resuming, deleting, undoing and redoing a partial wire', () => {
    useEditor.getState().setTool('wire');
    useEditor.getState().startWire({ column: 2, row: 4 });
    const id = useEditor.getState().document.wires[0].id;
    expect(useEditor.getState().activeWireId).toBe(id);
    expect(useEditor.getState().extendActiveWire('forward', 4)).toBe(true);
    expect(useEditor.getState().document.wires[0].points).toHaveLength(3);
    useEditor.getState().finishWire();
    expect(useEditor.getState().activeWireId).toBeNull();
    useEditor.getState().resumeWire(id);
    expect(useEditor.getState().activeWireId).toBe(id);
    useEditor.getState().deleteWire(id);
    expect(useEditor.getState().document.wires).toHaveLength(0);
    useEditor.getState().undo();
    expect(useEditor.getState().document.wires).toHaveLength(1);
    useEditor.getState().redo();
    expect(useEditor.getState().document.wires).toHaveLength(0);
  });

  it('renames the project without mutating the previous document history', () => {
    const initial = useEditor.getState().document.name;
    useEditor.getState().renameProject('Test board');
    expect(useEditor.getState().document.name).toBe('Test board');
    useEditor.getState().undo();
    expect(useEditor.getState().document.name).toBe(initial);
  });
});
