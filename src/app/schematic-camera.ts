/** Read-only schematic viewport camera in device-independent CSS pixels. */
export interface SchematicCamera {
  scale: number;
  x: number;
  y: number;
}
export interface Point2D { x: number; y: number }

export const MIN_ZOOM = 0.10;
export const MAX_ZOOM = 16;

/** Fit a full SVG into an unbounded, borderless viewport. */
export function fitSchematic(
  width: number, height: number, imageWidth: number, imageHeight: number,
  padding = 20,
): SchematicCamera {
  if (![width, height, imageWidth, imageHeight].every(n => Number.isFinite(n) && n > 0)) {
    return { scale: 1, x: 0, y: 0 };
  }
  const scale = Math.min(
    Math.max(1, width - padding * 2) / imageWidth,
    Math.max(1, height - padding * 2) / imageHeight,
  );
  return { scale, x: (width - imageWidth * scale) / 2, y: (height - imageHeight * scale) / 2 };
}

/** No panning clamp, the canvas has no physical image boundaries. */
export function panSchematic(camera: SchematicCamera, dx: number, dy: number): SchematicCamera {
  return { ...camera, x: camera.x + dx, y: camera.y + dy };
}

/** Mouse-anchored zoom: a coordinate under the cursor must not move. */
export function zoomSchematicAt(
  camera: SchematicCamera,
  anchor: Point2D,
  factor: number,
  minScale: number,
  maxScale: number,
): SchematicCamera {
  if (!Number.isFinite(factor) || factor <= 0 || camera.scale <= 0) return camera;
  const scale = Math.max(minScale, Math.min(maxScale, camera.scale * factor));
  const ratio = scale / camera.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - camera.x) * ratio,
    y: anchor.y - (anchor.y - camera.y) * ratio,
  };
}
