import { getLightingPresetConfig } from './sunDirection.ts';
import * as THREE from 'three';
import { AGORA_METRICS } from './agoraGeometry.ts';
import { BOULEUTERION_METRICS } from './bouleuterionGeometry.ts';
import { CIVIC_ROT_Y, VILLA_ROT_Y } from './civicTransform.ts';
import type { LightingPreset, QualityPreset } from '../state/useIasosStore.ts';

/**
 * Physically plausible 2-bounce radiosity & directional irradiance-volume GI baker
 * plus dynamic L2 Spherical Harmonics light probe for ancient Iasos (150 CE).
 *
 * - Builds lightweight static proxy AABBs in civic-local and villa-local frames
 *   directly from archaeological metrics with linear diffuse surface albedos.
 * - Pass 1 (Direct Sun/Sky + Bounce 1): traces stratified Fibonacci sphere rays
 *   against proxy boxes; upper escaping rays accumulate skyVis & sky radiance;
 *   surface hits fire 1 sun shadow ray and accumulate two directional bounce bands:
 *     - upIrradiance   (rays from below/low horizontal -> lights ceilings, beams, soffits)
 *     - sideIrradiance (rays from horizontal/above     -> lights walls, benches, floors)
 * - Pass 2 (Bounce 2): 2 iterations of occlusion-aware 6-neighbor radiosity diffusion
 *   blocked whenever the midpoint crosses a solid proxy box (prevents wall light leaks!),
 *   plus solid-voxel padding from adjacent air voxels (prevents trilinear dark seams!).
 * - Low quality preset allocates zero 3D textures (analytic bounce + SH probe fallback).
 */

export const GI_MAX_RADIANCE = 2.5;

export interface GiVolumeBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export const CIVIC_GI_BOUNDS: GiVolumeBounds = {
  minX: -28,
  maxX: 66,
  minY: 4.2,
  maxY: 13.8,
  minZ: -88,
  maxZ: 52,
};

export const VILLA_GI_BOUNDS: GiVolumeBounds = {
  minX: -13,
  maxX: 12,
  minY: 23.3,
  maxY: 30.5,
  minZ: -14,
  maxZ: 18,
};

interface ProxyBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Linear diffuse albedo [r, g, b] for upward/side faces. */
  albedo: [number, number, number];
  /** Optional distinct underside linear albedo (e.g. cedar roof soffit vs terracotta top). */
  bottomAlbedo?: [number, number, number];
  /** Solid occluder walls block 6-neighbor radiosity diffusion & get boundary padded. */
  blocksDiffusion: boolean;
}

export interface GiSample {
  upRad: [number, number, number];
  sideRad: [number, number, number];
  skyVis: number;
  indirectAo: number;
}

export interface GiBakedVolume {
  upTex: THREE.Data3DTexture;
  sideTex: THREE.Data3DTexture;
  bounds: GiVolumeBounds;
  dims: [number, number, number];
  stats: {
    voxelCount: number;
    bakeMs: number;
    vramBytes: number;
  };
  dispose: () => void;
}

export interface GiBakerResult {
  civic: GiBakedVolume | null;
  villa: GiBakedVolume | null;
  probeSh: THREE.SphericalHarmonics3;
  sunBounceColor: THREE.Color;
  skyBounceColor: THREE.Color;
  seaBounceColor: THREE.Color;
  totalBakeMs: number;
  totalVramBytes: number;
  dispose: () => void;
}

function rotateWorldDirToLocal(dir: THREE.Vector3, rotY: number): [number, number, number] {
  // Inverse of Three.js Y rotation (world = R(rotY) * local -> local = R(-rotY) * world)
  const c = Math.cos(-rotY);
  const s = Math.sin(-rotY);
  const lx = dir.x * c + dir.z * s;
  const lz = -dir.x * s + dir.z * c;
  const len = Math.hypot(lx, dir.y, lz) || 1;
  return [lx / len, dir.y / len, lz / len];
}

function makeBox(
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  albedo: [number, number, number],
  blocksDiffusion: boolean,
  bottomAlbedo?: [number, number, number]
): ProxyBox {
  return {
    minX: cx - sx * 0.5,
    maxX: cx + sx * 0.5,
    minY: cy - sy * 0.5,
    maxY: cy + sy * 0.5,
    minZ: cz - sz * 0.5,
    maxZ: cz + sz * 0.5,
    albedo,
    bottomAlbedo,
    blocksDiffusion,
  };
}

