import { describe, expect, it } from 'vitest';
import type { WirePath } from './document';
import { solderedHoleSites } from './solder';

const wire: WirePath = {
  id:'wireA',diameterMm:.54,
  start:{boardId:'board-primary',face:'top',hole:{column:3,row:5}},
  end:{kind:'open'},points:[[0,.06,0],[0,1.08,0]],
};
describe('physical soldered hole sites', () => {
  it('solders the starting board hole on both visible faces even with no later through route', () => {
    expect(solderedHoleSites(wire)).toEqual([{ column: 3, row: 5 }]);
  });
  it('adds a declared connected physical endpoint',()=>{
    const attached:WirePath={...wire,end:{kind:'connected',anchor:{
      boardId:'board-primary',face:'bottom',hole:{column:8,row:6},
    }}};
    expect(solderedHoleSites(attached)).toEqual([
      {column:3,row:5},{column:8,row:6},
    ]);
  });
});
