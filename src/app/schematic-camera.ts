/** Read-only schematic viewport camera in device-independent CSS pixels. */
export interface SchematicCamera {
  scale: number;
  x: number;
  y: number;
}
export interface Point2D { x: number; y: number }

export const MIN_ZOOM = 0.10;
export const MAX_ZOOM = 16;

/** Fit a full SVG into the borderless schematic viewport. */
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

/** Apply a gesture's raw pan before limiting it to the sheet's permitted overscroll. */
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

/**
 * Restrict sheet panning so its edges cannot cross the viewport midpoint.
 * This permits at most 50% of the viewport to extend beyond a sheet edge
 * when that sheet is larger than the viewport, without scrollbars or hard
 * stops exactly on the drawing boundary.
 *
 * At low zoom, the sheet can still be positioned around the centre, but
 * it cannot be panned completely out of view.
 */
export function constrainSchematicPan(
  camera: SchematicCamera,
  viewportWidth: number, viewportHeight: number,
  imageWidth: number, imageHeight: number,
): SchematicCamera {
  if (![camera.scale, viewportWidth, viewportHeight, imageWidth, imageHeight]
    .every(value => Number.isFinite(value) && value > 0)) return camera;
  const scaledWidth = imageWidth * camera.scale;
  const scaledHeight = imageHeight * camera.scale;
  return {
    ...camera,
    x: Math.max(viewportWidth / 2 - scaledWidth,
      Math.min(viewportWidth / 2, camera.x)),
    y: Math.max(viewportHeight / 2 - scaledHeight,
      Math.min(viewportHeight / 2, camera.y)),
  };
}
