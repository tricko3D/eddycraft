import {describe,expect,it} from 'vitest';
import {reservedColourOwner} from './net-color-palette';

describe('colour reservations',()=>{
  const project={
    netColors:{GND:'#212121','24V':'#f44336',DATA:'#03a9f4'},
    netColorLocks:{GND:true,'24V':true},
  };
  it('reserves a locked colour for only its owning net',()=>{
    expect(reservedColourOwner(project,'#212121','DATA')).toBe('GND');
    expect(reservedColourOwner(project,'#212121','GND')).toBeNull();
    expect(reservedColourOwner(project,'#F44336','DATA')).toBe('24V');
  });
  it('does not reserve unlocked colours',()=>{
    expect(reservedColourOwner(project,'#03a9f4','GND')).toBeNull();
  });
});
