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

test('public desktop releases cannot expose the custom Tauri developer inspector',()=>{
  const cargo=read('src-tauri/Cargo.toml');
  const native=read('src-tauri/src/lib.rs');
  const entry=read('src/main.tsx');
  const vite=read('vite.config.ts');

  // The production Rust dependency must not enable Tauri's devtools feature.
  assert.doesNotMatch(cargo,/^\s*tauri\s*=\s*\{[^\n]*\bdevtools\b/m);
  assert.doesNotMatch(native,/\bopen_devtools\s*\(|\bopen_proto_devtools\b/);
  assert.doesNotMatch(entry,/devtools-shortcut|installDevtoolsShortcut|open_proto_devtools/);
  assert.match(vite,/sourcemap:\s*false/);
});

test('release builds obfuscate first-party JavaScript after Vite',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.match(pkg.scripts.build,/vite build && node scripts\/obfuscate-build\.mjs/);
  assert.match(read('vite.config.ts'),/manualChunks\(id\)/);
  assert.match(read('scripts/verify-release-assets.mjs'),/eddycraft-obfuscated-v1/);
});
