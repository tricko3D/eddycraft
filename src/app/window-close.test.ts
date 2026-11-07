import {describe,expect,it,vi} from 'vitest';
import {requestSafeClose} from './window-close';

describe('native close confirmation',()=>{
  it('lets a clean startup or saved document close without a prompt',()=>{
    const prevented=vi.fn(),confirm=vi.fn(),destroy=vi.fn();
    expect(requestSafeClose({preventDefault:prevented},{
      dirty:false,busy:false,confirm,destroy,
    })).toBeNull();
    expect(prevented).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });
  it('prevents the first native close synchronously, destroys once after Save',async()=>{
    const prevented=vi.fn(),destroy=vi.fn(async()=>{}),confirm=vi.fn(async()=>true);
    const outcome=requestSafeClose({preventDefault:prevented},{
      dirty:true,busy:false,confirm,destroy,
    });
    expect(prevented).toHaveBeenCalledTimes(1);
    expect(await outcome).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
  it('keeps the window alive on Cancel, or while a confirmation is running',async()=>{
    const prevented=vi.fn(),destroy=vi.fn(async()=>{}),confirm=vi.fn(async()=>false);
    expect(await requestSafeClose({preventDefault:prevented},{
      dirty:true,busy:false,confirm,destroy,
    })).toBe(false);
    expect(destroy).not.toHaveBeenCalled();
    expect(requestSafeClose({preventDefault:prevented},{
      dirty:true,busy:true,confirm,destroy,
    })).toBeNull();
    expect(prevented).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
