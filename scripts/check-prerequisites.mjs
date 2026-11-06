#!/usr/bin/env node
/**
 * Fast, actionable Windows development prerequisite checks.
 * Runs before Tauri commands, not before frontend-only development.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function rustHostFromVersion(output) {
  return output.split(/\r?\n/).find(line => line.startsWith('host: '))?.slice(6).trim() ?? null;
}

export function isSupportedMsvcHost(host) {
  return typeof host === 'string' && /^(x86_64|aarch64|i686)-pc-windows-msvc$/.test(host);
}

function exec(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true });
  return {
    ok: result.status === 0,
    output: (result.stdout ?? '').trim(),
    error: (result.stderr ?? '').trim(),
  };
}

export function runDoctor({ platform = process.platform, run = exec, exists = existsSync, home = homedir(), env = process.env } = {}) {
  let failures = 0;
  console.log('\nProtoCad development prerequisites\n');
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 22) {
    console.error('[MISSING] Node.js 22+ is required (detected ' + process.versions.node + ')');
    failures += 1;
  } else {
    console.log('[OK] Node.js ' + process.versions.node);
  }

  const cargo = run('cargo', ['--version']);
  if (!cargo.ok) {
    console.error('[MISSING] cargo was not found on PATH.');
    const cargoExe = join(home, '.cargo', 'bin', platform === 'win32' ? 'cargo.exe' : 'cargo');
    if (exists(cargoExe)) {
      console.error('Rust appears to be installed. Close and reopen PowerShell or your terminal.');
      if (platform === 'win32') {
        console.error('For this PowerShell session: $env:Path += ";$env:USERPROFILE\\.cargo\\bin"');
      }
    } else {
      console.error('Install Rust and Cargo with: winget install --id Rustlang.Rustup');
      console.error('Or visit https://rust-lang.org/tools/install/');
    }
    failures += 1;
  } else {
    console.log('[OK] ' + cargo.output);
    if (platform === 'win32') {
      const compiler = run('rustc', ['-vV']);
      const host = compiler.ok ? rustHostFromVersion(compiler.output) : null;
      if (!isSupportedMsvcHost(host)) {
        console.error('[MISSING] Rust MSVC host toolchain required. Detected: ' + (host ?? 'unknown'));
        console.error('Run: rustup default stable-msvc');
        failures += 1;
      } else {
        console.log('[OK] Rust target host ' + host);
      }
    }
  }

  if (platform === 'win32') {
    const installDir = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const vswhere = join(installDir, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    if (exists(vswhere)) {
      const vs = run(vswhere, [
        '-latest', '-products', '*', '-requires',
        'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-property', 'installationPath',
      ]);
      if (!vs.ok || !vs.output) {
        console.error('[MISSING] MSVC C++ build tools not detected.');
        console.error('Install Visual Studio Build Tools, workload: Desktop development with C++ (and Windows SDK).');
        console.error('https://visualstudio.microsoft.com/visual-cpp-build-tools/');
        failures += 1;
      } else {
        console.log('[OK] Microsoft C++ toolchain detected at ' + vs.output);
      }
    } else {
      console.log('[CHECK] Could not locate Visual Studio Installer.');
      console.log('Tauri needs the Desktop development with C++ workload and Windows SDK.');
      console.log('https://visualstudio.microsoft.com/visual-cpp-build-tools/');
    }
    console.log('[INFO] Microsoft Edge WebView2 Runtime is also required (normally already installed on Windows 10/11).');
  } else {
    console.log('[INFO] ProtoCad is Windows-first. Other platforms are not verified.');
  }

  if (failures) {
    console.error('\n' + failures + ' prerequisite(s) need attention. See docs/windows-setup.md.\n');
    return 1;
  }

  console.log('\nNative prerequisites look ready. You can run npm run tauri:dev.\n');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runDoctor();
}
