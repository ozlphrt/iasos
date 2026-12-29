import * as THREE from 'three';
import { THEATRE_ARCH_CONSTANTS as theatre } from './theatreArchitecture.ts';
import { BOULEUTERION_METRICS as hall } from './bouleuterionGeometry.ts';
import nearDemJson from '../../data/site/terrain-near.json';
import distantDemJson from '../../data/site/terrain-distant.json';
import { invRotatePointAround, VILLA_ROT_Y, worldToCivicLocal } from './civicTransform.ts';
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
  const yDist = bilinearSample(DISTANT_GRID, x, z);
  if (
    x >= NEAR_GRID.minX &&
    x <= NEAR_GRID.maxX &&
    z >= NEAR_GRID.minZ &&
    z <= NEAR_GRID.maxZ
  ) {
    const yNear = bilinearSample(NEAR_GRID, x, z);
    const dEdge = Math.min(
      x - NEAR_GRID.minX,
      NEAR_GRID.maxX - x,
      z - NEAR_GRID.minZ,
      NEAR_GRID.maxZ - z
    );
    if (dEdge >= 36) return yNear;
    const w = smoothstep(0, 36, dEdge);
    return yDist * (1 - w) + yNear * w;
  }
  return yDist;
}

/**
 * Authoritative height function shared by render mesh, collision engine,
 * waypoints, orthographic map, and elevation cross-sections.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  let h = sampleRawDemHeight(x, z);
  const cl = worldToCivicLocal(x, z);
  const dRim = Math.min(
    x - NEAR_GRID.minX,
    NEAR_GRID.maxX - x,
    z - NEAR_GRID.minZ,
    NEAR_GRID.maxZ - z
  );
  const rimFade = dRim <= 0 ? 0 : smoothstep(0, 24, dRim);

  // Non-periodic hash fBM cliff & rocky shoreline micro-relief ONLY outside architectural & quay pads
  const outsidePads =
    rimFade *
    smoothstep(56, 74, Math.hypot(cl.x - 18, cl.z + 18)) *
    smoothstep(24, 38, Math.hypot(cl.x - 27, cl.z - 64)) *
    smoothstep(18, 28, Math.hypot(x - 207, z - 520)) *
    smoothstep(12, 22, Math.hypot(x - 165, z - 576)) *
    smoothstep(32, 46, Math.hypot(x - 201, z - 150)) *
    smoothstep(14, 24, Math.hypot(x - 148, z - 284));
  const bakdakhinPadMask = smoothstep(14, 28, Math.hypot(x - 307.3, z + 825.1));
  const northZone =
    smoothstep(-780, -700, x) *
    (1 - smoothstep(700, 780, x)) *
    smoothstep(-1180, -1080, z) *
    (1 - smoothstep(-355, -310, z)) *
    bakdakhinPadMask;
  const coastReliefMask = Math.max(outsidePads, northZone);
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
  if (h > -2.0 && h < 5.2 && coastReliefMask > 0.01) {
    const inWestQuay = x >= -92 && x <= -32 && z >= 62 && z <= 160;
    const inEastQuay = x >= 340 && x <= 410 && z >= -15 && z <= 70;
    const inHarbourMoles = z > 580 && x > -165 && x < 105;
    if (!inWestQuay && !inEastQuay && !inHarbourMoles) {
      const coastBand = smoothstep(-2.0, -0.3, h) * (1 - smoothstep(2.2, 5.2, h));
      const coastNoise =
        noise2Terrain(x * 0.075, z * 0.075) * 0.6 +
        noise2Terrain(x * 0.18 + 11.7, z * 0.18 - 6.3) * 0.4;
      h += coastNoise * 0.72 * coastBand * coastReliefMask;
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

  // 8. House of the Mosaics / Villa I tight rotated (-20°) pad around (207, 517)
  const vl = invRotatePointAround(x, z, 207, 517, VILLA_ROT_Y);
  const vDx = Math.max(-10.5 - (vl.x - 207), 0, vl.x - 207 - 9.0);
  const vDz = Math.max(-11.8 - (vl.z - 517), 0, vl.z - 517 - 15.8);
  const mosaicsFlat = 1 - smoothstep(0, 9.5, Math.hypot(vDx, vDz));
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
export function sampleSeatingHeight(x: number, z: number): number | undefined {
  if (Math.abs(x-201) < 40 && Math.abs(z-150) < 40) {
    const dx = x-201, dz = z-150;
    const u = (dx+dz)*Math.SQRT1_2;
    const v = (dz-dx)*Math.SQRT1_2/theatre.ellipseRatioZ;
    const r = Math.hypot(u,v), angle = Math.atan2(u,v);
    const t = theatre;
    const base = THEATRE_ORCHESTRA_Y;
    if (r < t.euriposOuterR) return base + 0.20;
    if (r > t.peribolosInnerR || angle < t.thetaStart || angle > t.thetaStart+t.thetaLength) return;
    if (r < t.proedriaOuterR) return base + t.proedriaH;
    const wedge = t.thetaLength/t.wedgeCount;
    const axis = t.thetaStart + Math.round((angle-t.thetaStart)/wedge)*wedge;
    const aisle = Math.abs(angle-axis)*r*Math.hypot(Math.cos(axis), t.ellipseRatioZ*Math.sin(axis)) < t.stairWidth/2;
    const middle = t.proedriaOuterR + t.imaRows*t.imaRowRun;
    const upper = middle + t.diazomaWidth + t.diazomaPodiumThick;
    const landing = base + t.proedriaH + t.imaRows*t.rowRise;
    if (r >= middle && r < upper) {
      const start = middle + t.diazomaWidth - 0.56;
      const step = Math.max(0, Math.floor((r-start)*5/(upper-start))+1);
      return landing + step*t.diazomaPodiumH/5;
    }
    const high = r >= upper;
    const run = high ? t.summaRowRun : t.imaRowRun;
    const steps = aisle ? 2 : 1;
    const n = Math.floor((r-(high ? upper : t.proedriaOuterR))*steps/run)+1;
    return (high ? landing+t.diazomaPodiumH : base+t.proedriaH)
      + Math.min(n/steps, high ? t.summaRows : t.imaRows)*t.rowRise;
  }
  if (Math.abs(x) > 18 || z < 26 || z > 52) return;
  const p = worldToCivicLocal(x,z);
  const zLocal = p.z - hall.caveaCenterZ;
  const r = Math.hypot(p.x,zLocal), angle = Math.abs(Math.atan2(p.x,zLocal));
  if (r < hall.caveaRadiusInner || r > hall.caveaRadiusOuter + 0.09 || angle > hall.halfSpan) return;
  const base = hall.baseY + 0.20;
  const walkway = hall.caveaRadiusInner + hall.walkwayAfter * hall.rowRun;
  if (r >= walkway && r < walkway + hall.walkwayWidth) return base + hall.walkwayAfter * hall.rowRise;
  const start = hall.caveaRadiusInner + (r >= walkway ? hall.walkwayWidth : 0);
  const row = Math.min(hall.caveaTiers - 1, Math.floor((r-start)/hall.rowRun));
  const mid = start + (row+0.5)*hall.rowRun;
  const aisle = Math.abs(angle - hall.aisleAngle)*mid < hall.aisleHalfWidth;
  return base + (row + (aisle && r < mid ? 0.5 : 1))*hall.rowRise;
}

export function sampleWalkFloorHeight(x: number, z: number): number {
  const seating = sampleSeatingHeight(x,z);
  if (seating !== undefined) return seating;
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

  const n = terrainFbm(x, z) * 0.04;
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
  // Stitch border vertex normals directly to analytical terrain normals to match distantTerrainGeo
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    if (
      x <= TERRAIN_MIN_X + 1e-3 ||
      x >= TERRAIN_MAX_X - 1e-3 ||
      z <= TERRAIN_MIN_Z + 1e-3 ||
      z >= TERRAIN_MAX_Z - 1e-3
    ) {
      const n = sampleTerrainNormal(x, z);
      norm.setXYZ(i, n.x, n.y, n.z);
    }
  }
  norm.needsUpdate = true;
  return geo;
}

function buildGradedAxis(
  outerMin: number,
  innerMin: number,
  innerMax: number,
  outerMax: number,
  innerSteps: number,
  outerSteps: number
): { coords: number[]; minIdx: number; maxIdx: number } {
  const coords: number[] = [];
  for (let i = outerSteps; i >= 1; i--) {
    const t = i / outerSteps;
    coords.push(innerMin - (innerMin - outerMin) * (t * t));
  }
  const minIdx = coords.length;
  coords.push(innerMin);
  for (let i = 1; i < innerSteps; i++) {
    coords.push(innerMin + ((innerMax - innerMin) * i) / innerSteps);
  }
  const maxIdx = coords.length;
  coords.push(innerMax);
  for (let i = 1; i <= outerSteps; i++) {
    const t = i / outerSteps;
    coords.push(innerMax + (outerMax - innerMax) * (t * t));
  }
  return { coords, minIdx, maxIdx };
}

export function buildDistantTerrainGeometry(): THREE.BufferGeometry {
  const xAxis = buildGradedAxis(DISTANT_GRID.minX, NEAR_GRID.minX, NEAR_GRID.maxX, DISTANT_GRID.maxX, 160, 48);
  const zAxis = buildGradedAxis(DISTANT_GRID.minZ, NEAR_GRID.minZ, NEAR_GRID.maxZ, DISTANT_GRID.maxZ, 190, 48);
  const nx = xAxis.coords.length;
  const nz = zAxis.coords.length;

  // Compact vertex table omitting dead interior vertices strictly inside NEAR_GRID
  // so total vertex count (~43.7k) stays strictly 16-bit Uint16Array with zero wraparound spikes!
  const vertIndex = new Int32Array(nx * nz).fill(-1);
  const posList: number[] = [];
  const colList: number[] = [];
  const borderVerts: number[] = [];
  const c = new THREE.Color();

  for (let iz = 0; iz < nz; iz++) {
    const z = zAxis.coords[iz];
    for (let ix = 0; ix < nx; ix++) {
      const strictlyInside =
        ix > xAxis.minIdx && ix < xAxis.maxIdx && iz > zAxis.minIdx && iz < zAxis.maxIdx;
      if (strictlyInside) continue;

      const x = xAxis.coords[ix];
      const vId = posList.length / 3;
      vertIndex[iz * nx + ix] = vId;

      const cx = Math.max(NEAR_GRID.minX, Math.min(NEAR_GRID.maxX, x));
      const cz = Math.max(NEAR_GRID.minZ, Math.min(NEAR_GRID.maxZ, z));
      if (Math.hypot(x - cx, z - cz) < 1e-4) borderVerts.push(vId);

      // Exact match to sampleTerrainHeight (including northern shore micro-relief) with zero seam at z = -360
      const y = sampleTerrainHeight(x, z);
      posList.push(x, y, z);
      colorForElevation(y, x, z, c);
      colList.push(c.r, c.g, c.b);
    }
  }

  // Emit triangles ONLY outside the NEAR_GRID footprint (zero holes, zero inner poke-through!)
  const indices: number[] = [];
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      if (ix >= xAxis.minIdx && ix < xAxis.maxIdx && iz >= zAxis.minIdx && iz < zAxis.maxIdx) {
        continue;
      }
      const i00 = vertIndex[iz * nx + ix];
      const i10 = vertIndex[iz * nx + ix + 1];
      const i01 = vertIndex[(iz + 1) * nx + ix];
      const i11 = vertIndex[(iz + 1) * nx + ix + 1];
      indices.push(i00, i01, i10, i10, i01, i11);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posList), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colList), 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Stitch border vertex normals directly to near-terrain normals so zero seam crease appears
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < borderVerts.length; i++) {
    const vId = borderVerts[i];
    const n = sampleTerrainNormal(posList[vId * 3], posList[vId * 3 + 2]);
    norm.setXYZ(vId, n.x, n.y, n.z);
  }
  norm.needsUpdate = true;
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
