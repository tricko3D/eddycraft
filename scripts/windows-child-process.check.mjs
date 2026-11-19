import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const read=path=>readFileSync(resolve(root,path),'utf8');
const runtime=[
  'src-tauri/src/assets/catalog.rs',
  'src-tauri/src/assets/convert.rs',
  'src-tauri/src/input_devices.rs',
  'src-tauri/src/kicad/importer.rs',
];

test('Windows native external commands cannot open console windows',()=>{
  const wrapper=read('src-tauri/src/child_process.rs');
  assert.match(wrapper,/std::os::windows::process::CommandExt/);
  assert.match(wrapper,/CREATE_NO_WINDOW:\s*u32\s*=\s*0x08000000/);
  assert.match(wrapper,/child\.creation_flags\(CREATE_NO_WINDOW\)/);
  assert.match(read('src-tauri/src/lib.rs'),/mod child_process;/);
  for(const path of runtime) {
    const source=read(path);
    assert.doesNotMatch(source,/\bCommand::new\s*\(/,path+' bypasses no-console wrapper');
    assert.match(source,/crate::child_process::command\s*\(/,path);
  }
});

test('desktop entry point has GUI subsystem and print command is silent',()=>{
  assert.match(read('src-tauri/src/main.rs'),/windows_subsystem\s*=\s*"windows"/);
  assert.match(read('src-tauri/src/placement_print.rs'),/creation_flags\(0x08000000\)/);
});
