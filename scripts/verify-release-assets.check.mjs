import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { selectInstaller } from './verify-release-assets.mjs';

const version='0.3.0-beta.1.1';
test('selects the matching native DMG without confusing sidecar files',()=>{
  const root=mkdtempSync(join(tmpdir(),'eddycraft-dmg-test-'));
  try {
    const folder=join(root,'dmg');
    mkdirSync(folder);
    writeFileSync(join(folder,'.DS_Store'),'sidecar');
    writeFileSync(join(folder,'EddyCraft_0.3.0-beta.1_aarch64.dmg'),'stale build');
    const target='EddyCraft_'+version+'_aarch64.dmg';
    writeFileSync(join(folder,target),'new build');
    writeFileSync(join(folder,'dmg-helper.txt'),'sidecar');
    assert.equal(basename(selectInstaller(folder,'.dmg',version)),target);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
test('selects only the current Windows installer version',()=>{
  const root=mkdtempSync(join(tmpdir(),'eddycraft-exe-test-'));
  try {
    const target='EddyCraft_'+version+'_x64-setup.exe';
    writeFileSync(join(root,target),'new build');
    writeFileSync(join(root,'EddyCraft_0.3.0-beta.1_x64-setup.exe'),'stale');
    assert.equal(basename(selectInstaller(root,'.exe',version)),target);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
test('rejects multiple matching installers or missing version',()=>{
  const root=mkdtempSync(join(tmpdir(),'eddycraft-dmg-ambiguous-'));
  try {
    const target='EddyCraft_'+version+'_aarch64.dmg';
    writeFileSync(join(root,target),'test');
    writeFileSync(join(root,'EddyCraft_'+version+'_x64.dmg'),'test');
    assert.throws(()=>selectInstaller(root,'.dmg',version),/Expected exactly one/);
    assert.throws(()=>selectInstaller(root,'.dmg','9.9.9'),/Expected exactly one/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
