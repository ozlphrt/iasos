import * as THREE from 'three';
import nearDemJson from '../../data/site/terrain-near.json';
import distantDemJson from '../../data/site/terrain-distant.json';

/**
 * Fallback 30 m DEM terrain pipeline for Iasos (~150 CE), powered by official
 * Copernicus DEM GLO-30 (tile N37_00_E027_00, E16) projected to EPSG:32635 (UTM 35N).
 *
 * Per docs/IASOS_TERRAIN_GIS.md §5:
 *   - Raw 30 m DSM captures broad peninsula silhouette, Acropolis ridge, and Güllük Gulf horizon.
 *   - Archaeological civic platforms (Agora, Bouleuterion, South Agora, Mausoleum) are flattened
 *     analytically over noisy DSM pixels until the 2021 photogrammetric survey (E09) is obtained.
 *   - Ocean seabed depths are visual-only shoreline falloff, NOT hydrographic bathymetry.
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
export const MOSAICS_BASE_Y = 21.2;
export const THEATRE_ORCHESTRA_Y = 23.0;
export const TERRAIN_MIN_X = NEAR_GRID.minX;
export const TERRAIN_MAX_X = NEAR_GRID.maxX;
export const TERRAIN_MIN_Z = NEAR_GRID.minZ;
export const TERRAIN_MAX_Z = NEAR_GRID.maxZ;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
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

/** Raw unflattened Copernicus GLO-30 height (EGM2008 metres; visual seabed < 0). */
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

  // Subtle rock micro-detail ONLY outside architectural pads so 30 m upsampling looks natural
  const flatGuard =
    (1 - smoothstep(26, 44, Math.hypot(x, z - 12))) *
    (1 - smoothstep(24, 38, Math.hypot(x + 6, z - 66)));
  if (h > 0.6) {
    h += Math.sin(x * 0.08) * Math.cos(z * 0.09) * 0.25 * flatGuard;
  }

  // 1. Agora civic plaza pad (y = 4.5 m)
  const agoraFlat =
    (1 - smoothstep(25, 39, Math.abs(x))) *
    (1 - smoothstep(25, 39, Math.abs(z)));
  h = h * (1 - agoraFlat) + AGORA_BASE_Y * agoraFlat;

  // 2. North arrival causeway pad (x in [-12,12], z in [-58,-24])
  const northFlat =
    (1 - smoothstep(10, 22, Math.abs(x))) *
    smoothstep(-66, -48, z) *
    (1 - smoothstep(-26, -16, z));
  h = h * (1 - northFlat) + AGORA_BASE_Y * northFlat;

  // 3. Bouleuterion terrace pad immediately behind south stoa (y = 4.65 m)
  const boulFlat =
    (1 - smoothstep(15, 25, Math.abs(x))) *
    (1 - smoothstep(12, 22, Math.abs(z - 37.5)));
  h = h * (1 - boulFlat) + BOULEUTERION_BASE_Y * boulFlat;

  // 4. South Agora precinct pad (y = 4.9 m)
  const southAgoraFlat =
    (1 - smoothstep(16, 26, Math.abs(x + 6))) *
    (1 - smoothstep(14, 24, Math.abs(z - 66)));
  h = h * (1 - southAgoraFlat) + 4.9 * southAgoraFlat;

  // 5. Mainland Mausoleum pad (-60, -180, y = 2.4 m)
  const mausFlat =
    (1 - smoothstep(22, 34, Math.abs(x + 60))) *
    (1 - smoothstep(26, 38, Math.abs(z + 180)));
  h = h * (1 - mausFlat) + 2.4 * mausFlat;

  // 6. Western Harbour quay apron level (-122, 140)
  const wQuayFlat =
    (1 - smoothstep(8, 18, Math.abs(x + 122))) *
    (1 - smoothstep(26, 38, Math.abs(z - 140)));
  h = h * (1 - wQuayFlat) + 2.6 * wQuayFlat;

  // 7. Eastern Harbour shore apron level (245, 60)
  const eQuayFlat =
    (1 - smoothstep(8, 18, Math.abs(x - 245))) *
    (1 - smoothstep(20, 32, Math.abs(z - 60)));
  h = h * (1 - eQuayFlat) + 2.4 * eQuayFlat;

  // 8. House of the Mosaics level terrace pad (34, 160, y = 21.2 m)
  const mosaicsFlat =
    (1 - smoothstep(13, 22, Math.abs(x - 34))) *
    (1 - smoothstep(13, 22, Math.abs(z - 160)));
  h = h * (1 - mosaicsFlat) + MOSAICS_BASE_Y * mosaicsFlat;

  // 9. Theatre orchestra level terrace pad (192, 280, y = 23.0 m) while cavea rises westward
  const theatreDist = Math.hypot(x - 192, z - 280);
  const theatreFlat = 1 - smoothstep(10, 18, theatreDist);
  h = h * (1 - theatreFlat) + THEATRE_ORCHESTRA_Y * theatreFlat;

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
  if (z < -105) return 'Mainland Approach';
  if (Math.abs(x) <= 34 && z >= -42 && z <= 49) return 'Civic Centre';
  if (Math.abs(x + 6) <= 24 && z > 49 && z <= 84) return 'Civic Centre';
  if (x > 95 && z >= 200 && z <= 350) return 'Theatre Slope';
  if (x < -80 && z >= 40 && z <= 420) return 'Western Harbour';
  if (x > 165 && z >= -20 && z <= 220) return 'Eastern Harbour';
  if (z >= 250 && Math.hypot(x - 48, z - 342) < 90) return 'Acropolis';
  if (z > 390) return 'Southern Quarter';
  if (x > 90 && z > 300) return 'Eastern Terraces';
  return 'Iasos Peninsula';
}

