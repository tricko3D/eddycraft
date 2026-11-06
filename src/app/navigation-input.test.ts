import { describe, expect, it } from 'vitest';
import {
  NAVIGATION_INPUT_KEY, defaultNavigationInput, loadNavigationPreference,
  resolveNavigationInput, storeNavigationPreference,
} from './navigation-input';

describe('native-assisted mouse and trackpad navigation', () => {
  it('defaults to Auto and uses platform fallback only if detection is unavailable', () => {
    expect(loadNavigationPreference(() => null)).toBe('auto');
    expect(defaultNavigationInput('MacIntel')).toBe('trackpad');
    expect(defaultNavigationInput('Win32')).toBe('mouse');
    expect(resolveNavigationInput('auto', null, 'MacIntel')).toBe('trackpad');
    expect(resolveNavigationInput('auto', {available:false,hasMouse:false,hasTrackpad:false}, 'Win32')).toBe('mouse');
  });
  it('uses native trackpad detection on Windows laptops and MacBooks', () => {
    const trackpad = { available:true, hasMouse:false, hasTrackpad:true };
    expect(resolveNavigationInput('auto', trackpad, 'Win32')).toBe('trackpad');
    expect(resolveNavigationInput('auto', trackpad, 'MacIntel')).toBe('trackpad');
  });
  it('restores original mouse mapping if an identifiable mouse is present', () => {
    const external = {available:true,hasMouse:true,hasTrackpad:true};
    expect(resolveNavigationInput('auto', external, 'MacIntel')).toBe('mouse');
    expect(resolveNavigationInput('auto', external, 'Win32')).toBe('mouse');
  });
  it('retains manual overrides when both input devices are connected', () => {
    const both = {available:true,hasMouse:true,hasTrackpad:true};
    expect(resolveNavigationInput('trackpad',both,'Win32')).toBe('trackpad');
    expect(resolveNavigationInput('mouse',both,'MacIntel')).toBe('mouse');
  });
  it('reads and writes the saved preference, tolerating blocked storage', () => {
    const values = new Map<string,string>();
    storeNavigationPreference('trackpad',(key,value)=>values.set(key,value));
    expect(values.get(NAVIGATION_INPUT_KEY)).toBe('trackpad');
    expect(loadNavigationPreference(key=>values.get(key)??null)).toBe('trackpad');
    expect(loadNavigationPreference(()=> 'invalid')).toBe('auto');
    expect(loadNavigationPreference(()=>{ throw Error('blocked'); })).toBe('auto');
    expect(()=>storeNavigationPreference('mouse',()=>{ throw Error('blocked'); })).not.toThrow();
  });
});
