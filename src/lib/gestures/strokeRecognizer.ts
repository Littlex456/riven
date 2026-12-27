export interface StrokePoint {
  x: number;
  y: number;
}

export type RecognizedStroke = 'circle' | 'heart' | 'thumbs_up' | null;

function pathLength(points: StrokePoint[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}

function boundingBox(points: StrokePoint[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * Geometric touch-stroke recognizer (zero camera, zero ML dependency).
 * Recognizes:
 * - circle: closed round loop (used for Quick Capture or opening reaction picker)
 * - heart: symmetric top dip + bottom point closure (sends heart reaction)
 * - thumbs_up / check: upward V/check inflection (sends 👍 reaction)
 */
export function recognizeTouchStroke(points: StrokePoint[]): RecognizedStroke {
  if (points.length < 10) return null;
  const totalLen = pathLength(points);
  const box = boundingBox(points);
  const maxDim = Math.max(box.width, box.height);
  if (maxDim < 42 || totalLen < 80) return null;

  const start = points[0];
  const end = points[points.length - 1];
  const startEndDist = Math.hypot(end.x - start.x, end.y - start.y);
  const isClosed = startEndDist <= maxDim * 0.48;
  const aspect = box.width / box.height;

  // Check for circle (closed, roughly round, low radial variance)
  if (isClosed && aspect >= 0.55 && aspect <= 1.8) {
    let sumR = 0;
    const radii = points.map((p) => {
      const r = Math.hypot((p.x - box.cx) / (box.width / 2), (p.y - box.cy) / (box.height / 2));
      sumR += r;
      return r;
    });
    const meanR = sumR / radii.length;
    const variance =
      radii.reduce((acc, r) => acc + (r - meanR) ** 2, 0) / radii.length;
    const stdDev = Math.sqrt(variance);

    // Check total angular sweep >= ~260 deg
    let angleSum = 0;
    for (let i = 1; i < points.length; i++) {
      const a1 = Math.atan2(points[i - 1].y - box.cy, points[i - 1].x - box.cx);
      const a2 = Math.atan2(points[i].y - box.cy, points[i].x - box.cx);
      let d = a2 - a1;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      angleSum += d;
    }

    if (stdDev < 0.24 && Math.abs(angleSum) >= Math.PI * 1.45) {
      return 'circle';
    }

    // Check for heart (closed, bottom-most point near horizontal center, top dip/two upper lobes)
    let bottomPt = points[0];
    let leftUpperCount = 0;
    let rightUpperCount = 0;
    for (const p of points) {
      if (p.y > bottomPt.y) bottomPt = p;
      if (p.y < box.cy - box.height * 0.12) {
        if (p.x < box.cx - box.width * 0.1) leftUpperCount++;
        if (p.x > box.cx + box.width * 0.1) rightUpperCount++;
      }
    }
    const bottomCentered = Math.abs(bottomPt.x - box.cx) <= box.width * 0.28;
    const hasTopDip = Math.abs(start.x - box.cx) <= box.width * 0.3 && start.y < box.cy + box.height * 0.05;
    if (bottomCentered && hasTopDip && leftUpperCount >= 2 && rightUpperCount >= 2 && stdDev >= 0.18) {
      return 'heart';
    }
  }

  // Check for upward thumbs-up / checkmark gesture (open stroke going down then sharply up-right)
  if (!isClosed) {
    let lowestIdx = 0;
    for (let i = 1; i < points.length; i++) {
      if (points[i].y > points[lowestIdx].y) lowestIdx = i;
    }
    const ratio = lowestIdx / (points.length - 1);
    const downDrop = points[lowestIdx].y - start.y;
    const upRise = points[lowestIdx].y - end.y;
    const movesRight = end.x > start.x + box.width * 0.25;
    if (
      ratio >= 0.18 &&
      ratio <= 0.65 &&
      downDrop >= box.height * 0.28 &&
      upRise >= box.height * 0.55 &&
      movesRight
    ) {
      return 'thumbs_up';
    }
  }

  return null;
}
