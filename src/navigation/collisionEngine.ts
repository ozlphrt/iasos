import { forwardVectorFromHeadingDeg, rightVectorFromHeadingDeg } from '../world/coordinates.ts';
import { SEA_LEVEL_Y, sampleSeatingHeight } from '../world/terrain.ts';
import { getAgoraColliders } from '../world/agoraGeometry.ts';
import { getBouleuterionColliders } from '../world/bouleuterionGeometry.ts';
import { getSouthAgoraColliders } from '../world/SouthAgoraComplex.tsx';
import { getMosaicsHouseColliders, MOSAICS_HOUSE_METRICS } from '../world/MosaicsHouseComplex.tsx';
import { getTheatreColliders } from '../world/TheatreComplex.tsx';
import { getEastGateColliders, getWestHarbourColliders } from '../world/FortificationsAndHarbours.tsx';
import { getBakdakhinColliders } from '../world/bakdakhinGeometry.ts';
import {
  CIVIC_PIVOT_X,
  CIVIC_PIVOT_Z,
  CIVIC_ROT_Y,
  rotatePointAround,
  VILLA_ROT_Y,
} from '../world/civicTransform.ts';
import type { HistoricalLayer, WaypointRecord } from '../data/schemas.ts';

/**
 * Deterministic 60 Hz kinematic capsule controller (pure TypeScript — zero DOM/Three dependency).
 * Parameters from docs/IASOS_WALKTHROUGH_UX.md:
 *   - Eye height: 2.15 m
 *   - Capsule height: 1.78 m, radius: 0.28 m
 *   - Walk speed: 8.5 m/s, optional sprint: 16.5 m/s
 *   - Max step height: 0.24 m, max slope: 40 deg
 *   - Sea level boundary blocks walking into deep water
 */

export const PLAYER_PARAMS = {
  eyeHeight: 2.15,
  capsuleHeight: 1.78,
  capsuleRadius: 0.28,
  walkSpeed: 8.5,
  sprintSpeed: 16.5,
  maxStepHeight: 0.5,
  colliderStepClearance: 0.75,
  boulderClimbHeight: 1.85,
  maxSlopeDeg: 40,
  minWalkY: SEA_LEVEL_Y + 0.35,
  fixedDt: 1 / 60,
  maxAccumulator: 0.25,
} as const;

export interface BoxCollider {
  id: string;
  kind: 'box';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  blocksMovement: boolean;
  featureId: string;
}

export interface CylinderCollider {
  id: string;
  kind: 'cylinder';
  cx: number;
  cz: number;
  radius: number;
  minY: number;
  maxY: number;
  blocksMovement: boolean;
  featureId: string;
}

export interface ObbCollider {
  id: string;
  kind: 'obb';
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  rotY: number;
  minY: number;
  maxY: number;
  blocksMovement: boolean;
  featureId: string;
}

export type StaticCollider = BoxCollider | CylinderCollider | ObbCollider;

export function boxToObbCollider(
  b: BoxCollider,
  pivotX: number,
  pivotZ: number,
  rotY: number
): ObbCollider {
  const localCx = (b.minX + b.maxX) * 0.5;
  const localCz = (b.minZ + b.maxZ) * 0.5;
  const w = rotatePointAround(localCx, localCz, pivotX, pivotZ, rotY);
  return {
    id: b.id,
    kind: 'obb',
    cx: w.x,
    cz: w.z,
    halfX: (b.maxX - b.minX) * 0.5,
    halfZ: (b.maxZ - b.minZ) * 0.5,
    rotY,
    minY: b.minY,
    maxY: b.maxY,
    blocksMovement: b.blocksMovement,
    featureId: b.featureId,
  };
}

export function transformCylinderCollider(
  c: CylinderCollider,
  pivotX: number,
  pivotZ: number,
  rotY: number
): CylinderCollider {
  const w = rotatePointAround(c.cx, c.cz, pivotX, pivotZ, rotY);
  return { ...c, cx: w.x, cz: w.z };
}

function transformColliderSet(
  list: StaticCollider[],
  pivotX: number,
  pivotZ: number,
  rotY: number
): StaticCollider[] {
  return list.map((c) => {
    if (c.kind === 'box') return boxToObbCollider(c, pivotX, pivotZ, rotY);
    if (c.kind === 'cylinder') return transformCylinderCollider(c, pivotX, pivotZ, rotY);
    return c;
  });
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  yawDeg: number; // clockwise from north (-Z)
  pitchDeg: number; // clamped to [-85, 85]
  grounded: boolean;
  blockedReason: string | null;
}

