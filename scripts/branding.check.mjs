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
test('EddyCraft owns only the .eddy extension and keeps its installed app identity',()=>{
  const config=JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.equal(config.identifier,'dev.protobo.app');
  assert.deepEqual(config.bundle.fileAssociations.map(item=>item.ext),[['eddy']]);
  assert.equal(config.bundle.fileAssociations[0].role,'Editor');
  assert.ok(config.bundle.fileAssociations[0].exportedType.identifier);
  assert.match(read('src/app/WindowChrome.tsx'),/\.eddy/);
  assert.match(read('src-tauri/src/recovery.rs'),/\.eddy\.recovery\.json/);
  assert.match(read('src/app/App.tsx'),/PROJECT_EXTENSIONS/);
  assert.doesNotMatch(read('src/app/App.tsx'),/extensions: \['protobo'\]/);
  assert.match(read('src/app/App.tsx'),/protobo:native-menu/);
});

test('native file-open handoff supports cold and running-app .eddy files',()=>{
  const native=read('src-tauri/src/lib.rs');
  const incoming=read('src-tauri/src/project_open.rs');
  const frontend=read('src/app/App.tsx');
  const cargo=read('src-tauri/Cargo.toml');
  assert.match(native,/tauri_plugin_single_instance::init/);
  assert.match(native,/RunEvent::Opened/);
  assert.match(native,/take_pending_project_open/);
  assert.match(incoming,/eddycraft:open-project/);
  assert.match(incoming,/validate_extension/);
  assert.match(frontend,/listen<string>\('eddycraft:open-project'/);
  assert.match(frontend,/confirmReplacingModifiedDocument/);
  assert.match(cargo,/tauri-plugin-single-instance\s*=\s*"2"/);
});