/** Static proxy AABBs matching Agora, Stoas, Bouleuterion & South Agora in civic-local space. */
export function buildCivicGiProxy(): ProxyBox[] {
  const m = AGORA_METRICS;
  const b = BOULEUTERION_METRICS;
  const baseY = m.baseY; // 4.5
  const nsTotalW = m.outerMaxX - m.outerMinX; // 76.65
  const nsCenterX = (m.outerMinX + m.outerMaxX) / 2; // 18.075
  const ewLen = m.courtMaxZ - m.courtMinZ; // 82.0
  const nStoaCZ = m.courtMinZ - m.northStoaDepth / 2; // -73.75
  const sStoaD = m.outerMaxZ - 0.1 - m.courtMaxZ; // 12.90
  const sStoaCZ = m.courtMaxZ + sStoaD / 2; // 21.45
  const wStoaCX = m.outerMinX + m.westStoaDepth / 2; // -16.625
  const eStoaCX = m.courtMaxX + m.eastStoaDepth / 2; // 52.70

  const marbleFloor: [number, number, number] = [0.80, 0.76, 0.68];
  const limestone: [number, number, number] = [0.64, 0.58, 0.48];
  const terracotta: [number, number, number] = [0.46, 0.30, 0.23];
  const cedar: [number, number, number] = [0.30, 0.22, 0.16];
  const redFrieze: [number, number, number] = [0.58, 0.26, 0.19];
  const boulSeat: [number, number, number] = [0.76, 0.72, 0.63];
  const orchestraRed: [number, number, number] = [0.60, 0.34, 0.28];

  const roofBottomY = baseY + 4.55; // 9.05 m (matches actual stoa ceilingSoffitsGeo at baseY + 4.555)
  const roofCenterY = roofBottomY + 0.65;
  const wallH = m.wallHeight + 0.8;

  return [
    // Continuous Proconnesos marble plaza floor (reflects blazing afternoon sun upward into colonnades!)
    makeBox(m.centerX, baseY - 0.2, m.centerZ, nsTotalW + 14, 0.6, ewLen + 36, marbleFloor, false),

    // 4 Stoa covered roofs (solid occluders blocking direct sun & open-sky IBL; cedar soffits bounce warmly!)
    makeBox(nsCenterX, roofCenterY, nStoaCZ, nsTotalW, 1.3, m.northStoaDepth + 0.8, terracotta, true, cedar),
    makeBox(nsCenterX, roofCenterY, sStoaCZ, nsTotalW, 1.3, sStoaD + 0.8, terracotta, true, cedar),
    makeBox(wStoaCX, roofCenterY, m.centerZ, m.westStoaDepth + 0.8, 1.3, ewLen + 2.0, terracotta, true, cedar),
    makeBox(eStoaCX, roofCenterY, m.centerZ, m.eastStoaDepth + 0.8, 1.3, ewLen + 2.0, terracotta, true, cedar),

    // 4 Stoa back ashlar walls (with warm red polychrome upper frieze band)
    makeBox(nsCenterX, baseY + wallH * 0.5, m.outerMinZ + 0.45, nsTotalW, wallH, 0.9, limestone, true),
    makeBox(wStoaCX - m.westStoaDepth * 0.5 + 0.45, baseY + wallH * 0.5, m.centerZ, 0.9, wallH, ewLen + m.northStoaDepth + sStoaD, limestone, true),
    makeBox(eStoaCX + m.eastStoaDepth * 0.5 - 0.45, baseY + wallH * 0.5, m.centerZ, 0.9, wallH, ewLen + m.northStoaDepth + sStoaD, limestone, true),
    // South back wall split loosely around central south portal
    makeBox(-4.5, baseY + wallH * 0.5, m.outerMaxZ - 0.45, 31.0, wallH, 0.9, limestone, true),
    makeBox(39.8, baseY + wallH * 0.5, m.outerMaxZ - 0.45, 32.8, wallH, 0.9, limestone, true),

    // Polychrome frieze strips along court edges (contribute authentic warm red-terracotta color bleed)
    makeBox(nsCenterX, baseY + 5.35, m.courtMinZ - 0.1, m.courtWidthEW, 0.65, 0.45, redFrieze, false),
    makeBox(nsCenterX, baseY + 5.35, m.courtMaxZ + 0.1, m.courtWidthEW, 0.65, 0.45, redFrieze, false),
    makeBox(m.courtMinX - 0.1, baseY + 5.35, m.centerZ, 0.45, 0.65, ewLen, redFrieze, false),
    makeBox(m.courtMaxX + 0.1, baseY + 5.35, m.centerZ, 0.45, 0.65, ewLen, redFrieze, false),

    // Central Agora Naiskos plinth & walls
    makeBox(m.naiskosX, baseY + 1.8, m.naiskosZ, m.naiskosExtW, 3.6, m.naiskosExtD, boulSeat, true),

    // Bouleuterion (open-sky council hall behind SW South Stoa corner)
    makeBox(0, b.baseY - 0.1, (b.facadeZ + b.backZ) * 0.5, b.facadeWidthK, 0.4, b.backZ - b.facadeZ, marbleFloor, false),
    makeBox(0, b.baseY + 0.12, 35.8, 5.2, 0.15, 5.2, orchestraRed, false),
    // Bouleuterion perimeter walls (NE facade split around doorway 'a')
    makeBox(-9.8, b.baseY + 2.6, b.facadeZ, 6.0, 5.2, 0.85, limestone, true),
    makeBox(3.8, b.baseY + 2.6, b.facadeZ, 18.0, 5.2, 0.85, limestone, true),
    makeBox(-b.facadeWidthK * 0.5, b.baseY + 2.6, (b.facadeZ + b.backZ) * 0.5, 0.85, 5.2, b.backZ - b.facadeZ, limestone, true),
    makeBox(b.facadeWidthK * 0.5, b.baseY + 2.6, (b.facadeZ + b.backZ) * 0.5, 0.85, 5.2, b.backZ - b.facadeZ, limestone, true),
    makeBox(0, b.baseY + 2.6, b.backZ, b.facadeWidthK, 5.2, 0.85, limestone, true),
    // Bouleuterion elevated seating tier proxy & perimeter eaves
    makeBox(0, b.baseY + 2.0, b.backZ - 3.6, b.facadeWidthK - 3.2, 2.8, 4.8, boulSeat, false),
    makeBox(0, b.baseY + 5.3, b.facadeZ + 1.2, b.facadeWidthK + 1.0, 0.6, 2.4, terracotta, true, cedar),
    makeBox(0, b.baseY + 5.3, b.backZ - 1.2, b.facadeWidthK + 1.0, 0.6, 2.4, terracotta, true, cedar),

    // South Agora side portico hint east of Bouleuterion
    makeBox(34.0, baseY + 5.2, 39.5, 22.0, 0.7, 6.2, terracotta, true, cedar),
  ];
}