export interface MoveInput {
  forward: number; // -1..1
  right: number; // -1..1
  sprint: boolean;
  sprintEnabled: boolean;
}

export type TerrainSampler = (x: number, z: number) => number;

/** Builds the authoritative static collider set for the requested historical layer. */
export function buildSceneColliders(layer: HistoricalLayer): StaticCollider[] {
  const agoraCols = transformColliderSet(getAgoraColliders(layer), CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y);
  const boulRaw = getBouleuterionColliders();
  const boulCols = transformColliderSet(
    layer === 'evidence_now' ? boulRaw.map((c) => ({ ...c, maxY: c.minY + 2.05 })) : boulRaw,
    CIVIC_PIVOT_X,
    CIVIC_PIVOT_Z,
    CIVIC_ROT_Y
  );
  const southCols = transformColliderSet(getSouthAgoraColliders(layer), CIVIC_PIVOT_X, CIVIC_PIVOT_Z, CIVIC_ROT_Y);
  const mosaicsCols = transformColliderSet(
    getMosaicsHouseColliders(layer),
    MOSAICS_HOUSE_METRICS.cx,
    MOSAICS_HOUSE_METRICS.cz,
    VILLA_ROT_Y
  );
  const theatreCols = getTheatreColliders(layer);
  const gateCols = getEastGateColliders(layer);
  const harbourCols = getWestHarbourColliders(layer);
  const bakdakhinCols = getBakdakhinColliders();

  return [
    ...agoraCols,
    ...boulCols,
    ...southCols,
    ...mosaicsCols,
    ...theatreCols,
    ...gateCols,
    ...bakdakhinCols,
    ...harbourCols,
  ];
}

function resolveCircleVsBox(
  x: number,
  z: number,
  radius: number,
  b: BoxCollider
): { x: number; z: number; collided: boolean } {
  const closestX = Math.max(b.minX, Math.min(x, b.maxX));
  const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return { x, z, collided: false };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: x + (dx / dist) * push,
      z: z + (dz / dist) * push,
      collided: true,
    };
  }

  // Center is inside box; push out along shortest axis
  const left = x - b.minX;
  const right = b.maxX - x;
  const front = z - b.minZ;
  const back = b.maxZ - z;
  const minPen = Math.min(left, right, front, back);
  if (minPen === left) return { x: b.minX - radius, z, collided: true };
  if (minPen === right) return { x: b.maxX + radius, z, collided: true };
  if (minPen === front) return { x, z: b.minZ - radius, collided: true };
  return { x, z: b.maxZ + radius, collided: true };
}

function resolveCircleVsCylinder(
  x: number,
  z: number,
  radius: number,
  c: CylinderCollider
): { x: number; z: number; collided: boolean } {
  const dx = x - c.cx;
  const dz = z - c.cz;
  const minDist = radius + c.radius;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return { x, z, collided: false };
  }
  if (distSq < 1e-8) return { x: c.cx + minDist, z: c.cz, collided: true };
  const dist = Math.sqrt(distSq);
  const push = minDist - dist;
  return {
    x: x + (dx / dist) * push,
    z: z + (dz / dist) * push,
    collided: true,
  };
}

function resolveCircleVsObb(
  x: number,
  z: number,
  radius: number,
  obb: ObbCollider
): { x: number; z: number; collided: boolean } {
  const cos = Math.cos(obb.rotY);
  const sin = Math.sin(obb.rotY);
  const dx = x - obb.cx;
  const dz = z - obb.cz;
  // Inverse rotate world delta into OBB local frame
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  const localBox: BoxCollider = {
    id: obb.id,
    kind: 'box',
    minX: -obb.halfX,
    maxX: obb.halfX,
    minY: obb.minY,
    maxY: obb.maxY,
    minZ: -obb.halfZ,
    maxZ: obb.halfZ,
    blocksMovement: obb.blocksMovement,
    featureId: obb.featureId,
  };
  const res = resolveCircleVsBox(lx, lz, radius, localBox);
  if (!res.collided) {
    return { x, z, collided: false };
  }
  // Forward rotate resolved local point back to world frame
  return {
    x: obb.cx + res.x * cos + res.z * sin,
    z: obb.cz - res.x * sin + res.z * cos,
    collided: true,
  };
}

function colliderStepLimit(col: StaticCollider): number {
  return col.featureId === 'acropolis-ridge'
    ? PLAYER_PARAMS.boulderClimbHeight
    : PLAYER_PARAMS.colliderStepClearance;
}

