import {describe,expect,it} from 'vitest';
import {displayKiCadNetName,isRoutableKiCadNet} from './kicad-nets';

describe('KiCad net display names',()=>{
  it('removes only the leading root-sheet slash',()=>{
    expect(displayKiCadNetName('/STEP')).toBe('STEP');
    expect(displayKiCadNetName('/UART_TX')).toBe('UART_TX');
    expect(displayKiCadNetName('/Net-(J1-Pin_1)')).toBe('Net-(J1-Pin_1)');
  });
  it('preserves hierarchical identities and global names visually',()=>{
    expect(displayKiCadNetName('/MotorDriver/STEP')).toBe('/MotorDriver/STEP');
    expect(displayKiCadNetName('/MotorDriver/Subsheet/STEP')).toBe('/MotorDriver/Subsheet/STEP');
    expect(displayKiCadNetName('GND')).toBe('GND');
    expect(displayKiCadNetName('')).toBe('');
    expect(displayKiCadNetName('/')).toBe('/');
  });
  it('does not mutate the original routing net name or NC classification',()=>{
    const original='/STEP';
    expect(displayKiCadNetName(original)).toBe('STEP');
    expect(original).toBe('/STEP');
    expect(isRoutableKiCadNet(original)).toBe(true);
    expect(isRoutableKiCadNet('unconnected-(J1-Pin_3)')).toBe(false);
  });
});
