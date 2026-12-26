/**
 * Pure screen-space god-rays fade helper.
 * Fades smoothly to 0 when the sun approaches the viewport edge or moves behind the camera.
 */

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function computeSunScreenFade(
  camForward: Vec3Like,
  sunDir: Vec3Like,
  ndcX: number,
  ndcY: number,
  ndcZ: number
): number {
  const dot =
    camForward.x * sunDir.x +
    camForward.y * sunDir.y +
    camForward.z * sunDir.z;

  if (dot <= 0.05 || ndcZ > 1.0) {
    return 0;
  }

  const forwardFade = smoothstep(0.05, 0.25, dot);
  const edgeCoord = Math.max(Math.abs(ndcX), Math.abs(ndcY));
  const edgeFade = 1.0 - smoothstep(0.72, 1.18, edgeCoord);
  return Math.max(0, Math.min(1, forwardFade * edgeFade));
}