function pointOverlapsCollider(x: number, z: number, col: StaticCollider, radius = 0.05): boolean {
  if (col.kind === 'box') return resolveCircleVsBox(x, z, radius, col).collided;
  if (col.kind === 'obb') return resolveCircleVsObb(x, z, radius, col).collided;
  return resolveCircleVsCylinder(x, z, radius, col).collided;
}

export function isPositionInsideAnyCollider(
  x: number,
  y: number,
  z: number,
  colliders: StaticCollider[],
  radius = PLAYER_PARAMS.capsuleRadius
): boolean {
  const feetY = y;
  const headY = y + PLAYER_PARAMS.capsuleHeight;
  for (const col of colliders) {
    if (!col.blocksMovement) continue;
    if (headY <= col.minY || feetY + colliderStepLimit(col) >= col.maxY) continue;
    if (col.kind === 'box') {
      if (resolveCircleVsBox(x, z, radius, col).collided) return true;
    } else if (col.kind === 'obb') {
      if (resolveCircleVsObb(x, z, radius, col).collided) return true;
    } else {
      if (resolveCircleVsCylinder(x, z, radius, col).collided) return true;
    }
  }
  return false;
}

/**
 * Steps the kinematic capsule one fixed tick (`dt` seconds).
 * - Diagonal movement vector is normalized so speed is constant in all directions.
 * - Resolves collisions against static boxes and cylinders in multiple iterations.
 * - Blocks walking into the sea (y < minWalkY) or slopes steeper than maxSlopeDeg.
 * - Clamps to terrain world bounds safely.
 */
export function stepKinematicCapsule(
  state: PlayerState,
  input: MoveInput,
  dt: number,
  colliders: StaticCollider[],
  sampleHeight: TerrainSampler
): PlayerState {
  let mag = Math.hypot(input.forward, input.right);
  let moveF = input.forward;
  let moveR = input.right;
  if (mag > 1) {
    moveF /= mag;
    moveR /= mag;
    mag = 1;
  }

  let blockedReason: string | null = null;
  const speed = input.sprint && input.sprintEnabled ? PLAYER_PARAMS.sprintSpeed : PLAYER_PARAMS.walkSpeed;

  const fwd = forwardVectorFromHeadingDeg(state.yawDeg);
  const rgt = rightVectorFromHeadingDeg(state.yawDeg);

  let nextX = state.x + (fwd.x * moveF + rgt.x * moveR) * speed * dt;
  let nextZ = state.z + (fwd.z * moveF + rgt.z * moveR) * speed * dt;

  // World safe perimeter clamp (OSM + Copernicus GLO-30 near bounds)
  const boundMinX = -380;
  const boundMaxX = 500;
  const boundMinZ = -320;
  const boundMaxZ = 740;
  if (nextX < boundMinX || nextX > boundMaxX || nextZ < boundMinZ || nextZ > boundMaxZ) {
    nextX = Math.max(boundMinX, Math.min(boundMaxX, nextX));
    nextZ = Math.max(boundMinZ, Math.min(boundMaxZ, nextZ));
    blockedReason = 'boundary';
  }

  // Sea & steep slope check
  const nextTerrainY = sampleHeight(nextX, nextZ);
  const stepDist = Math.hypot(nextX - state.x, nextZ - state.z);

  if (nextTerrainY < PLAYER_PARAMS.minWalkY) {
    // Reject moving into water
    nextX = state.x;
    nextZ = state.z;
    blockedReason = 'sea';
  } else if (stepDist > 1e-5) {
    const dy = nextTerrainY - state.y;
    const slopeDeg = Math.atan2(Math.abs(dy), stepDist) * (180 / Math.PI);
    const onTier = Math.abs(dy) > PLAYER_PARAMS.maxStepHeight && sampleSeatingHeight(nextX,nextZ) === nextTerrainY;
    const leavingRim = dy < -0.55 && sampleSeatingHeight(state.x,state.z) !== undefined;
    if (leavingRim || (slopeDeg > PLAYER_PARAMS.maxSlopeDeg && dy > (onTier ? 0.43 : PLAYER_PARAMS.maxStepHeight))) {
      nextX = state.x;
      nextZ = state.z;
      blockedReason = 'slope';
    }
  }

  // Two-pass static collision resolution (solid walls, columns)
  const feetY = state.y;
  const headY = state.y + PLAYER_PARAMS.capsuleHeight;
  for (let pass = 0; pass < 2; pass++) {
    for (const col of colliders) {
      if (!col.blocksMovement) continue;
      if (headY <= col.minY || feetY + colliderStepLimit(col) >= col.maxY) continue;
      if (col.kind === 'box') {
        const res = resolveCircleVsBox(nextX, nextZ, PLAYER_PARAMS.capsuleRadius, col);
        if (res.collided) {
          nextX = res.x;
          nextZ = res.z;
          blockedReason = col.featureId;
        }
      } else if (col.kind === 'obb') {
        const res = resolveCircleVsObb(nextX, nextZ, PLAYER_PARAMS.capsuleRadius, col);
        if (res.collided) {
          nextX = res.x;
          nextZ = res.z;
          blockedReason = col.featureId;
        }
      } else {
        const res = resolveCircleVsCylinder(nextX, nextZ, PLAYER_PARAMS.capsuleRadius, col);
        if (res.collided) {
          nextX = res.x;
          nextZ = res.z;
          blockedReason = col.featureId;
        }
      }
    }
  }

  let finalGroundY = Math.max(PLAYER_PARAMS.minWalkY, sampleHeight(nextX, nextZ));
  // Smoothly climb up and over stepped-over boulders, rock ledges, and low curbs/platforms.
  for (const col of colliders) {
    if (!col.blocksMovement) continue;
    const stepLimit = colliderStepLimit(col);
    if (col.maxY <= finalGroundY || col.maxY > feetY + stepLimit || col.minY > headY) continue;
    if (pointOverlapsCollider(nextX, nextZ, col, 0.05)) {
      finalGroundY = Math.max(finalGroundY, col.maxY);
    }
  }

  return {
    x: nextX,
    y: finalGroundY,
    z: nextZ,
    yawDeg: state.yawDeg,
    pitchDeg: Math.max(-85, Math.min(85, state.pitchDeg)),
    grounded: true,
    blockedReason,
  };
}

