// CPU cost of the board substrate exactly as Board.tsx:30-66 builds it:
// one THREE.Shape with every drilled hole as a Path, then ExtrudeGeometry.
// Pure CPU (earcut triangulation), so meaningful without a GPU.
import * as THREE from 'three';
for (const [cols, rows] of [[26, 31], [35, 55], [60, 60], [100, 80], [100, 100]]) {
  const pitch = 2.54, w = cols * pitch + 4, d = rows * pitch + 4;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -d / 2); shape.lineTo(w / 2, -d / 2); shape.lineTo(w / 2, d / 2); shape.lineTo(-w / 2, d / 2); shape.closePath();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const h = new THREE.Path(); h.absarc((c - (cols - 1) / 2) * pitch, (r - (rows - 1) / 2) * pitch, 0.5, 0, Math.PI * 2, true); shape.holes.push(h);
  }
  const t0 = performance.now();
  const g = new THREE.ExtrudeGeometry(shape, {depth: 1.6, bevelEnabled: false, curveSegments: 12});
  g.computeVertexNormals();
  const ms = performance.now() - t0;
  console.log(JSON.stringify({holes: cols * rows, ms: Math.round(ms), triangles: g.attributes.position.count / 3, MB: +(g.attributes.position.array.byteLength * 2 / 1e6).toFixed(1)}));
}
