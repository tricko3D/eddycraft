import {describe,expect,it} from 'vitest';
import {ViewportErrorBoundary,viewportFailureMessage} from './ViewportErrorBoundary';

describe('recoverable viewport exception boundary',()=>{
  it('reports an Error message but safely formats unknown thrown values',()=>{
    expect(viewportFailureMessage(new Error('Mesh crashed'))).toBe('Mesh crashed');
    expect(viewportFailureMessage('bad scene')).toBe('bad scene');
    expect(viewportFailureMessage(null)).toBe('null');
  });
  it('captures errors without returning a replacement document or history',()=>{
    const error=new Error('renderer');
    expect(ViewportErrorBoundary.getDerivedStateFromError(error)).toEqual({error,failed:true});
    expect(ViewportErrorBoundary.getDerivedStateFromError(null)).toEqual({error:null,failed:true});
  });
});
