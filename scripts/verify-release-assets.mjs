#!/usr/bin/env node
/**
 * Verify native installers and guard against accidental source/archive releases.
 * Actions workflow artifacts use ZIP internally; public assets are direct binaries.
 */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, openSync, readSync, closeSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2];
const dist = join(root, 'dist');
const limits = { windows: {folder:'src-tauri/target/release/bundle/nsis',ext:'.exe'},
  macos: {folder:'src-tauri/target/release/bundle/dmg',ext:'.dmg'} };

function fail(message) { throw new Error(message); }
function checkFrontend() {
  if (!existsSync(dist)) fail('Missing production frontend dist/');
  let assets = 0;
  const visit = folder => {
    for (const entry of readdirSync(folder, {withFileTypes:true})) {
      const file = join(folder,entry.name);
      if (entry.isSymbolicLink()) fail('Symlinks are not allowed in frontend bundle: ' + file);
      if (entry.isDirectory()) { visit(file); continue; }
      if (!entry.isFile()) fail('Unexpected frontend entry: ' + file);
      if (/\.(?:map|ts|tsx|rs|zip|tar|gz|7z|pdb)$/i.test(entry.name) ||
          entry.name.endsWith('.d.ts')) fail('Raw source/debug/archive file in frontend: ' + file);
      if (entry.name.endsWith('.js') && !/^vendor(?:-|\.js$)/.test(entry.name)) {
        if (!readFileSync(file,'utf8').startsWith('/* eddycraft-obfuscated-v1 */')) {
          fail('First-party JavaScript was not obfuscated: '+file);
        }
      }
      assets++;
    }
  };
  visit(dist);
  if (!assets || !existsSync(join(dist, 'index.html'))) fail('Production frontend missing index.html');
  return assets;
}
function verifyFile(file, ext) {
  const st = lstatSync(file);
  if (!st.isFile() || st.isSymbolicLink()) fail('Installer must be a regular file: ' + file);
  if (!basename(file).toLowerCase().endsWith(ext)) fail('Wrong installer extension: ' + file);
  if (st.size < 1_000_000) fail('Installer appears too small: ' + file);
  const fd = openSync(file, 'r');
  try {
    if (ext === '.exe') {
      const header = Buffer.alloc(2);
      if (readSync(fd, header, 0, 2, 0) !== 2 || header.toString('ascii') !== 'MZ') {
        fail('Windows installer is not a PE executable: ' + file);
      }
    } else if (ext === '.dmg') {
      const trailer = Buffer.alloc(4);
      if (readSync(fd, trailer, 0, 4, st.size - 512) !== 4 || trailer.toString('ascii') !== 'koly') {
        fail('macOS installer is not a UDIF disk image: ' + file);
      }
    }
  } finally { closeSync(fd); }
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  return { name:basename(file), bytes:st.size, sha256:hash };
}
/** Select only the versioned Tauri installer. Sidecar files and stale outputs
 * are never selected, and two installers for the same version are ambiguous.
 * Only the selected file is copied into a dedicated publication directory. */
export function selectInstaller(folder, ext, version, product = 'EddyCraft') {
  if (!existsSync(folder)) fail('Installer folder missing: ' + folder);
  const entries = readdirSync(folder, {withFileTypes:true});
  const prefix = product + '_' + version + '_';
  const matching = entries.filter(entry =>
    entry.name.startsWith(prefix) && entry.name.toLowerCase().endsWith(ext));
  if (matching.length !== 1 || !matching[0].isFile()) {
    fail('Expected exactly one ' + prefix + '*' + ext +
      ' installer in ' + folder + '; found ' + matching.length +
      '. Entries: ' + (entries.map(e=>e.name).join(', ') || '(empty)'));
  }
  return join(folder, matching[0].name);
}
function exactlyOneInstaller(folder, ext, version) {
  return verifyFile(selectInstaller(folder,ext,version), ext);
}
function stageInstaller(platform, from, name) {
  const stage = join(root,'release-assets',platform);
  rmSync(stage,{recursive:true,force:true});
  mkdirSync(stage,{recursive:true});
  copyFileSync(from,join(stage,name));
  return stage;
}
function assertVersion() {
  const pkg = JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  const conf = JSON.parse(readFileSync(join(root,'src-tauri/tauri.conf.json'),'utf8'));
  const cargo = readFileSync(join(root,'src-tauri/Cargo.toml'),'utf8');
  const cargoVersion = cargo.match(/\[package\][\s\S]*?\nversion\s*=\s*"([^"]+)"/)?.[1];
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version) ||
      pkg.version !== conf.version || pkg.version !== cargoVersion) {
    fail('Inconsistent npm/Cargo/Tauri version');
  }
  return pkg.version;
}
function publish() {
  const version = assertVersion();
  if (!process.env.GITHUB_SHA || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA)) {
    fail('Missing immutable source commit GITHUB_SHA');
  }
  const distribution = join(root,'distribution');
  const windows = exactlyOneInstaller(join(distribution,'windows'),'.exe',version);
  const assets = [{...windows,path:'windows/'+windows.name}];
  const includeMac = process.env.INCLUDE_MACOS === 'true';
  if (process.env.INCLUDE_MACOS !== 'true' && process.env.INCLUDE_MACOS !== 'false') {
    fail('INCLUDE_MACOS must be explicitly true or false');
  }
  if (includeMac) {
    const macos = exactlyOneInstaller(join(distribution,'macos'),'.dmg',version);
    assets.push({...macos,path:'macos/'+macos.name});
  } else if (existsSync(join(distribution,'macos'))) {
    fail('Unexpected macOS artifact when macOS was not requested');
  }
  const manifest = { version, sourceCommit:process.env.GITHUB_SHA, assets };
  writeFileSync(join(distribution,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  writeFileSync(join(distribution,'SHA256SUMS.txt'),
    assets.map(a=>a.sha256+'  '+a.name).join('\n')+'\n');
  console.log('Verified public release assets:',assets.map(a=>a.name).join(', '));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
try {
  if (platform === 'windows' || platform === 'macos') {
    checkFrontend();
    const version = assertVersion();
    const {folder,ext} = limits[platform];
    const sourceDir = join(root,folder);
    const selected = selectInstaller(sourceDir,ext,version);
    const file = verifyFile(selected,ext);
    const stage = stageInstaller(platform,selected,file.name);
    console.log('Verified and staged native binary installer:',file.name,file.bytes,'bytes ->',stage);
  } else if (platform === 'publish') {
    publish();
  } else {
    fail('Usage: node scripts/verify-release-assets.mjs <windows|macos|publish>');
  }
} catch(error) {
  console.error('RELEASE BLOCKED:',error.message);
  process.exitCode = 1;
}
}
