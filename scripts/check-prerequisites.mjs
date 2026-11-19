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

export function isSupportedMacHost(host) {
  return typeof host === 'string' && /^(aarch64|x86_64)-apple-darwin$/.test(host);
}

function exec(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true });
  return {
    ok: result.status === 0,
    output: (result.stdout ?? '').trim(),
    error: (result.stderr ?? '').trim(),
  };
}

export function runDoctor({ platform = process.platform, run = exec, exists = existsSync, home = homedir(), env = process.env, nodeVersion = process.versions.node } = {}) {
  let failures = 0;
  console.log('\nEddyCraft development prerequisites\n');
  const nodeMajor = Number(nodeVersion.split('.')[0]);
  if (nodeMajor < 22) {
    console.error('[MISSING] Node.js 22+ is required (detected ' + nodeVersion + ')');
    failures += 1;
  } else {
    console.log('[OK] Node.js ' + nodeVersion);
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
      if (platform === 'win32')
        console.error('Install Rust and Cargo with: winget install --id Rustlang.Rustup');
      else
        console.error('Install Rust via https://rustup.rs, then restart Terminal.');
      console.error('Or visit https://rust-lang.org/tools/install/');
    }
    failures += 1;
  } else {
    console.log('[OK] ' + cargo.output);
    if (platform === 'win32' || platform === 'darwin') {
      const compiler = run('rustc', ['-vV']);
      const host = compiler.ok ? rustHostFromVersion(compiler.output) : null;
      const supported = platform === 'win32' ? isSupportedMsvcHost(host) : isSupportedMacHost(host);
      if (!supported) {
        console.error('[MISSING] Native Rust target host required. Detected: ' + (host ?? 'unknown'));
        console.error(platform === 'win32'
          ? 'Run: rustup default stable-msvc'
          : 'Run: rustup default stable, using your Mac architecture');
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
  } else if (platform === 'darwin') {
    const tools = run('xcode-select', ['-p']);
    if (!tools.ok || !tools.output) {
      console.error('[MISSING] macOS Xcode Command Line Tools are required.');
      console.error('Run: xcode-select --install');
      failures += 1;
    } else {
      console.log('[OK] Apple developer command-line tools at ' + tools.output);
    }
    const clang = run('clang', ['--version']);
    if (!clang.ok) {
      console.error('[MISSING] Apple Clang compiler not available. Check Xcode Command Line Tools.');
      failures += 1;
    } else {
      console.log('[OK] Apple Clang available');
    }
    console.log('[INFO] EddyCraft uses WKWebView on macOS; WebView2 and MSVC are not required.');
  } else {
    console.log('[INFO] This platform has not been verified for EddyCraft desktop builds.');
  }

  if (failures) {
    console.error('\n' + failures + ' prerequisite(s) need attention. See docs/windows-setup.md or docs/macos-setup.md.\n');
    return 1;
  }

  console.log('\nNative prerequisites look ready. You can run npm run tauri:dev.\n');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runDoctor();
}
