import {describe,it,expect} from 'vitest';
import {
  THEME_PREFERENCE_KEY,loadThemePreference,parseThemePreference,
  resolveTheme,saveThemePreference,
} from './theme-preferences';

describe('Protobo display theme preference',()=>{
  it('defaults to system for missing or invalid settings',()=>{
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('night')).toBe('system');
    expect(loadThemePreference(()=>null)).toBe('system');
    expect(loadThemePreference(()=>'{bad json}')).toBe('system');
    expect(loadThemePreference(()=>{throw Error('restricted')})).toBe('system');
  });
  it('reads and writes supported modes',()=>{
    const values=new Map<string,string>();
    saveThemePreference('dark',(key,value)=>values.set(key,value));
    expect(values.get(THEME_PREFERENCE_KEY)).toBe('dark');
    expect(loadThemePreference(key=>values.get(key)??null)).toBe('dark');
    saveThemePreference('light',(key,value)=>values.set(key,value));
    expect(loadThemePreference(key=>values.get(key)??null)).toBe('light');
    expect(()=>saveThemePreference('system',()=>{throw Error('restricted')})).not.toThrow();
  });
  it('follows operating system only in System mode',()=>{
    expect(resolveTheme('system',true)).toBe('dark');
    expect(resolveTheme('system',false)).toBe('light');
    expect(resolveTheme('light',true)).toBe('light');
    expect(resolveTheme('dark',false)).toBe('dark');
  });
});
