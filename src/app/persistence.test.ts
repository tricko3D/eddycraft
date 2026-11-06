import { describe, expect, it } from 'vitest';
import { createDocument } from '../domain/document';
import { isDocumentDirty } from './store';

describe('unsaved document detection', () => {
  it('starts clean, detects a rename and becomes clean again when undone', () => {
    const doc = createDocument();
    const snapshot = JSON.stringify(doc);
    expect(isDocumentDirty({ document: doc, savedSnapshot: snapshot })).toBe(false);
    expect(isDocumentDirty({ document: { ...doc, name: 'Edited' }, savedSnapshot: snapshot })).toBe(true);
    expect(isDocumentDirty({ document: doc, savedSnapshot: snapshot })).toBe(false);
  });
});
