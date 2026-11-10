import {describe,expect,it} from 'vitest';
import {createDocument} from '../domain/document';
import {requiresDiscardConfirmation} from './discard-confirmation';

describe('editing discard confirmation policy',()=>{
  const initial=createDocument();
  it('does not interrupt an unchanged editing session',()=>{
    expect(requiresDiscardConfirmation(initial,initial,false)).toBe(false);
  });
  it('asks before discarding a modified editing session',()=>{
    const changed={...initial,name:'changed'};
    expect(requiresDiscardConfirmation(initial,changed,false)).toBe(true);
  });
  it('honors the explicit do not ask again preference',()=>{
    const changed={...initial,name:'changed'};
    expect(requiresDiscardConfirmation(initial,changed,true)).toBe(false);
  });
});