function colorForElevation(y: number, x: number, z: number, target: THREE.Color) {
  if (y < -1.5) {
    target.setRGB(0.11, 0.25, 0.29); // deep Aegean seabed tint
  } else if (y < 0.25) {
    target.setRGB(0.56, 0.52, 0.41); // submerged coastal sand
  } else if (y < 2.6) {
    target.setRGB(0.68, 0.61, 0.47); // pale warm shingle / shore
  } else if (y < 16) {
    const t = (y - 2.6) / 13.4;
    target.setRGB(0.58 - t * 0.05, 0.55 - t * 0.05, 0.39 - t * 0.02); // Mediterranean earth & scrub
  } else if (y < 36) {
    const t = (y - 16) / 20;
    target.setRGB(0.52 + t * 0.06, 0.49 + t * 0.05, 0.37 + t * 0.06); // olive-grey hillside
  } else if (y < 85) {
    target.setRGB(0.62, 0.58, 0.51); // sun-bleached limestone acropolis ridge
  } else {
    target.setRGB(0.54, 0.53, 0.46); // distant Grion / Paşalı Dağı hills
  }

  const n = Math.sin(x * 0.09) * Math.cos(z * 0.11) * 0.022;
  target.r = Math.max(0, Math.min(1, target.r + n));
  target.g = Math.max(0, Math.min(1, target.g + n));
  target.b = Math.max(0, Math.min(1, target.b + n));
}

/** High-detail near peninsula mesh from GLO-30 + analytic civic pads. */
export function buildPeninsulaTerrainGeometry(
  segX = 140,
  segZ = 170
): THREE.BufferGeometry {
  const width = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const depth = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const centerZ = (TERRAIN_MIN_Z + TERRAIN_MAX_Z) / 2;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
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

/** Distant Güllük Gulf & Grion / Paşalı Dağı horizon ring (depressed inside near box to prevent z-fighting). */
export function buildDistantTerrainGeometry(): THREE.BufferGeometry {
  const width = DISTANT_GRID.maxX - DISTANT_GRID.minX;
  const depth = DISTANT_GRID.maxZ - DISTANT_GRID.minZ;
  const geo = new THREE.PlaneGeometry(width, depth, 80, 80);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = bilinearSample(DISTANT_GRID, x, z);

    const insideNear =
      x > NEAR_GRID.minX + 18 &&
      x < NEAR_GRID.maxX - 18 &&
      z > NEAR_GRID.minZ + 18 &&
      z < NEAR_GRID.maxZ - 18;
    if (insideNear) {
      y -= 14;
    } else if (
      x > NEAR_GRID.minX - 60 &&
      x < NEAR_GRID.maxX + 60 &&
      z > NEAR_GRID.minZ - 60 &&
      z < NEAR_GRID.maxZ + 60
    ) {
      y -= 1.2;
    }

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

export interface ElevationSample {
  distanceM: number;
  x: number;
  z: number;
  y: number;
}

/** Samples a terrain elevation cross-section between two local metric points. */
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
