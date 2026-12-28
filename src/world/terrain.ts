import * as THREE from 'three';
import nearDemJson from '../../data/site/terrain-near.json';
import distantDemJson from '../../data/site/terrain-distant.json';
import { worldToCivicLocal } from './civicTransform.ts';
import { domainWarpedFbm2D, ridgedMultifractal2D } from './seededNoise.ts';

/**
 * Hybrid satellite coastline + 30 m DEM terrain pipeline for Iasos (~150 CE):
 *   - Coastline mask from OpenStreetMap Bing-satellite trace (ODbL, way 4519499 + way 183317012)
 *   - Interior elevations from Copernicus DEM GLO-30 (E16) projected to EPSG:32635 (UTM 35N)
 *   - Origin centered at true Agora civic plaza (37.279420°N, 27.584050°E)
 */

interface DemGrid {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  gridSpacingMeters: number;
  cols: number;
  rows: number;
  heights: number[];
}

const NEAR_GRID = nearDemJson as DemGrid;
const DISTANT_GRID = distantDemJson as DemGrid;

export const SEA_LEVEL_Y = 0.0;
export const AGORA_BASE_Y = 4.5;
export const BOULEUTERION_BASE_Y = 4.65;
export const MOSAICS_BASE_Y = 23.5;
export const THEATRE_ORCHESTRA_Y = 27.0;
export const TERRAIN_MIN_X = NEAR_GRID.minX;
export const TERRAIN_MAX_X = NEAR_GRID.maxX;
export const TERRAIN_MIN_Z = NEAR_GRID.minZ;
export const TERRAIN_MAX_Z = NEAR_GRID.maxZ;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic non-periodic 2D hash value noise for organic karst relief (ZERO sin*cos waffle grids!). */
function hashTerrain(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

function noise2Terrain(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hashTerrain(ix, iz);
  const b = hashTerrain(ix + 1, iz);
  const c = hashTerrain(ix, iz + 1);
  const d = hashTerrain(ix + 1, iz + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function terrainFbm(x: number, z: number): number {
  return (
    noise2Terrain(x * 0.045, z * 0.045) * 0.62 +
    noise2Terrain(x * 0.11 + 17.3, z * 0.11 - 9.1) * 0.38
  );
}

function bilinearSample(grid: DemGrid, x: number, z: number): number {
  const fx = (x - grid.minX) / grid.gridSpacingMeters;
  const fz = (z - grid.minZ) / grid.gridSpacingMeters;
  const c0 = Math.max(0, Math.min(grid.cols - 2, Math.floor(fx)));
  const r0 = Math.max(0, Math.min(grid.rows - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - c0));
  const tz = Math.max(0, Math.min(1, fz - r0));

  const idx00 = r0 * grid.cols + c0;
  const h00 = grid.heights[idx00];
  const h10 = grid.heights[idx00 + 1];
  const h01 = grid.heights[idx00 + grid.cols];
  const h11 = grid.heights[idx00 + grid.cols + 1];

  const h0 = h00 * (1 - tx) + h10 * tx;
  const h1 = h01 * (1 - tx) + h11 * tx;
  return h0 * (1 - tz) + h1 * tz;
}

/** Raw unflattened height (OSM coastline + GLO-30 EGM2008 metres; visual seabed < 0). */
export function sampleRawDemHeight(x: number, z: number): number {
  if (
    x >= NEAR_GRID.minX &&
    x <= NEAR_GRID.maxX &&
    z >= NEAR_GRID.minZ &&
    z <= NEAR_GRID.maxZ
  ) {
    return bilinearSample(NEAR_GRID, x, z);
  }
  return bilinearSample(DISTANT_GRID, x, z);
}

/**
 * Authoritative height function shared by render mesh, collision engine,
 * waypoints, orthographic map, and elevation cross-sections.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  let h = sampleRawDemHeight(x, z);
  const cl = worldToCivicLocal(x, z);

  // Non-periodic hash fBM cliff & rocky shoreline micro-relief ONLY outside architectural & quay pads
  const outsidePads =
    smoothstep(56, 74, Math.hypot(cl.x - 18, cl.z + 18)) *
    smoothstep(24, 38, Math.hypot(cl.x - 27, cl.z - 64)) *
    smoothstep(18, 28, Math.hypot(x - 207, z - 520)) *
    smoothstep(32, 46, Math.hypot(x - 201, z - 150)) *
    smoothstep(14, 24, Math.hypot(x - 148, z - 284));
  if (h > 1.2 && outsidePads > 0.01) {
    const rawSlope = Math.hypot(
      sampleRawDemHeight(x + 2, z) - sampleRawDemHeight(x - 2, z),
      sampleRawDemHeight(x, z + 2) - sampleRawDemHeight(x, z - 2)
    ) / 4.0;
    const cliffMask = smoothstep(0.18, 0.44, rawSlope);
    if (cliffMask > 0.01) {
      // Silhouette-protected 3-scale ridged karst + domain-warped relief ONLY outside architectural pads
      const karstRidge = ridgedMultifractal2D(x * 0.032, z * 0.032, 1500, 3, 0.5) - 0.5;
      const karstFlow = domainWarpedFbm2D(x * 0.022, z * 0.022, 1733, 3, 0.5, 0.85) - 0.5;
      h += (terrainFbm(x, z) * 0.45 + karstRidge * 0.55 + karstFlow * 0.40) * cliffMask * outsidePads;
    }
  }
  if (h > -2.0 && h < 5.2 && outsidePads > 0.01) {
    const inWestQuay = x >= -92 && x <= -32 && z >= 62 && z <= 160;
    const inEastQuay = x >= 340 && x <= 410 && z >= -15 && z <= 70;
    const inHarbourMoles = z > 580 && x > -165 && x < 105;
    if (!inWestQuay && !inEastQuay && !inHarbourMoles) {
      const coastBand = smoothstep(-2.0, -0.3, h) * (1 - smoothstep(2.2, 5.2, h));
      const coastNoise =
        noise2Terrain(x * 0.075, z * 0.075) * 0.6 +
        noise2Terrain(x * 0.18 + 11.7, z * 0.18 - 6.3) * 0.4;
      h += coastNoise * 0.72 * coastBand * outsidePads;
    }
  }

  // 1. Expanded Agora (62 × 82 m court / 87 × 107 m walled) + SE Tripartite Building pad (y = 4.5 m)
  const agoraFlat =
    (1 - smoothstep(52, 68, Math.abs(cl.x - 26))) *
    (1 - smoothstep(56, 70, Math.abs(cl.z + 27)));
  h = h * (1 - agoraFlat) + AGORA_BASE_Y * agoraFlat;

  // 2. North arrival causeway pad (civic local x in [6,30], z in [-112,-82])
  const northFlat =
    (1 - smoothstep(12, 24, Math.abs(cl.x - 18))) *
    smoothstep(-122, -104, cl.z) *
    (1 - smoothstep(-82, -72, cl.z));
  h = h * (1 - northFlat) + AGORA_BASE_Y * northFlat;

  // 3. Bouleuterion terrace pad immediately behind south stoa (y = 4.65 m)
  const boulFlat =
    (1 - smoothstep(15, 25, Math.abs(cl.x))) *
    (1 - smoothstep(12, 22, Math.abs(cl.z - 37.5)));
  h = h * (1 - boulFlat) + BOULEUTERION_BASE_Y * boulFlat;

  // 4. Elongated South Agora precinct pad adjacent to Bouleuterion (civic local 27, 64, 22×50 m, y = 4.9 m)
  const southAgoraFlat =
    (1 - smoothstep(12, 20, Math.abs(cl.x - 27))) *
    (1 - smoothstep(26, 36, Math.abs(cl.z - 64)));
  h = h * (1 - southAgoraFlat) + 4.9 * southAgoraFlat;

  // 5. Mainland Mausoleum pad (OSM way 1165379133: -112, -261, y = 2.8 m)
  const mausFlat =
    (1 - smoothstep(22, 34, Math.abs(x + 112))) *
    (1 - smoothstep(26, 38, Math.abs(z + 261)));
  h = h * (1 - mausFlat) + 2.8 * mausFlat;

  // 6. Western Harbour landward approach apron (behind waterline quay at x=-71, z=110)
  const wQuayFlat =
    (1 - smoothstep(10, 20, Math.abs(x + 50))) *
    (1 - smoothstep(26, 38, Math.abs(z - 110)));
  h = h * (1 - wQuayFlat) + 1.18 * wQuayFlat;

  // 7. Eastern Harbour landward dry apron (slopes cleanly beneath quay deck at x=+385, z=25)
  const eQuayFlat =
    (1 - smoothstep(14, 28, Math.abs(x - 350))) *
    (1 - smoothstep(22, 34, Math.abs(z - 25)));
  const eTarget = x < 368 ? 2.2 : 1.05;
  h = h * (1 - eQuayFlat) + eTarget * eQuayFlat;

  // 8. House of the Mosaics / Villa I terrace pad (Baldıran 2026 core + south peristyle: x∈[192,222], z∈[502,538], y = 23.5 m)
  const mosaicsFlat =
    (1 - smoothstep(15, 24, Math.abs(x - 207))) *
    (1 - smoothstep(18, 28, Math.abs(z - 520)));
  h = h * (1 - mosaicsFlat) + MOSAICS_BASE_Y * mosaicsFlat;

  // 9. Oriented semi-elliptical Theatre carved into the Acropolis hillside (TH-01/02: 65.375 × 39.225 m)
  // Exact inverse of TheatreComplex rotation={[0, -Math.PI * 0.25, 0]}:
  //   forward: dx = (lx - lz)/√2, dz = (lx + lz)/√2
  //   inverse: lx = (dx + dz)/√2, lz = (-dx + dz)/√2
  {
    const dx = x - 201;
    const dz = z - 150;
    const lx = (dx + dz) * Math.SQRT1_2;
    const lz = (-dx + dz) * Math.SQRT1_2;
    const r = Math.hypot(lx, lz / 1.20);
    const theta = Math.atan2(lx, lz / 1.20);
    const absTheta = Math.abs(theta);

    // 9a. Natural hillside earth embankment hugging the curved outer cavea up to the low perimeter parapet
    if (r >= 29.0 && r < 72.0) {
      const radInner = smoothstep(29.5, 32.2, r);
      const radOuter = 1 - smoothstep(35.5, 70.0, r);
      const angMask = 1 - smoothstep(Math.PI * 0.525, Math.PI * 0.68, absTheta);
      const embankMask = radInner * radOuter * angMask;
      const shoulderY =
        THEATRE_ORCHESTRA_Y +
        12.18 +
        Math.cos(theta) * 0.28 +
        terrainFbm(x * 0.035 + 11, z * 0.035 - 7) * 0.45;
      if (embankMask > 0.001 && shoulderY > h) {
        h = h * (1 - embankMask) + shoulderY * embankMask;
      }
    }
    // Gentle back-rim drainage terrace cap keeping the 40.1 m rear parapet coping exposed cleanly
    if (r >= 31.8 && r < 46.5 && absTheta < Math.PI * 0.54) {
      const terraceMask =
        smoothstep(31.8, 32.8, r) *
        (1 - smoothstep(36.0, 46.0, r)) *
        (1 - smoothstep(Math.PI * 0.48, Math.PI * 0.54, absTheta));
      const terraceMaxY = THEATRE_ORCHESTRA_Y + 12.35;
      if (terraceMask > 0.001 && h > terraceMaxY) {
        h = h * (1 - terraceMask) + terraceMaxY * terraceMask;
      }
    }

    // 9b. Walkable rear uphill entrance approach (TH-03: 5.230 m wide)
    if (lz > 35.0 && lz < 52.0 && Math.abs(lx) < 7.5) {
      const entX = 1 - smoothstep(2.9, 7.2, Math.abs(lx));
      const entZ = smoothstep(35.5, 38.2, lz) * (1 - smoothstep(42.0, 51.0, lz));
      const entMask = entX * entZ;
      const entTargetY = THEATRE_ORCHESTRA_Y + 11.92;
      if (entMask > 0.001 && h > entTargetY) {
        h = h * (1 - entMask) + entTargetY * entMask;
      }
    }

    // 9c. Strict interior bowl excavation underneath all 25 seat rows, diazoma & ambulatory
    if (r < 33.4 && absTheta < Math.PI * 0.56) {
      const innerRadMask = 1 - smoothstep(31.2, 32.5, r);
      const innerAngMask = 1 - smoothstep(Math.PI * 0.515, Math.PI * 0.555, absTheta);
      const bowlMask = innerRadMask * innerAngMask;
      let seatUnderY: number;
      if (r <= 9.0) {
        seatUnderY = THEATRE_ORCHESTRA_Y - 0.35;
      } else if (r <= 19.2) {
        seatUnderY = THEATRE_ORCHESTRA_Y + 0.48 + ((r - 9.05) / 0.78) * 0.42 - 1.15;
      } else if (r <= 21.5) {
        seatUnderY = THEATRE_ORCHESTRA_Y + 5.94 - 1.15;
      } else if (r <= 31.25) {
        seatUnderY = THEATRE_ORCHESTRA_Y + 6.96 + ((r - 21.65) / 0.80) * 0.42 - 1.15;
      } else {
        seatUnderY = THEATRE_ORCHESTRA_Y + 12.00 - 1.15;
      }
      if (bowlMask > 0.001 && h > seatUnderY) {
        h = h * (1 - bowlMask) + seatUnderY * bowlMask;
      }
    }

    // 9d. Flat orchestra floor pad & downhill parodos/stage apron
    const orchFlat = 1 - smoothstep(8.8, 12.8, r);
    h = h * (1 - orchFlat) + THEATRE_ORCHESTRA_Y * orchFlat;
    const parodosAndStageMask =
      (1 - smoothstep(14.0, 34.0, Math.abs(lx))) *
      smoothstep(-26.0, -16.0, lz) *
      (1 - smoothstep(-3.2, -0.5, lz));
    const apronTargetY = THEATRE_ORCHESTRA_Y - 0.12 + Math.max(0, Math.abs(lx) - 16.0) * 0.18;
    if (parodosAndStageMask > 0.001 && h > apronTargetY) {
      h = h * (1 - parodosAndStageMask) + apronTargetY * parodosAndStageMask;
    }
  }

  return h;
}

/**
 * Walkable floor elevation for the player controller & camera.
 * Keeps `sampleTerrainHeight` untouched so terrain mesh vertices never z-fight
 * against built stone slabs, stylobates, and harbour quays.
 */
export function sampleWalkFloorHeight(x: number, z: number): number {
  let h = sampleTerrainHeight(x, z);
  const cl = worldToCivicLocal(x, z);

  // Agora courtyard & porticoes
  if (cl.x >= -30 && cl.x <= 72 && cl.z >= -80 && cl.z <= 26) {
    h = Math.max(h, AGORA_BASE_Y + 0.22);
  }
  // Bouleuterion interior
  if (cl.x >= -14 && cl.x <= 14 && cl.z >= 27 && cl.z <= 48) {
    h = Math.max(h, BOULEUTERION_BASE_Y + 0.21);
  }
  // South Agora precinct
  if (cl.x >= 16 && cl.x <= 38 && cl.z >= 39 && cl.z <= 89) {
    h = Math.max(h, 4.9 + 0.22);
  }
  // Western Harbour stone quay deck
  if (x >= -77.6 && x <= -64.0 && z >= 76.2 && z <= 143.8) {
    h = Math.max(h, 1.35);
  }
  // Eastern Harbour stone quay deck
  if (x >= 378.0 && x <= 391.6 && z >= -2.8 && z <= 52.8) {
    h = Math.max(h, 1.35);
  }
  // House of the Mosaics terrace
  if (x >= 195 && x <= 220 && z >= 504 && z <= 536) {
    h = Math.max(h, MOSAICS_BASE_Y + 0.20);
  }

  return h;
}

export function sampleTerrainNormal(x: number, z: number): THREE.Vector3 {
  const eps = 1.0;
  const hL = sampleTerrainHeight(x - eps, z);
  const hR = sampleTerrainHeight(x + eps, z);
  const hD = sampleTerrainHeight(x, z - eps);
  const hU = sampleTerrainHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

export function isAboveSeaLevel(x: number, z: number, margin = 0.35): boolean {
  return sampleTerrainHeight(x, z) >= SEA_LEVEL_Y + margin;
}

export function inferDistrictAt(x: number, z: number): string {
  const cl = worldToCivicLocal(x, z);
  if (z < -120) return 'Mainland Approach';
  if (cl.x >= -32 && cl.x <= 82 && cl.z >= -105 && cl.z <= 52) return 'Civic Centre';
  if (cl.x >= 10 && cl.x <= 44 && cl.z > 36 && cl.z <= 96) return 'Civic Centre';
  if (Math.hypot(x - 201, z - 150) < 52) return 'Theatre Slope';
  if (Math.hypot(x - 148, z - 284) < 85) return 'Acropolis';
  if (x < -10 && z >= 40 && z <= 610) return 'Western Harbour';
  if (x > 265 && z >= -40 && z <= 220) return 'Eastern Harbour';
  if (z > 470) return 'Southern Quarter';
  if (x > 220 && z > 190) return 'Eastern Terraces';
  return 'Iasos Peninsula';
}

function colorForElevation(y: number, x: number, z: number, target: THREE.Color) {
  if (y < -1.5) {
    target.setRGB(0.11, 0.25, 0.29);
  } else if (y < 0.25) {
    target.setRGB(0.56, 0.52, 0.41);
  } else if (y < 2.6) {
    target.setRGB(0.68, 0.61, 0.47);
  } else if (y < 16) {
    const t = (y - 2.6) / 13.4;
    target.setRGB(0.58 - t * 0.05, 0.55 - t * 0.05, 0.39 - t * 0.02);
  } else if (y < 36) {
    const t = (y - 16) / 20;
    target.setRGB(0.52 + t * 0.06, 0.49 + t * 0.05, 0.37 + t * 0.06);
  } else if (y < 85) {
    target.setRGB(0.62, 0.58, 0.51);
  } else {
    target.setRGB(0.54, 0.53, 0.46);
  }

  const n = Math.sin(x * 0.09) * Math.cos(z * 0.11) * 0.022;
  target.r = Math.max(0, Math.min(1, target.r + n));
  target.g = Math.max(0, Math.min(1, target.g + n));
  target.b = Math.max(0, Math.min(1, target.b + n));
}

export function buildPeninsulaTerrainGeometry(
  segX = 320,
  segZ = 380
): THREE.BufferGeometry {
  const width = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const depth = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const centerX = (TERRAIN_MIN_X + TERRAIN_MAX_X) / 2;
  const centerZ = (TERRAIN_MIN_Z + TERRAIN_MAX_Z) / 2;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + centerX;
    const z = pos.getZ(i) + centerZ;
    const y = sampleTerrainHeight(x, z);
    pos.setXYZ(i, x, y, z);
    colorForElevation(y, x, z, c);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildDistantTerrainGeometry(): THREE.BufferGeometry {
  const width = DISTANT_GRID.maxX - DISTANT_GRID.minX;
  const depth = DISTANT_GRID.maxZ - DISTANT_GRID.minZ;
  const geo = new THREE.PlaneGeometry(width, depth, 80, 80);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const isInner = new Uint8Array(pos.count);
  const c = new THREE.Color();

  const sampleNearBorderClamped = (x: number, z: number) => {
    const cx = Math.max(NEAR_GRID.minX, Math.min(NEAR_GRID.maxX, x));
    const cz = Math.max(NEAR_GRID.minZ, Math.min(NEAR_GRID.maxZ, z));
    return sampleTerrainHeight(cx, cz);
  };

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = bilinearSample(DISTANT_GRID, x, z);

    const insideNearExtended =
      x >= NEAR_GRID.minX - 2 &&
      x <= NEAR_GRID.maxX + 2 &&
      z >= NEAR_GRID.minZ - 2 &&
      z <= NEAR_GRID.maxZ + 2;

    if (insideNearExtended) {
      isInner[i] = 1;
      // Drop far below both the near mesh & sea level so seam-bridging edges never poke through
      y = Math.min(sampleNearBorderClamped(x, z) - 20.0, -24.0);
    } else {
      const dxOut = Math.max(NEAR_GRID.minX - x, 0, x - NEAR_GRID.maxX);
      const dzOut = Math.max(NEAR_GRID.minZ - z, 0, z - NEAR_GRID.maxZ);
      const dOut = Math.hypot(dxOut, dzOut);
      if (dOut < 105) {
        const borderCap = sampleNearBorderClamped(x, z) - 1.2;
        const seamFade = smoothstep(0, 105, dOut);
        y = Math.min(y, borderCap) * (1 - seamFade) + (y - 1.2 * (1 - seamFade)) * seamFade;
      }
    }

    pos.setXYZ(i, x, y, z);
    colorForElevation(y, x, z, c);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  // Drop every triangle strictly inside the near-grid footprint so coarse background
  // polygons never cut through the 6 m OSM coastline or Western Harbour bay.
  const srcIdx = geo.index;
  if (srcIdx) {
    const filtered: number[] = [];
    for (let i = 0; i < srcIdx.count; i += 3) {
      const a = srcIdx.getX(i);
      const b = srcIdx.getX(i + 1);
      const d = srcIdx.getX(i + 2);
      if (isInner[a] && isInner[b] && isInner[d]) continue;
      filtered.push(a, b, d);
    }
    geo.setIndex(filtered);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface ElevationSample {
  distanceM: number;
  x: number;
  z: number;
  y: number;
}

export function sampleElevationProfile(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  samples = 64
): ElevationSample[] {
  const totalDist = Math.hypot(x2 - x1, z2 - z1);
  const out: ElevationSample[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    out.push({
      distanceM: t * totalDist,
      x,
      z,
      y: sampleTerrainHeight(x, z),
    });
  }
  return out;
}
