import { describe, expect, it } from 'vitest';
import { fitSchematic, panSchematic, zoomSchematicAt, MIN_ZOOM, MAX_ZOOM } from './schematic-camera';

describe('infinite KiCad schematic viewport', () => {
  it('centers an SVG regardless of its aspect ratio', () => {
    const wide = fitSchematic(1000, 700, 1600, 800);
    expect(wide.scale).toBeCloseTo(960 / 1600);
    expect(wide.x).toBeCloseTo(20);
    expect(wide.y).toBeCloseTo((700 - wide.scale * 800) / 2);
    const tall = fitSchematic(900, 600, 400, 1200);
    expect(tall.scale).toBeCloseTo(560 / 1200);
    expect(tall.x).toBeGreaterThan(0);
    expect(tall.y).toBeCloseTo(20);
  });

  it('pans past original SVG boundaries without scrollbars or clipping constraints', () => {
    const initial = fitSchematic(800, 600, 1200, 800);
    expect(panSchematic(initial, -20000, 14000))
      .toEqual({ ...initial, x: initial.x - 20000, y: initial.y + 14000 });
  });

  it('zooms about the cursor and reverses without changing the world point', () => {
    const initial = { scale: 0.5, x: 110, y: 72 };
    const cursor = { x: 420, y: 280 };
    const oldPoint = { x: (cursor.x - initial.x) / initial.scale,
      y: (cursor.y - initial.y) / initial.scale };
    const zoomed = zoomSchematicAt(initial, cursor, 1.75, 0.05, 8);
    expect((cursor.x - zoomed.x) / zoomed.scale).toBeCloseTo(oldPoint.x);
    expect((cursor.y - zoomed.y) / zoomed.scale).toBeCloseTo(oldPoint.y);
    const restored = zoomSchematicAt(zoomed, cursor, 1 / 1.75, 0.05, 8);
    expect(restored.scale).toBeCloseTo(initial.scale);
    expect(restored.x).toBeCloseTo(initial.x);
    expect(restored.y).toBeCloseTo(initial.y);
  });

  it('honors zoom limits relative to initial fit', () => {
    const fit = fitSchematic(700, 600, 1100, 950);
    const anchor = { x: 350, y: 300 };
    expect(zoomSchematicAt(fit, anchor, 1e6,
      fit.scale * MIN_ZOOM, fit.scale * MAX_ZOOM).scale)
      .toBeCloseTo(fit.scale * MAX_ZOOM);
    expect(zoomSchematicAt(fit, anchor, 1e-6,
      fit.scale * MIN_ZOOM, fit.scale * MAX_ZOOM).scale)
      .toBeCloseTo(fit.scale * MIN_ZOOM);
  });

  it('does not crash with an unloaded sheet or an invalid wheel zoom', () => {
    expect(fitSchematic(0, 0, 0, 0)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(zoomSchematicAt({ scale: 1, x: 0, y: 0 }, { x: 0, y: 0 }, 0, .1, 2))
      .toEqual({ scale: 1, x: 0, y: 0 });
  });
});
