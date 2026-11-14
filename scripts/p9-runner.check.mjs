import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const script=fileURLToPath(new URL('./p9-runner.sh',import.meta.url));
function run({arch='aarch64',probe='0',action='start',input='',build='0',registration='0',info='0'}={}) {
  // The runner can mount /tmp with noexec. The mock must be executable.
  const dir=mkdtempSync(fileURLToPath(new URL('../.protobo runner ',import.meta.url)));
  const log=join(dir,'calls.jsonl');
  writeFileSync(join(dir,'docker'),`#!/bin/sh
exec node "$(dirname "$0")/mock-docker.cjs" "$@"
`,{mode:0o755});
  writeFileSync(join(dir,'mock-docker.cjs'),`const fs=require('node:fs');
const args=process.argv.slice(2);
fs.appendFileSync(process.env.MOCK_LOG,JSON.stringify({args,platform:process.env.PROTOBO_RUNNER_PLATFORM,name:process.env.PROTOBO_RUNNER_NAME,token:process.env.RUNNER_TOKEN==='test-registration-token'})+'\\n');
if(args[0]==='info') {console.log(process.env.MOCK_ARCH);process.exit(Number(process.env.MOCK_INFO));}
if(args.includes('build')) process.exit(Number(process.env.MOCK_BUILD));
if(args.includes('--entrypoint')) process.exit(Number(process.env.MOCK_PROBE));
if(args.at(-1)==='register') process.exit(Number(process.env.MOCK_REGISTER));
`);
  try {
    const result=spawnSync('bash',[script,action],{encoding:'utf8',input,env:{...process.env,
      PATH:dir+':'+process.env.PATH,MOCK_LOG:log,MOCK_ARCH:arch,MOCK_PROBE:probe,
      MOCK_BUILD:build,MOCK_REGISTER:registration,MOCK_INFO:info,RUNNER_TOKEN:''}});
    let calls=[];
    try {calls=readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));}catch{}
    return {...result,calls};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
const options={skip:process.platform==='win32'};
test('Mac ARM64 reuses registration and starts the Compose service',options,()=>{
  const r=run();assert.equal(r.status,0,r.stderr);
  assert.equal(r.calls.at(-1).platform,'linux/arm64');
  assert.ok(r.calls.at(-1).args.includes('protobo-p9-ci-mac-arm64'));
  assert.match(r.calls.at(-1).name,/^protobo-p9-mac-.+-arm64$/);
  assert.deepEqual(r.calls.at(-1).args.slice(-2),['up','runner']);
  assert.ok(!r.calls.some(c=>c.token));
});
test('Intel Mac selects amd64 independently from Windows state',options,()=>{
  const r=run({arch:'x86_64'});assert.equal(r.status,0);
  assert.equal(r.calls.at(-1).platform,'linux/amd64');
  assert.ok(r.calls.at(-1).args.includes('protobo-p9-ci-mac-amd64'));
});
test('first setup removes token before the persistent service starts',options,()=>{
  const r=run({probe:'1',input:'test-registration-token\n'});assert.equal(r.status,0,r.stderr);
  const registration=r.calls.find(c=>c.args.at(-1)==='register');
  assert.equal(registration.token,true);assert.ok(registration.args.includes('--rm'));
  assert.equal(r.calls.at(-1).token,false);
  assert.ok(!JSON.stringify(r.calls.map(c=>c.args)).includes('test-registration-token'));
  assert.ok(!r.stdout.includes('test-registration-token'));
});
test('Docker failure is not interpreted as missing registration',options,()=>{
  const r=run({probe:'125'});assert.equal(r.status,125);
  assert.ok(!r.calls.some(c=>c.args.includes('up') || c.args.includes('register')));
});
test('failed registration never starts the service',options,()=>{
  const r=run({probe:'1',input:'test-registration-token\n',registration:'1'});
  assert.notEqual(r.status,0);assert.ok(!r.calls.some(c=>c.args.includes('up')));
});
test('empty token is rejected',options,()=>{
  const r=run({probe:'1',input:'   \n'});assert.notEqual(r.status,0);
  assert.ok(!r.calls.some(c=>c.args.includes('register')));
});
test('stop and status do not build or register',options,()=>{
  for(const action of ['stop','status']) {
    const r=run({action});assert.equal(r.status,0);
    assert.equal(r.calls.length,2);assert.ok(!r.calls.some(c=>c.args.includes('build')));
  }
});
test('build failures stop setup',options,()=>{
  const r=run({build:'1'});assert.notEqual(r.status,0);assert.equal(r.calls.length,2);
});
test('unknown architecture and unavailable daemon stop setup',options,()=>{
  assert.notEqual(run({arch:'riscv64'}).status,0);
  assert.notEqual(run({info:'1'}).status,0);
});
