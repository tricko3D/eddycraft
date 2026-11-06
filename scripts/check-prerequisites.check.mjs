import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupportedMsvcHost, rustHostFromVersion, runDoctor } from './check-prerequisites.mjs';

test('extracts the stable host from rustc version output', () => {
  assert.equal(rustHostFromVersion('rustc 1.91.0\nhost: x86_64-pc-windows-msvc\nrelease: 1.91.0'), 'x86_64-pc-windows-msvc');
  assert.equal(rustHostFromVersion('unknown'), null);
});

test('accepts Windows MSVC targets, not GNU targets', () => {
  assert.equal(isSupportedMsvcHost('x86_64-pc-windows-msvc'), true);
  assert.equal(isSupportedMsvcHost('aarch64-pc-windows-msvc'), true);
  assert.equal(isSupportedMsvcHost('x86_64-pc-windows-gnu'), false);
});

test('missing cargo fails without trying to run Tauri', () => {
  const originalError = console.error;
  const originalLog = console.log;
  console.error = () => {};
  console.log = () => {};
  try {
    const status = runDoctor({
      platform: 'win32',
      run: () => ({ ok: false, output: '', error: 'not found' }),
      exists: () => false,
      home: 'C:\\Users\\tester',
      env: {},
    });
    assert.equal(status, 1);
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
});

test('healthy Windows dependencies succeed', () => {
  const originalError = console.error;
  const originalLog = console.log;
  console.error = () => {};
  console.log = () => {};
  try {
    const status = runDoctor({
      platform: 'win32',
      exists: () => true,
      run: (command) => {
        if (command === 'cargo') return { ok: true, output: 'cargo 1.91.0', error: '' };
        if (command === 'rustc') return { ok: true, output: 'host: x86_64-pc-windows-msvc', error: '' };
        return { ok: true, output: 'C:\\VS', error: '' };
      },
      env: {},
    });
    assert.equal(status, 0);
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
});
