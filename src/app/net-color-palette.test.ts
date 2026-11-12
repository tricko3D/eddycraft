import {describe,it,expect} from 'vitest';
import {NET_COLOR_SWATCHES} from './net-color-palette';

describe('expanded wire insulation swatches',()=>{
  it('provides a broad, unique conventional palette with valid six-digit hex colours',()=>{
    const names=NET_COLOR_SWATCHES.map(entry=>entry.name);
    const values=NET_COLOR_SWATCHES.map(entry=>entry.hex);
    expect(names.length).toBeGreaterThanOrEqual(20);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(values).size).toBe(values.length);
    for(const conventional of ['Black','White','Red','Yellow','Green','Blue','Orange','Brown'])
      expect(names).toContain(conventional);
    for(const entry of NET_COLOR_SWATCHES){
      expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(typeof entry.darkText).toBe('boolean');
    }
  });
});