/**
 * Finds the safest valid recovery waypoint after a layer swap or collision recovery.
 * Preserves current position if it remains valid and dry; otherwise returns nearest safe waypoint.
 */
export function resolveSafePositionAfterLayerSwap(
  current: PlayerState,
  colliders: StaticCollider[],
  sampleHeight: TerrainSampler,
  waypoints: WaypointRecord[],
  layer: HistoricalLayer
): { state: PlayerState; relocatedTo: WaypointRecord | null } {
  const groundY = sampleHeight(current.x, current.z);
  const dry = groundY >= PLAYER_PARAMS.minWalkY;
  const clear = !isPositionInsideAnyCollider(current.x, groundY, current.z, colliders);

  if (dry && clear) {
    return {
      state: { ...current, y: groundY, blockedReason: null },
      relocatedTo: null,
    };
  }

  const candidates = waypoints.filter((w) => w.sceneLayers.includes(layer));
  let best = candidates[0];
  let bestDist = Infinity;
  for (const w of candidates) {
    const d = Math.hypot(w.position.x - current.x, w.position.z - current.z);
    if (d < bestDist) {
      bestDist = d;
      best = w;
    }
  }
  const wy = sampleHeight(best.position.x, best.position.z);
  return {
    state: {
      x: best.position.x,
      y: wy,
      z: best.position.z,
      yawDeg: best.lookAtHeadingDeg,
      pitchDeg: best.lookAtPitchDeg,
      grounded: true,
      blockedReason: null,
    },
    relocatedTo: best,
  };
}

/**
 * Resolves a safe walkable ground position directly beneath or right next to the user's
 * current live camera `(camX, camZ)`, preserving their exact look direction (`yawDeg`
 * and gently clamped `pitchDeg`). Searches outward in concentric rings prioritized toward
 * the forward heading when over water or inside a wall (e.g., exiting Boat mode at quay).
 */
export function resolveWalkPositionFromCamera(
  camX: number,
  camZ: number,
  yawDeg: number,
  pitchDeg: number,
  colliders: StaticCollider[],
  sampleHeight: TerrainSampler,
  waypoints: WaypointRecord[],
  layer: HistoricalLayer
): PlayerState {
  const safePitch = Math.max(-68, Math.min(68, pitchDeg));
  const gyHere = sampleHeight(camX, camZ);
  if (
    gyHere >= PLAYER_PARAMS.minWalkY &&
    !isPositionInsideAnyCollider(camX, gyHere, camZ, colliders)
  ) {
    return {
      x: camX,
      y: gyHere,
      z: camZ,
      yawDeg,
      pitchDeg: safePitch,
      grounded: true,
      blockedReason: null,
    };
  }

  const fwdRad = (yawDeg * Math.PI) / 180;
  const radii = [2, 4, 6, 9, 13, 18, 24, 32, 42];
  const steps = 16;
  // Angle offsets ordered closest to forward look heading first (0, +1, -1, +2, -2, ...)
  const angleOffsets: number[] = [0];
  for (let k = 1; k < steps / 2; k++) {
    angleOffsets.push(k, -k);
  }
  angleOffsets.push(steps / 2);

  for (const r of radii) {
    for (const k of angleOffsets) {
      const ang = fwdRad + (k * Math.PI * 2) / steps;
      const cx = camX + Math.sin(ang) * r;
      const cz = camZ - Math.cos(ang) * r;
      const gy = sampleHeight(cx, cz);
      if (gy >= PLAYER_PARAMS.minWalkY && !isPositionInsideAnyCollider(cx, gy, cz, colliders)) {
        return {
          x: cx,
          y: gy,
          z: cz,
          yawDeg,
          pitchDeg: safePitch,
          grounded: true,
          blockedReason: null,
        };
      }
    }
  }

  const fallback = resolveSafePositionAfterLayerSwap(
    {
      x: camX,
      y: gyHere,
      z: camZ,
      yawDeg,
      pitchDeg: safePitch,
      grounded: true,
      blockedReason: null,
    },
    colliders,
    sampleHeight,
    waypoints,
    layer
  );
  return {
    ...fallback.state,
    yawDeg,
    pitchDeg: safePitch,
  };
}

