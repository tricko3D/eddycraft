import type { KiCadSymbolLocation } from '../domain/document';
import {
  constrainSchematicPan, type Point2D, type SchematicCamera,
} from './schematic-camera';

/** A rendered SVG is a passive image. Source-coordinate rectangles provide
 * hit-testing without depending on SVG path shapes, text glyphs, or DOM IDs. */
export function pickSchematicSymbol(
  locations: readonly KiCadSymbolLocation[],
  camera: SchematicCamera,
  imageWidth: number,
  imageHeight: number,
  pointer: Point2D,
): KiCadSymbolLocation | null {
  if (imageWidth <= 0 || imageHeight <= 0 || camera.scale <= 0) return null;
  const x = (pointer.x - camera.x) / (camera.scale * imageWidth);
  const y = (pointer.y - camera.y) / (camera.scale * imageHeight);
  const paddingX = 4 / (camera.scale * imageWidth);
  const paddingY = 4 / (camera.scale * imageHeight);
  const matches = locations.filter(loc =>
    x >= loc.left - paddingX && x <= loc.left + loc.width + paddingX
    && y >= loc.top - paddingY && y <= loc.top + loc.height + paddingY,
  );
  // When bodies overlap, prefer the smallest symbol hit box.
  return matches.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null;
}

/** Centre a selected source component in the read-only schematic while
 * keeping the user's earlier 50%-viewport panning restriction. */
export function cameraForSymbol(
  location: KiCadSymbolLocation,
  fittedScale: number,
  viewportWidth: number,
  viewportHeight: number,
  imageWidth: number,
  imageHeight: number,
): SchematicCamera {
  if (![fittedScale, viewportWidth, viewportHeight, imageWidth, imageHeight]
    .every(v => Number.isFinite(v) && v > 0)) return { scale: 1, x: 0, y: 0 };
  const ideal = 190 / Math.max(1, location.width * imageWidth);
  const scale = Math.min(fittedScale * 8, Math.max(fittedScale * 2, ideal));
  return constrainSchematicPan({
    scale,
    x: viewportWidth / 2 - location.x * imageWidth * scale,
    y: viewportHeight / 2 - location.y * imageHeight * scale,
  }, viewportWidth, viewportHeight, imageWidth, imageHeight);
}

/** Convert a normalized symbol rectangle into CSS pixel coordinates. */
export function schematicSymbolRect(
  loc: KiCadSymbolLocation, camera: SchematicCamera,
  imageWidth: number, imageHeight: number,
) {
  return {
    left: camera.x + loc.left * imageWidth * camera.scale,
    top: camera.y + loc.top * imageHeight * camera.scale,
    width: loc.width * imageWidth * camera.scale,
    height: loc.height * imageHeight * camera.scale,
  };
}
