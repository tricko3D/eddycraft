#!/usr/bin/env node
/** One-command native macOS build. Do not let a Windows host silently produce
 * an NSIS installer when someone requested a Mac .app/.dmg. */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function macBuildPlan(platform = process.platform) {
  if (platform !== 'darwin') return null;
  // Generate icon.icns BEFORE Cargo tests. Tauri's macOS configuration
  // may be inspected by the native build script even in test mode.
  return [
    ['npm', ['run', 'doctor']],
    ['npm', ['run', 'tauri:icon']],
    ['npm', ['run', 'test:local']],
    ['npm', ['run', 'tauri:build', '--', '--config', 'src-tauri/tauri.macos.conf.json']],
  ];
}

export function runMacBuild({
  platform = process.platform, run = spawnSync, print = console.error,
} = {}) {
  const plan = macBuildPlan(platform);
  if (!plan) {
    print('EddyCraft macOS .app/.dmg bundles must be built on a Mac.');
    return 1;
  }
  for (const [command, args] of plan) {
    const result = run(command, args, { stdio: 'inherit', shell: false });
    if (result.error || result.status !== 0) {
      print(result.error
        ? `Build failed: ${result.error.message}`
        : `Build stopped after: ${command} ${args.join(' ')}`);
      return result.status || 1;
    }
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runMacBuild();
}
