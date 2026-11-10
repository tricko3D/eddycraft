import {describe,expect,it} from 'vitest';
import {contextualWCommand} from './contextual-w';

describe('selection-contextual W shortcut',()=>{
  it('moves a selected component or a group, including selections from footprints',()=>{
    expect(contextualWCommand({kind:'components',ids:['U1']})).toBe('move-component');
    expect(contextualWCommand({kind:'components',ids:['U1','J1']})).toBe('move-component');
  });
  it('enters wire editing only for a previously selected wire',()=>{
    expect(contextualWCommand({kind:'wire',id:'wire-1'})).toBe('wire');
  });
  it('starts a wire from a selected physical board hole',()=>{
    expect(contextualWCommand({kind:'hole',hole:{boardId:'b',column:3,row:4,side:'bottom'}})).toBe('start-wire');
  });
  it('does not create wires without a relevant selection',()=>{
    expect(contextualWCommand({kind:'none'})).toBeNull();
    expect(contextualWCommand({kind:'board'})).toBeNull();
    expect(contextualWCommand({kind:'net',id:'GND'})).toBeNull();
    expect(contextualWCommand({kind:'components',ids:[]})).toBeNull();
  });
});
