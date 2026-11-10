import {describe,it,expect} from 'vitest';
import {NET_COLOR_SWATCHES} from './net-color-palette';

describe('named electrical net colour swatches',()=>{
  it('has ten unique conventional colours with valid six-digit hex',()=>{
    expect(NET_COLOR_SWATCHES.map(entry=>entry.name)).toEqual([
      'Yellow','Green','Blue','White','Gray','Purple',
      'Black','Orange','Red','Brown',
    ]);
    expect(new Set(NET_COLOR_SWATCHES.map(entry=>entry.hex)).size).toBe(10);
    for(const entry of NET_COLOR_SWATCHES)
      expect(entry.hex).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
