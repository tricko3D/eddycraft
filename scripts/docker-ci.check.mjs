import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runnerCommand} from './docker-ci.mjs';

test('Windows npm runner uses the existing PowerShell Docker launcher',()=>{
  const plan=runnerCommand('win32','run','C:/protobo');
  assert.equal(plan.command,'powershell.exe');
  assert.ok(plan.args.some(arg=>arg.endsWith('p9-runner.ps1')));
  assert.equal(plan.args.at(-1),'start');
});
test('WSL/Linux/macOS reuse the existing Bash runner',()=>{
  for(const platform of ['linux','darwin']){
    const plan=runnerCommand(platform,'start','/repo');
    assert.equal(plan.command,'bash');
    assert.ok(plan.args[0].endsWith('p9-runner.sh'));
    assert.equal(plan.args.at(-1),'start');
  }
});
test('stop and status map to their runner actions',()=>{
  for(const action of ['stop','status']){
    assert.equal(runnerCommand('win32',action,'C:/repo').args.at(-1),action);
    assert.equal(runnerCommand('linux',action,'/repo').args.at(-1),action);
  }
});
test('unrecognized actions are rejected before touching Docker',()=>{
  assert.throws(()=>runnerCommand('linux','delete','/repo'),/Usage/);
});
