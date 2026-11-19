import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=(path)=>readFileSync(resolve(root,path),'utf8');
test('npm, Tauri and Cargo package versions agree',()=>{
  const pkg=JSON.parse(read('package.json'));
  const tauri=JSON.parse(read('src-tauri/tauri.conf.json'));
  const cargo=read('src-tauri/Cargo.toml').match(/\[package\][\s\S]*?\nversion\s*=\s*"([^"]+)"/)?.[1];
  assert.match(pkg.version,/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/);
  assert.equal(pkg.version,tauri.version);
  assert.equal(pkg.version,cargo);
});
test('the 3D Build Guide tab ships in the production renderer',()=>{
  const app=read('src/app/App.tsx');
  assert.match(app,/aria-selected=\{guideOpen\}/);
  assert.doesNotMatch(app,/import\.meta\.env\.DEV\s*&&\s*<button[^>]*aria-selected=\{guideOpen\}/);
});
