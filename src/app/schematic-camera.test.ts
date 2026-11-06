import { describe, expect, it } from 'vitest';
import { fitSchematic, panSchematic, zoomSchematicAt, constrainSchematicPan, MIN_ZOOM, MAX_ZOOM } from './schematic-camera';

describe('bounded KiCad schematic viewport', () => {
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

  it('permits only 50% of the viewport outside a sheet edge at high zoom', () => {
    const initial = { scale: 2, x: 50, y: 40 };
    const candidate = panSchematic(initial, -20000, 14000);
    const constrained = constrainSchematicPan(candidate, 800, 600, 1200, 800);
    expect(constrained.x).toBe(400 - 2400);
    expect(constrained.y).toBe(300);
    const opposite = constrainSchematicPan(
      panSchematic(initial, 20000, -14000), 800, 600, 1200, 800);
    expect(opposite.x).toBe(400);
    expect(opposite.y).toBe(300 - 1600);
  });

  it('keeps a zoomed-out sheet near the canvas midpoint', () => {
    const camera = { scale: .2, x: 5000, y: -3000 };
    const bounded = constrainSchematicPan(camera, 1000, 800, 1200, 900);
    expect(bounded.x).toBe(500);
    expect(bounded.y).toBe(400 - 180);
    const fitted = fitSchematic(1000, 800, 1200, 900);
    expect(constrainSchematicPan(fitted, 1000, 800, 1200, 900)).toEqual(fitted);
  });

  it('constrains an off-centre cursor zoom after changing scale', () => {
    const camera = { scale: .8, x: -400, y: -300 };
    const zoomed = zoomSchematicAt(camera, { x: 50, y: 60 }, .25, .1, 10);
    const bounded = constrainSchematicPan(zoomed, 800, 600, 800, 600);
    expect(bounded.x).toBeGreaterThanOrEqual(400 - 800 * .2);
    expect(bounded.x).toBeLessThanOrEqual(400);
    expect(bounded.y).toBeGreaterThanOrEqual(300 - 600 * .2);
    expect(bounded.y).toBeLessThanOrEqual(300);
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