/** Static proxy AABBs matching Villa I (House of the Mosaics) in villa-local space. */
export function buildVillaGiProxy(): ProxyBox[] {
  const baseY = 23.5;
  const westX = -9.80;
  const eastX = 8.25;
  const northZ = -11.0;
  const southZ = 15.04;
  const midX = (westX + eastX) * 0.5;
  const totalW = eastX - westX; // 18.05
  const totalD = southZ - northZ; // 26.04

  const marbleCourt: [number, number, number] = [0.78, 0.74, 0.65];
  const warmPlaster: [number, number, number] = [0.78, 0.72, 0.60];
  const ochrePlaster: [number, number, number] = [0.72, 0.53, 0.34];
  const terracotta: [number, number, number] = [0.46, 0.30, 0.23];
  const cedar: [number, number, number] = [0.30, 0.22, 0.16];

  return [
    // Main peristyle marble court floor
    makeBox(midX, baseY - 0.05, (northZ + southZ) * 0.5, totalW + 2.0, 0.35, totalD + 2.0, marbleCourt, false),
    // North exterior windbreak wall (split around 2.0 m visitor door at x = 0)
    makeBox(-5.4, baseY + 2.1, northZ, 8.8, 4.2, 0.65, warmPlaster, true),
    makeBox(4.62, baseY + 2.1, northZ, 7.25, 4.2, 0.65, warmPlaster, true),
    // West, East, South perimeter walls
    makeBox(westX, baseY + 2.1, (northZ + southZ) * 0.5, 0.65, 4.2, totalD, warmPlaster, true),
    makeBox(eastX, baseY + 2.1, (northZ + southZ) * 0.5, 0.65, 4.2, totalD, warmPlaster, true),
    makeBox(midX, baseY + 2.1, southZ, totalW, 4.2, 0.65, warmPlaster, true),
    // Interior Room 2–5 partition walls (ochre plaster bounce!)
    makeBox(-4.51, baseY + 2.1, -6.5, 0.45, 4.2, 9.0, ochrePlaster, true),
    makeBox(-0.88, baseY + 2.1, -7.2, 0.45, 4.2, 7.6, ochrePlaster, true),
    makeBox(3.05, baseY + 2.1, -7.2, 0.45, 4.2, 7.6, ochrePlaster, true),
    // North wing roof covering Rooms 1–5 + pastas
    makeBox(midX, baseY + 4.55, -3.9, totalW + 0.8, 0.8, 14.4, terracotta, true, cedar),
    // South / West / East 3-sided peristyle roofs leaving central sunlit court OPEN!
    makeBox(midX, baseY + 4.15, southZ - 1.9, totalW + 0.8, 0.7, 3.8, terracotta, true, cedar),
    makeBox(westX + 1.6, baseY + 4.15, 9.0, 3.2, 0.7, 12.2, terracotta, true, cedar),
    makeBox(eastX - 1.6, baseY + 4.15, 9.0, 3.2, 0.7, 12.2, terracotta, true, cedar),
  ];
}

