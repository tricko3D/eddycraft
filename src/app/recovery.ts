import { invoke } from '@tauri-apps/api/core';
import type { ProjectDocument } from '../domain/document';

export const RECOVERY_DEBOUNCE_MS = 650;

// Serialize all writes, even when a former native write is still in flight.
// Consequently an older snapshot cannot overwrite a newer one.
let recoveryWrites: Promise<void> = Promise.resolve();

export function writeRecoverySnapshot(document: ProjectDocument): Promise<void> {
  const projectId = document.id;
  const contents = JSON.stringify(document, null, 2);
  const request = recoveryWrites
    .catch(() => undefined)
    .then(() => invoke<void>('write_recovery_snapshot', { projectId, contents }));
  recoveryWrites = request.then(() => undefined, () => undefined);
  return request;
}
