import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupportedMsvcHost, isSupportedMacHost, rustHostFromVersion, runDoctor } from './check-prerequisites.mjs';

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
      nodeVersion: '22.0.0',
    });
    assert.equal(status, 0);
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
});

test('accepts Apple Silicon and Intel Rust macOS hosts', () => {
  assert.equal(isSupportedMacHost('aarch64-apple-darwin'), true);
  assert.equal(isSupportedMacHost('x86_64-apple-darwin'), true);
  assert.equal(isSupportedMacHost('x86_64-pc-windows-msvc'), false);
});

test('healthy macOS toolchain passes native prerequisite checks', () => {
  const oldError = console.error;
  const oldLog = console.log;
  console.error = () => {};
  console.log = () => {};
  try {
    const status = runDoctor({
      platform:'darwin',
      nodeVersion:'22.0.0',
      run:(command) => {
        if (command === 'cargo') return {ok:true,output:'cargo 1.91.0',error:''};
        if (command === 'rustc') return {
          ok:true,output:'rustc 1.91.0\nhost: aarch64-apple-darwin',error:'',
        };
        if (command === 'xcode-select') return {ok:true,output:'/Library/Developer/CommandLineTools',error:''};
        if (command === 'clang') return {ok:true,output:'Apple clang 17.0',error:''};
        throw new Error('Unexpected command ' + command);
      },
    });
    assert.equal(status,0);
  } finally {
    console.error = oldError;
    console.log = oldLog;
  }
});

test('macOS without command line developer tools fails before Tauri', () => {
  const oldError = console.error;
  const oldLog = console.log;
  console.error = () => {};
  console.log = () => {};
  try {
    const status = runDoctor({
      platform:'darwin',
      run:(command) => {
        if (command === 'cargo') return {ok:true,output:'cargo 1.91.0',error:''};
        if (command === 'rustc') return {
          ok:true,output:'host: x86_64-apple-darwin',error:'',
        };
        return {ok:false,output:'',error:'missing'};
      },
    });
    assert.equal(status,1);
  } finally {
    console.error = oldError;
    console.log = oldLog;
  }
});
