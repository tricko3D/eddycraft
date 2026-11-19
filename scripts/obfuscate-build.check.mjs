import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {obfuscateJavaScript,obfuscateProductionBuild,BUNDLE_MARKER} from './obfuscate-build.mjs';

test('obfuscated code still executes correctly',()=>{
  const original='function secret(x){return x*3+7} globalThis.answer=secret(5);';
  const result=obfuscateJavaScript(original);
  assert.ok(result.startsWith(BUNDLE_MARKER));
  assert.notEqual(result,original);
  const globals={};
  vm.runInNewContext(result,globals,{timeout:5000});
  assert.equal(globals.answer,22);
});
test('obfuscates application chunks but not vendor chunks',()=>{
  const root=mkdtempSync(join(tmpdir(),'eddycraft-protected-build-'));
  try{
    const dir=join(root,'dist','assets');mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,'index-test.js'),'globalThis.answer=12;');
    writeFileSync(join(dir,'vendor-test.js'),'globalThis.vendor="react";');
    obfuscateProductionBuild(root);
    assert.ok(readFileSync(join(dir,'index-test.js'),'utf8').startsWith(BUNDLE_MARKER));
    assert.equal(readFileSync(join(dir,'vendor-test.js'),'utf8'),'globalThis.vendor="react";');
    assert.throws(()=>obfuscateProductionBuild(root),/Already obfuscated/);
  }finally{rmSync(root,{recursive:true,force:true});}
});