function pointInsideAnySolid(x: number, y: number, z: number, boxes: ProxyBox[], pad = 0): boolean {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.blocksDiffusion) continue;
    if (
      x >= b.minX - pad && x <= b.maxX + pad &&
      y >= b.minY - pad && y <= b.maxY + pad &&
      z >= b.minZ - pad && z <= b.maxZ + pad
    ) {
      return true;
    }
  }
  return false;
}

interface RayHit {
  t: number;
  nx: number;
  ny: number;
  nz: number;
  r: number;
  g: number;
  b: number;
}

function raycastBoxes(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxT: number,
  boxes: ProxyBox[],
  out: RayHit
): boolean {
  let bestT = maxT;
  let hit = false;
  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
  const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    let t1 = (b.minX - ox) * invX;
    let t2 = (b.maxX - ox) * invX;
    let tmin = t1 < t2 ? t1 : t2;
    let tmax = t1 < t2 ? t2 : t1;
    let nx = t1 < t2 ? -1 : 1;
    let ny = 0;
    let nz = 0;

    t1 = (b.minY - oy) * invY;
    t2 = (b.maxY - oy) * invY;
    const tymin = t1 < t2 ? t1 : t2;
    const tymax = t1 < t2 ? t2 : t1;
    if (tymin > tmax || tmin > tymax) continue;
    if (tymin > tmin) {
      tmin = tymin;
      nx = 0;
      ny = t1 < t2 ? -1 : 1;
      nz = 0;
    }
    if (tymax < tmax) tmax = tymax;

    t1 = (b.minZ - oz) * invZ;
    t2 = (b.maxZ - oz) * invZ;
    const tzmin = t1 < t2 ? t1 : t2;
    const tzmax = t1 < t2 ? t2 : t1;
    if (tzmin > tmax || tmin > tzmax) continue;
    if (tzmin > tmin) {
      tmin = tzmin;
      nx = 0;
      ny = 0;
      nz = t1 < t2 ? -1 : 1;
    }
    if (tzmax < tmax) tmax = tzmax;

    if (tmin > 0.04 && tmin < bestT) {
      bestT = tmin;
      out.t = tmin;
      out.nx = nx;
      out.ny = ny;
      out.nz = nz;
      const alb = ny < -0.5 && b.bottomAlbedo ? b.bottomAlbedo : b.albedo;
      out.r = alb[0];
      out.g = alb[1];
      out.b = alb[2];
      hit = true;
    }
  }
  return hit;
}

function anyShadowHit(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxT: number,
  boxes: ProxyBox[],
  tmp: RayHit
): boolean {
  return raycastBoxes(ox, oy, oz, dx, dy, dz, maxT, boxes, tmp);
}

function buildFibonacciSphereDirs(count: number): Array<[number, number, number]> {
  const dirs: Array<[number, number, number]> = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(1, count - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    dirs.push([Math.cos(theta) * r, y, Math.sin(theta) * r]);
  }
  return dirs;
}

