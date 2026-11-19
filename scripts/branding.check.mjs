import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=path=>readFileSync(resolve(root,path),'utf8');
test('EddyCraft app branding is consistent across native and web',()=>{
  assert.equal(JSON.parse(read('package.json')).name,'eddycraft');
  const tauri=JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.equal(tauri.productName,'EddyCraft');
  assert.ok(tauri.app.windows.every(window=>window.title==='EddyCraft'));
  const macos=JSON.parse(read('src-tauri/tauri.macos.conf.json'));
  assert.ok(macos.app.windows.every(window=>window.title==='EddyCraft'));
  assert.match(read('src-tauri/Cargo.toml'),/name = "eddycraft"/);
  assert.match(read('index.html'),/<title>EddyCraft<\/title>/);
  assert.match(read('src/app/StartupDialog.tsx'),/>EddyCraft<\/h1>/);
});
test('the approved vector mark is used consistently',()=>{
  const icon=read('src-tauri/icon.svg');
  assert.equal(icon,read('public/favicon.svg'));
  assert.equal(icon,read('public/eddycraft-icon.svg'));
  for(const color of ['#00513E','#F2A154','#F5F0DF']) assert.ok(icon.includes(color));
  for(const path of ['src/app/App.tsx','src/app/WindowChrome.tsx','src/app/StartupDialog.tsx','public/splashscreen.html'])
    assert.ok(read(path).includes('eddycraft-icon.svg'),path);
});
test('existing project files and saved settings keep their stable identifiers',()=>{
  assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).identifier,'dev.protobo.app');
  assert.match(read('src/app/WindowChrome.tsx'),/\.protobo/);
  assert.match(read('src-tauri/src/recovery.rs'),/\.protobo\.recovery\.json/);
  assert.match(read('src/app/App.tsx'),/protobo:native-menu/);
});