/**
 * Pure vertical jump stepper for Walk mode (`Space`).
 * Impulse 7.4 m/s (~1.4 m peak), gravity 19.5 m/s². Ignores midair jump requests.
 */
export function stepVerticalJump(
  offsetY: number,
  velY: number,
  wantJump: boolean,
  dt: number
): { offsetY: number; velY: number; grounded: boolean } {
  let nextOffset = offsetY;
  let nextVel = velY;
  if (wantJump && nextOffset <= 0.01 && nextVel <= 0) {
    nextVel = 7.4;
  }
  nextVel -= 19.5 * dt;
  nextOffset += nextVel * dt;
  if (nextOffset <= 0) {
    return { offsetY: 0, velY: 0, grounded: true };
  }
  return { offsetY: nextOffset, velY: nextVel, grounded: false };
}

/**
 * Progressive hold-duration speed ramp for smooth, fine-grained Drone & Orbit control:
 * starts very gentle (8% speed) for precision framing taps and ramps smoothly via
 * smoothstep to full cruise speed over ~2.2 s of sustained input.
 */
export function computeDroneHoldRamp(holdSec: number): number {
  if (holdSec <= 0) return 0.08;
  if (holdSec >= 2.2) return 1.0;
  const t = holdSec / 2.2;
  return 0.08 + 0.92 * t * t * (3 - 2 * t);
}

/**
 * Smooth inertia-damped free-flight velocity stepper for Drone mode (`WASD` + `Q` elevate / `E` descend).
 * Speed starts really small for precision framing and ramps smoothly via `holdSec` (defaults to 2.5 s
 * full cruise for backwards compatibility) while scaling gently with altitude above terrain.
 */
export function stepDroneVelocity(
  vel: { x: number; y: number; z: number },
  input: { forward: number; right: number; vertical: number; boost: boolean },
  yawDeg: number,
  altitudeAboveGround: number,
  dt: number,
  holdSec = 2.5
): { x: number; y: number; z: number } {
  let moveF = input.forward;
  let moveR = input.right;
  const hMag = Math.hypot(moveF, moveR);
  if (hMag > 1) {
    moveF /= hMag;
    moveR /= hMag;
  }
  const hasInput = Math.abs(moveF) > 1e-4 || Math.abs(moveR) > 1e-4 || Math.abs(input.vertical) > 1e-4;
  const ramp = computeDroneHoldRamp(holdSec);
  const altFactor = 1 + Math.min(2.2, Math.max(0, altitudeAboveGround - 12) / 90);
  const hSpeed = (input.boost ? 54 : 22) * altFactor * ramp;
  const vSpeed = (input.boost ? 30 : 14) * Math.min(1.8, altFactor) * ramp;
  const fwd = forwardVectorFromHeadingDeg(yawDeg);
  const rgt = rightVectorFromHeadingDeg(yawDeg);
  const targetX = (fwd.x * moveF + rgt.x * moveR) * hSpeed;
  const targetZ = (fwd.z * moveF + rgt.z * moveR) * hSpeed;
  const targetY = Math.max(-1, Math.min(1, input.vertical)) * vSpeed;
  const lambda = hasInput ? 4.8 : 9.0;
  const alpha = 1 - Math.exp(-lambda * Math.max(0, dt));
  return {
    x: vel.x + (targetX - vel.x) * alpha,
    y: vel.y + (targetY - vel.y) * alpha,
    z: vel.z + (targetZ - vel.z) * alpha,
  };
}
