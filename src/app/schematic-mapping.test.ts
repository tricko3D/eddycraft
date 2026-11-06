import { describe, expect, it } from 'vitest';
import { cameraForSymbol, pickSchematicSymbol, schematicSymbolRect } from './schematic-mapping';
import type { KiCadSymbolLocation } from '../domain/document';

const esp: KiCadSymbolLocation = {
  componentId: 'root:uuid-esp', reference: 'U1',
  x: .4, y: .35, left: .32, top: .25, width: .16, height: .20,
};
const resistor: KiCadSymbolLocation = {
  componentId: 'root:uuid-r', reference: 'R1',
  x: .7, y: .6, left: .69, top: .58, width: .02, height: .04,
};

describe('KiCad component mapping', () => {
  it('detects source-linked symbol bodies in a zoomed and panned schematic', () => {
    const camera = { scale: .6, x: -110, y: 78 };
    const center = {
      x: camera.x + esp.x * 1200 * camera.scale,
      y: camera.y + esp.y * 800 * camera.scale,
    };
    expect(pickSchematicSymbol([esp, resistor], camera, 1200, 800, center)?.componentId).toBe(esp.componentId);
    expect(pickSchematicSymbol([esp, resistor], camera, 1200, 800, { x: -300, y: -200 })).toBeNull();
  });
  it('chooses the smaller component if hit areas overlap', () => {
    const parent = { ...esp, x: .7, y: .6, left: .3, top: .3, width: .5, height: .5 };
    expect(pickSchematicSymbol([parent, resistor], { scale: 1, x: 0, y: 0 },
      1000, 800, { x: 700, y: 480 })?.componentId).toBe(resistor.componentId);
  });
  it('centres an item from the browser without exceeding the 50% pan limit', () => {
    const camera = cameraForSymbol(esp, .5, 900, 650, 1200, 850);
    const rect = schematicSymbolRect(esp, camera, 1200, 850);
    expect(rect.left + rect.width / 2).toBeCloseTo(450);
    expect(rect.top + rect.height / 2).toBeCloseTo(325);
  });
  it('supports components near page corners without losing the page', () => {
    const corner = { ...resistor, x: .98, y: .98, left: .96, top: .96 };
    const camera = cameraForSymbol(corner, .5, 900, 650, 1200, 850);
    expect(camera.x).toBeGreaterThanOrEqual(450 - 1200 * camera.scale);
    expect(camera.y).toBeGreaterThanOrEqual(325 - 850 * camera.scale);
  });
  it('is inert if no previous imported positional metadata exists', () => {
    expect(pickSchematicSymbol([], { scale: 1, x: 0, y: 0 }, 100, 100, { x: 5, y: 5 })).toBeNull();
  });
});