function make3DTexture(
  data: Uint8Array,
  nx: number,
  ny: number,
  nz: number
): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(data, nx, ny, nz);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function bakeSingleVolume(
  bounds: GiVolumeBounds,
  dims: [number, number, number],
  rayCount: number,
  boxes: ProxyBox[],
  localSunDir: [number, number, number],
  sunCol: [number, number, number],
  skyCol: [number, number, number],
  groundFallback: [number, number, number]
): GiBakedVolume {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const [nx, ny, nz] = dims;
  const total = nx * ny * nz;
  const dirs = buildFibonacciSphereDirs(rayCount);

  const upR = new Float32Array(total);
  const upG = new Float32Array(total);
  const upB = new Float32Array(total);
  const sideR = new Float32Array(total);
  const sideG = new Float32Array(total);
  const sideB = new Float32Array(total);
  const skyVisArr = new Float32Array(total);
  const aoArr = new Float32Array(total);
  const solid = new Uint8Array(total);

  const spanX = bounds.maxX - bounds.minX;
  const spanY = bounds.maxY - bounds.minY;
  const spanZ = bounds.maxZ - bounds.minZ;
  const stepX = spanX / nx;
  const stepY = spanY / ny;
  const stepZ = spanZ / nz;
  const hit: RayHit = { t: 0, nx: 0, ny: 0, nz: 0, r: 0, g: 0, b: 0 };
  const shHit: RayHit = { t: 0, nx: 0, ny: 0, nz: 0, r: 0, g: 0, b: 0 };

  const idxOf = (ix: number, iy: number, iz: number) => ix + nx * (iy + ny * iz);
  const posOf = (ix: number, iy: number, iz: number): [number, number, number] => [
    bounds.minX + (ix + 0.5) * stepX,
    bounds.minY + (iy + 0.5) * stepY,
    bounds.minZ + (iz + 0.5) * stepZ,
  ];

  // Pass 1: Direct sun/sky gather + Bounce 1 directional radiosity
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const id = idxOf(ix, iy, iz);
        const [vx, vy, vz] = posOf(ix, iy, iz);
        if (pointInsideAnySolid(vx, vy, vz, boxes, 0.08)) {
          solid[id] = 1;
          continue;
        }

        let uR = 0, uG = 0, uB = 0, uCnt = 0;
        let sR = 0, sG = 0, sB = 0, sCnt = 0;
        let skyHits = 0, skyTotal = 0;
        let aoOpen = 0;

        for (let ri = 0; ri < rayCount; ri++) {
          const [dx, dy, dz] = dirs[ri];
          const didHit = raycastBoxes(vx, vy, vz, dx, dy, dz, 42.0, boxes, hit);
          if (dy > 0.05) skyTotal += 1;

          let rLum = 0;
          let gLum = 0;
          let bLum = 0;
          if (!didHit) {
            aoOpen += 1;
            if (dy > 0.05) {
              skyHits += 1;
              rLum = skyCol[0];
              gLum = skyCol[1];
              bLum = skyCol[2];
            } else {
              // Escaping horizontal/low rays see sunlit ground/horizon bounce
              rLum = groundFallback[0] * 0.55;
              gLum = groundFallback[1] * 0.55;
              bLum = groundFallback[2] * 0.55;
            }
          } else {
            if (hit.t > 1.75) aoOpen += 1;
            const hx = vx + dx * hit.t + hit.nx * 0.16;
            const hy = vy + dy * hit.t + hit.ny * 0.16;
            const hz = vz + dz * hit.t + hit.nz * 0.16;
            const ndotl = Math.max(0, hit.nx * localSunDir[0] + hit.ny * localSunDir[1] + hit.nz * localSunDir[2]);
            let sunVis = 0;
            if (ndotl > 0.01) {
              sunVis = anyShadowHit(hx, hy, hz, localSunDir[0], localSunDir[1], localSunDir[2], 65.0, boxes, shHit) ? 0 : 1;
            }
            // Surface exitance = (direct sun + open-sky ambient) * linear surface albedo
            const skyAmb = Math.max(0.18, hit.ny * 0.5 + 0.5) * 0.34;
            rLum = (sunVis * ndotl * sunCol[0] + skyCol[0] * skyAmb) * hit.r;
            gLum = (sunVis * ndotl * sunCol[1] + skyCol[1] * skyAmb) * hit.g;
            bLum = (sunVis * ndotl * sunCol[2] + skyCol[2] * skyAmb) * hit.b;
          }

          if (dy <= 0.35) {
            uR += rLum; uG += gLum; uB += bLum; uCnt += 1;
          }
          if (dy > -0.35) {
            sR += rLum; sG += gLum; sB += bLum; sCnt += 1;
          }
        }

        if (uCnt > 0) {
          upR[id] = uR / uCnt;
          upG[id] = uG / uCnt;
          upB[id] = uB / uCnt;
        }
        if (sCnt > 0) {
          sideR[id] = sR / sCnt;
          sideG[id] = sG / sCnt;
          sideB[id] = sB / sCnt;
        }
        skyVisArr[id] = skyTotal > 0 ? skyHits / skyTotal : 1;
        aoArr[id] = aoOpen / rayCount;
      }
    }
  }

  // Pass 2: 2 iterations of occlusion-aware 6-neighbor radiosity diffusion (Bounce 2!)
  const tmpUR = new Float32Array(total);
  const tmpUG = new Float32Array(total);
  const tmpUB = new Float32Array(total);
  const tmpSR = new Float32Array(total);
  const tmpSG = new Float32Array(total);
  const tmpSB = new Float32Array(total);
  const nDirs: ReadonlyArray<[number, number, number]> = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ];

  for (let pass = 0; pass < 2; pass++) {
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < ny; iy++) {
        for (let ix = 0; ix < nx; ix++) {
          const id = idxOf(ix, iy, iz);
          if (solid[id]) continue;
          const [vx, vy, vz] = posOf(ix, iy, iz);
          let accUR = 0, accUG = 0, accUB = 0;
          let accSR = 0, accSG = 0, accSB = 0;
          let wSum = 0;
          for (let d = 0; d < 6; d++) {
            const jx = ix + nDirs[d][0];
            const jy = iy + nDirs[d][1];
            const jz = iz + nDirs[d][2];
            if (jx < 0 || jx >= nx || jy < 0 || jy >= ny || jz < 0 || jz >= nz) continue;
            const nid = idxOf(jx, jy, jz);
            if (solid[nid]) continue;
            const [nvx, nvy, nvz] = posOf(jx, jy, jz);
            // Strictly block transfer across solid walls to prevent light leaking!
            if (pointInsideAnySolid((vx + nvx) * 0.5, (vy + nvy) * 0.5, (vz + nvz) * 0.5, boxes, 0)) continue;
            accUR += upR[nid]; accUG += upG[nid]; accUB += upB[nid];
            accSR += sideR[nid]; accSG += sideG[nid]; accSB += sideB[nid];
            wSum += 1;
          }
          if (wSum > 0) {
            const inv = 1 / wSum;
            tmpUR[id] = upR[id] * 0.58 + accUR * inv * 0.42;
            tmpUG[id] = upG[id] * 0.58 + accUG * inv * 0.42;
            tmpUB[id] = upB[id] * 0.58 + accUB * inv * 0.42;
            tmpSR[id] = sideR[id] * 0.58 + accSR * inv * 0.42;
            tmpSG[id] = sideG[id] * 0.58 + accSG * inv * 0.42;
            tmpSB[id] = sideB[id] * 0.58 + accSB * inv * 0.42;
          } else {
            tmpUR[id] = upR[id]; tmpUG[id] = upG[id]; tmpUB[id] = upB[id];
            tmpSR[id] = sideR[id]; tmpSG[id] = sideG[id]; tmpSB[id] = sideB[id];
          }
        }
      }
    }
    upR.set(tmpUR); upG.set(tmpUG); upB.set(tmpUB);
    sideR.set(tmpSR); sideG.set(tmpSG); sideB.set(tmpSB);
  }

  // Boundary padding: solid voxels copy average of adjacent air voxels (prevents dark trilinear seams!)
  for (let iz = 0; iz < nz; iz++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const id = idxOf(ix, iy, iz);
        if (!solid[id]) continue;
        let aUR = 0, aUG = 0, aUB = 0;
        let aSR = 0, aSG = 0, aSB = 0;
        let aSky = 0, aAo = 0, minSky = 1, minAo = 1, cnt = 0;
        for (let d = 0; d < 6; d++) {
          const jx = ix + nDirs[d][0];
          const jy = iy + nDirs[d][1];
          const jz = iz + nDirs[d][2];
          if (jx < 0 || jx >= nx || jy < 0 || jy >= ny || jz < 0 || jz >= nz) continue;
          const nid = idxOf(jx, jy, jz);
          if (solid[nid]) continue;
          aUR += upR[nid]; aUG += upG[nid]; aUB += upB[nid];
          aSR += sideR[nid]; aSG += sideG[nid]; aSB += sideB[nid];
          aSky += skyVisArr[nid]; aAo += aoArr[nid];
          if (skyVisArr[nid] < minSky) minSky = skyVisArr[nid];
          if (aoArr[nid] < minAo) minAo = aoArr[nid];
          cnt += 1;
        }
        if (cnt > 0) {
          const inv = 1 / cnt;
          upR[id] = aUR * inv; upG[id] = aUG * inv; upB[id] = aUB * inv;
          sideR[id] = aSR * inv; sideG[id] = aSG * inv; sideB[id] = aSB * inv;
          // Bias solid-wall skyVis/AO toward adjacent sheltered air so exterior sky never bleeds onto interior stoa walls
          skyVisArr[id] = minSky * 0.72 + aSky * inv * 0.28;
          aoArr[id] = minAo * 0.60 + aAo * inv * 0.40;
        } else {
          upR[id] = groundFallback[0] * 0.28; upG[id] = groundFallback[1] * 0.28; upB[id] = groundFallback[2] * 0.28;
          sideR[id] = skyCol[0] * 0.22; sideG[id] = skyCol[1] * 0.22; sideB[id] = skyCol[2] * 0.22;
          skyVisArr[id] = 0.22;
          aoArr[id] = 0.45;
        }
      }
    }
  }

  const invMax = 255 / GI_MAX_RADIANCE;
  const clampByte = (v: number) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
  const upData = new Uint8Array(total * 4);
  const sideData = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    upData[o] = clampByte(upR[i] * invMax);
    upData[o + 1] = clampByte(upG[i] * invMax);
    upData[o + 2] = clampByte(upB[i] * invMax);
    upData[o + 3] = clampByte(skyVisArr[i] * 255);

    sideData[o] = clampByte(sideR[i] * invMax);
    sideData[o + 1] = clampByte(sideG[i] * invMax);
    sideData[o + 2] = clampByte(sideB[i] * invMax);
    sideData[o + 3] = clampByte(aoArr[i] * 255);
  }

  const upTex = make3DTexture(upData, nx, ny, nz);
  const sideTex = make3DTexture(sideData, nx, ny, nz);
  const bakeMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  const vramBytes = upData.byteLength + sideData.byteLength;

  return {
    upTex,
    sideTex,
    bounds,
    dims,
    stats: { voxelCount: total, bakeMs, vramBytes },
    dispose: () => {
      upTex.dispose();
      sideTex.dispose();
    },
  };
}

