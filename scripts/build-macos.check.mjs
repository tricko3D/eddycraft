import test from 'node:test';
import assert from 'node:assert/strict';
import { macBuildPlan, runMacBuild } from './build-macos.mjs';

test('builds on macOS with checks, desktop icons and native installer bundles',()=>{
  assert.deepEqual(macBuildPlan('darwin'),[
    ['npm',['run','doctor']],
    ['npm',['run','tauri:icon']],
    ['npm',['run','test:local']],
    ['npm',['run','tauri:build','--','--config','src-tauri/tauri.macos.conf.json']],
  ]);
  assert.equal(macBuildPlan('win32'),null);
});
test('fails safely before any command on non-macOS hosts',()=>{
  let called=false;
  assert.equal(runMacBuild({platform:'win32',run:()=>{called=true;return {status:0};},
    print:()=>{}}),1);
  assert.equal(called,false);
});
test('stops on failing prerequisites before generating icons or packaging',()=>{
  const calls=[];
  const code=runMacBuild({
    platform:'darwin',
    run:(command,args)=>{
      calls.push([command,args]);
      return {status:2};
    },
    print:()=>{},
  });
  assert.equal(code,2);
  assert.equal(calls.length,1);
});
test('runs through when all prerequisites and checks pass',()=>{
  let count=0;
  const code=runMacBuild({
    platform:'darwin',
    run:()=>{count++;return {status:0};},
    print:()=>{},
  });
  assert.equal(code,0);
  assert.equal(count,4);
});
