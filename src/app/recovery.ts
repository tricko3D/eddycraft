import { invoke } from '@tauri-apps/api/core';
import type { ProjectDocument } from '../domain/document';

export const RECOVERY_DEBOUNCE_MS = 650;
export interface RecoveryEntry {
  snapshotId:string;
  projectId:string;
  name:string;
  modifiedAtMs:number;
  bytes:number;
}

// Serialize private recovery writes and individual snapshot deletions.
// A user-discarded restore point cannot be resurrected by an older queued write.
let recoveryOperations:Promise<void>=Promise.resolve();
function enqueue(operation:()=>Promise<void>):Promise<void>{
  const request=recoveryOperations.catch(()=>undefined).then(operation);
  recoveryOperations=request.then(()=>undefined,()=>undefined);
  return request;
}

export function writeRecoverySnapshot(document: ProjectDocument, checkpoint=false): Promise<void> {
  const projectId = document.id;
  const contents = JSON.stringify(document, null, 2);
  return enqueue(()=>invoke<void>('write_recovery_snapshot',{projectId,contents,checkpoint}));
}

export function discardRecoverySnapshot(snapshotId:string):Promise<void>{
  return enqueue(()=>invoke<void>('discard_recovery_snapshot',{snapshotId}));
}

export function listRecoverySnapshots():Promise<RecoveryEntry[]>{
  return invoke<RecoveryEntry[]>('list_recovery_snapshots');
}

export function readRecoverySnapshot(snapshotId:string):Promise<string>{
  return invoke<string>('read_recovery_snapshot',{snapshotId});
}