/**
 * Calibrated L2 Spherical Harmonics light probe for dynamic objects (boats, braziers,
 * statues, market stalls, foliage) so they integrate consistently with bounced light.
 */
export function computeDynamicLightProbeSH(lightingPreset: LightingPreset): THREE.SphericalHarmonics3 {
  const cfg = getLightingPresetConfig(lightingPreset);
  const isAfternoon = lightingPreset === 'late_afternoon';
  const isSunrise = lightingPreset === 'sunrise';
  const isNight = lightingPreset === 'full_moon';
  const sh = new THREE.SphericalHarmonics3();
  const dirs = buildFibonacciSphereDirs(64);
  const zenith = new THREE.Color(
    isNight ? '#0a1932' : isSunrise ? '#304870' : isAfternoon ? '#2d4a7c' : '#2d6cb5'
  );
  const horizon = new THREE.Color(
    isNight ? '#243c60' : isSunrise ? '#ebb086' : isAfternoon ? '#e8ab74' : '#bfd8ee'
  );
  const groundBounce = new THREE.Color(
    isNight ? '#101a28' : isSunrise ? '#9c7258' : isAfternoon ? '#b48655' : '#a89779'
  );
  const sunGlow = new THREE.Color(
    isNight ? '#8eb6ee' : isSunrise ? '#ffbd7c' : isAfternoon ? '#ffbd72' : '#fff2d6'
  );
  const sunDir = new THREE.Vector3(...cfg.sunPos).normalize();

  const tmpDir = new THREE.Vector3();
  const tmpCol = new THREE.Color();
  const weight = 4 / dirs.length;

  for (let i = 0; i < dirs.length; i++) {
    const [dx, dy, dz] = dirs[i];
    tmpDir.set(dx, dy, dz);
    if (dy >= 0) {
      tmpCol.copy(horizon).lerp(zenith, Math.pow(Math.max(0, dy), 0.72));
      const sunAmt = Math.max(0, tmpDir.dot(sunDir));
      const sunFactor = Math.pow(sunAmt, 4) * 0.45;
      tmpCol.r += sunGlow.r * sunFactor;
      tmpCol.g += sunGlow.g * sunFactor;
      tmpCol.b += sunGlow.b * sunFactor;
    } else {
      tmpCol.copy(horizon).lerp(groundBounce, Math.min(1, Math.abs(dy) * 1.35));
    }
    const c = sh.coefficients;
    // Project radiance onto L0/L1/L2 SH basis matching Three.js SphericalHarmonics3.getBasisAt
    const basis = [
      0.282095,
      0.488603 * dy,
      0.488603 * dz,
      0.488603 * dx,
      1.092548 * dx * dy,
      1.092548 * dy * dz,
      0.315392 * (3 * dz * dz - 1),
      1.092548 * dx * dz,
      0.546274 * (dx * dx - dy * dy),
    ];
    for (let k = 0; k < 9; k++) {
      c[k].x += tmpCol.r * basis[k] * weight;
      c[k].y += tmpCol.g * basis[k] * weight;
      c[k].z += tmpCol.b * basis[k] * weight;
    }
  }
  return sh;
}

