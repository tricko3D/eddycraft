import type {LegendStroke} from '../domain/backside-footprint';

/**
 * Flatten every footprint outline polyline into one segment-pair list at a
 * fixed local Y, so a whole footprint draws as a single `LineSegments2`
 * instead of one `Line2` per outline. Each polyline of N points yields the
 * same N-1 point pairs that `LineGeometry.setPositions` would produce.
 *
 * @param outlines Imported KiCad outline strokes in footprint-local X/Z (mm).
 * @param y Local Y of the face the outlines are drawn on.
 * @returns Even-length point list; consecutive pairs are segment endpoints.
 */
export function footprintOutlineSegmentPoints(
  outlines:readonly LegendStroke[],y:number,
):[number,number,number][] {
  const pairs:[number,number,number][]=[];
  for(const outline of outlines) {
    for(let i=1;i<outline.points.length;i++) {
      const [ax,az]=outline.points[i-1];
      const [bx,bz]=outline.points[i];
      pairs.push([ax,y,az],[bx,y,bz]);
    }
  }
  return pairs;
}