/** Main entry point baking Civic Core & Villa I irradiance volumes + dynamic SH probe. */
export function bakeGiVolumes(
  lightingPreset: LightingPreset,
  qualityPreset: QualityPreset
): GiBakerResult {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const cfg = getLightingPresetConfig(lightingPreset);
  const isAfternoon = lightingPreset === 'late_afternoon';
  const isSunrise = lightingPreset === 'sunrise';
  const isNight = lightingPreset === 'full_moon';
  const sunWorldDir = new THREE.Vector3(...cfg.sunPos).normalize();

  // Linear sky/sun/ground energy balanced for physical 2-bounce radiosity (no double-counting!)
  const sunCol: [number, number, number] = isNight
    ? [0.32, 0.44, 0.68]
    : isSunrise
      ? [1.95, 1.18, 0.72]
      : isAfternoon
        ? [2.15, 1.34, 0.72]
        : [2.15, 1.96, 1.62];
  const skyCol: [number, number, number] = isNight
    ? [0.10, 0.16, 0.28]
    : isSunrise
      ? [0.46, 0.40, 0.50]
      : isAfternoon
        ? [0.44, 0.42, 0.46]
        : [0.40, 0.56, 0.78];
  const groundFallback: [number, number, number] = isNight
    ? [0.06, 0.10, 0.18]
    : isSunrise
      ? [0.80, 0.56, 0.40]
      : isAfternoon
        ? [0.92, 0.62, 0.36]
        : [0.84, 0.76, 0.60];

  const probeSh = computeDynamicLightProbeSH(lightingPreset);
  const sunBounceColor = new THREE.Color(
    ...(isNight
      ? [0.18, 0.26, 0.42]
      : isSunrise
        ? [0.92, 0.62, 0.42]
        : isAfternoon
          ? [0.94, 0.62, 0.36]
          : [0.88, 0.80, 0.64])
  );
  const skyBounceColor = new THREE.Color(
    ...(isNight
      ? [0.12, 0.19, 0.34]
      : isSunrise
        ? [0.54, 0.44, 0.58]
        : isAfternoon
          ? [0.48, 0.46, 0.54]
          : [0.44, 0.62, 0.86])
  );
  const seaBounceColor = new THREE.Color(
    ...(isNight
      ? [0.08, 0.18, 0.30]
      : isSunrise
        ? [0.24, 0.42, 0.52]
        : isAfternoon
          ? [0.22, 0.48, 0.52]
          : [0.18, 0.58, 0.66])
  );

  if (qualityPreset === 'low') {
    return {
      civic: null,
      villa: null,
      probeSh,
      sunBounceColor,
      skyBounceColor,
      seaBounceColor,
      totalBakeMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart,
      totalVramBytes: 0,
      dispose: () => {},
    };
  }

  const civicDims: [number, number, number] = qualityPreset === 'high' ? [32, 6, 44] : [24, 5, 34];
  const villaDims: [number, number, number] = qualityPreset === 'high' ? [16, 5, 20] : [12, 4, 15];
  const rays = qualityPreset === 'high' ? 18 : 12;

  const civic = bakeSingleVolume(
    CIVIC_GI_BOUNDS,
    civicDims,
    rays,
    buildCivicGiProxy(),
    rotateWorldDirToLocal(sunWorldDir, CIVIC_ROT_Y),
    sunCol,
    skyCol,
    groundFallback
  );
  const villa = bakeSingleVolume(
    VILLA_GI_BOUNDS,
    villaDims,
    rays,
    buildVillaGiProxy(),
    rotateWorldDirToLocal(sunWorldDir, VILLA_ROT_Y),
    sunCol,
    skyCol,
    groundFallback
  );

  const totalBakeMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;
  const totalVramBytes = civic.stats.vramBytes + villa.stats.vramBytes;

  return {
    civic,
    villa,
    probeSh,
    sunBounceColor,
    skyBounceColor,
    seaBounceColor,
    totalBakeMs,
    totalVramBytes,
    dispose: () => {
      civic.dispose();
      villa.dispose();
    },
  };
}

/** CPU trilinear readback helper for deterministic unit tests. */
export function sampleVolumeAtLocal(vol: GiBakedVolume, x: number, y: number, z: number): GiSample {
  const { bounds, dims, upTex, sideTex } = vol;
  const [nx, ny, nz] = dims;
  const u = Math.max(0, Math.min(1, (x - bounds.minX) / (bounds.maxX - bounds.minX)));
  const v = Math.max(0, Math.min(1, (y - bounds.minY) / (bounds.maxY - bounds.minY)));
  const w = Math.max(0, Math.min(1, (z - bounds.minZ) / (bounds.maxZ - bounds.minZ)));

  const fx = u * (nx - 1);
  const fy = v * (ny - 1);
  const fz = w * (nz - 1);
  const x0 = Math.floor(fx), x1 = Math.min(nx - 1, x0 + 1), tx = fx - x0;
  const y0 = Math.floor(fy), y1 = Math.min(ny - 1, y0 + 1), ty = fy - y0;
  const z0 = Math.floor(fz), z1 = Math.min(nz - 1, z0 + 1), tz = fz - z0;

  const upD = upTex.image.data as Uint8Array;
  const sideD = sideTex.image.data as Uint8Array;
  const read = (arr: Uint8Array, ix: number, iy: number, iz: number, ch: number) =>
    arr[(ix + nx * (iy + ny * iz)) * 4 + ch];

  const trilerp = (arr: Uint8Array, ch: number) => {
    const c000 = read(arr, x0, y0, z0, ch);
    const c100 = read(arr, x1, y0, z0, ch);
    const c010 = read(arr, x0, y1, z0, ch);
    const c110 = read(arr, x1, y1, z0, ch);
    const c001 = read(arr, x0, y0, z1, ch);
    const c101 = read(arr, x1, y0, z1, ch);
    const c011 = read(arr, x0, y1, z1, ch);
    const c111 = read(arr, x1, y1, z1, ch);
    const c00 = c000 + (c100 - c000) * tx;
    const c10 = c010 + (c110 - c010) * tx;
    const c01 = c001 + (c101 - c001) * tx;
    const c11 = c011 + (c111 - c011) * tx;
    const c0 = c00 + (c10 - c00) * ty;
    const c1 = c01 + (c11 - c01) * ty;
    return c0 + (c1 - c0) * tz;
  };

  const k = GI_MAX_RADIANCE / 255;
  return {
    upRad: [trilerp(upD, 0) * k, trilerp(upD, 1) * k, trilerp(upD, 2) * k],
    sideRad: [trilerp(sideD, 0) * k, trilerp(sideD, 1) * k, trilerp(sideD, 2) * k],
    skyVis: trilerp(upD, 3) / 255,
    indirectAo: trilerp(sideD, 3) / 255,
  };
}
