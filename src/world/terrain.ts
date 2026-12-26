import * as THREE from 'three';

/**
 * PROVISIONAL peninsula terrain heightfield for Iasos (~150 CE).
 * Shape qualitatively follows E03 Fig. 1 (Masturzo 2013):
 *   - Mainland north of z ~ -118 (hosting mausoleum & aqueduct fragment)
 *   - Narrow isthmus neck around z in [-118, -58]
 *   - Low flat civic saddle for Agora (0, 0, y=3.0) & Bouleuterion (0, 36, y=3.15)
 *   - Central-southern rocky Acropolis ridge peaking ~48 m near (16, 110)
 *   - Eastern hillside slope hosting Theatre (~48, 68) and SE terraces
 *   - Western sheltered bay (harbour-west) and mainland western promontory
 *   - Open eastern bay (harbour-east)
 *
 * NOT survey-grade DTM/DEM. Replace directly when E09 / E16 geospatial rasters are acquired.
 */

export const SEA_LEVEL_Y = 0.0;
export const TERRAIN_MIN_X = -260;
export const TERRAIN_MAX_X = 260;
export const TERRAIN_MIN_Z = -260;
export const TERRAIN_MAX_Z = 280;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function gaussian2D(
  x: number,
  z: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number
): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

/** Deterministic cheap smooth noise for natural coastal rock micro-relief (fixed seed). */
function microNoise(x: number, z: number): number {
  return (
    Math.sin(x * 0.043 + 0.7) * Math.cos(z * 0.039 - 0.4) * 0.9 +
    Math.sin(x * 0.097 - z * 0.083) * 0.4
  );
}

export function sampleTerrainHeight(x: number, z: number): number {
  // Base seabed depth
  let h = -7.5;

  // 1. Main Iasos peninsula oval (roughly centered around x=10, z=88, extending N to z~-58, S to z~210)
  const penDx = (x - 10) / 86;
  const penDz = (z - 86) / 128;
  const penDist = Math.hypot(penDx, penDz);
  const penMask = 1 - smoothstep(0.76, 1.06, penDist);
  h = Math.max(h, -7.5 + penMask * 11.2);

  // 2. Low civic Agora lobe extending NNW from peninsula neck (centered around x=0, z=10)
  const agoraDx = (x - 4) / 72;
  const agoraDz = (z - 8) / 68;
  const agoraDist = Math.hypot(agoraDx, agoraDz);
  const agoraMask = 1 - smoothstep(0.72, 1.05, agoraDist);
  h = Math.max(h, -7.5 + agoraMask * 10.6);

  // 3. Narrow land isthmus connecting Agora lobe to mainland (z in -130..-50, curving slightly NW)
  const istCenterX = -10 - Math.max(0, (-55 - z) * 0.12);
  const istHalfW = 24;
  const istDistX = Math.abs(x - istCenterX) / istHalfW;
  const istMaskZ = smoothstep(-142, -110, z) * (1 - smoothstep(-58, -32, z));
  const istMask = (1 - smoothstep(0.65, 1.15, istDistX)) * istMaskZ;
  h = Math.max(h, -7.5 + istMask * 10.6);

  // 4. Mainland north of z ~ -118 (broad sloping coastal plain rising northward)
  const mainEdgeZ = -118 - Math.sin(x * 0.015) * 16 + (x > 35 ? (x - 35) * 0.28 : 0);
  const mainMask = 1 - smoothstep(mainEdgeZ - 18, mainEdgeZ + 22, z);
  const mainSlope = Math.max(0, (mainEdgeZ - z) * 0.11);
  h = Math.max(h, -7.5 + mainMask * (11.5 + Math.min(28, mainSlope)));

  // 5. Western mainland promontory enclosing the Western Harbour (west of x ~ -128)
  const westDx = (x + 178) / 54;
  const westDz = (z - 55) / 145;
  const westDist = Math.hypot(westDx, westDz);
  const westPromMask = 1 - smoothstep(0.72, 1.06, westDist);
  const westRidge = gaussian2D(x, z, -182, 48, 36, 95) * 24;
  h = Math.max(h, -7.5 + westPromMask * 10.5 + westRidge);

  // 6. Connect western promontory smoothly to northern mainland
  const nwBridgeMask =
    smoothstep(-235, -180, x) *
    (1 - smoothstep(-95, -55, x)) *
    smoothstep(-165, -135, z) *
    (1 - smoothstep(-55, -20, z));
  h = Math.max(h, -7.5 + nwBridgeMask * 13.0);

  // 7. Central-southern Acropolis rocky hill rising to ~48 m provisional height
  const acroMain = gaussian2D(x, z, 16, 110, 42, 48) * 44.5;
  const acroSouth = gaussian2D(x, z, 10, 148, 34, 34) * 18.0;
  h += (acroMain + acroSouth) * clamp01(penMask);

  // 8. Carve Western Harbour basin cleanly so peninsula silhouette is unmistakable
  const westBayDx = (x + 92) / 39;
  const westBayDz = (z - 84) / 76;
  const westBayDist = Math.hypot(westBayDx, westBayDz);
  const westBayCut = 1 - smoothstep(0.55, 1.0, westBayDist);
  h = h * (1 - westBayCut) + -4.8 * westBayCut;

  // 9. Keep Eastern Harbour wide open sea beyond east shore
  const eastBayDx = (x - 152) / 74;
  const eastBayDz = (z - 22) / 108;
  const eastBayDist = Math.hypot(eastBayDx, eastBayDz);
  const eastBayCut = 1 - smoothstep(0.52, 0.96, eastBayDist);
  h = h * (1 - eastBayCut) + -5.6 * eastBayCut;

  // 10. Subtle natural rock noise away from flattened architectural platforms
  const platNoiseDamp =
    (1 - gaussian2D(x, z, 0, 18, 42, 42)) *
    (1 - gaussian2D(x, z, 64, 66, 20, 20));
  h += microNoise(x, z) * platNoiseDamp;

  // 11. Flatten Agora civic square (y = 3.0 m) with soft transition apron
  const agoraFlat =
    (1 - smoothstep(24, 36, Math.abs(x))) *
    (1 - smoothstep(24, 36, Math.abs(z)));
  h = h * (1 - agoraFlat) + 3.0 * agoraFlat;

  // 12. Flatten North approach ramp & arrival area (x in [-12,12], z in [-52,-24])
  const northApproach =
    (1 - smoothstep(10, 20, Math.abs(x))) *
    smoothstep(-58, -42, z) *
    (1 - smoothstep(-26, -18, z));
  h = h * (1 - northApproach) + 3.0 * northApproach;

  // 13. Flatten Bouleuterion terrace pad (y = 3.15 m) immediately behind south stoa
  const boulFlat =
    (1 - smoothstep(14, 22, Math.abs(x))) *
    (1 - smoothstep(11, 18, Math.abs(z - 37)));
  h = h * (1 - boulFlat) + 3.15 * boulFlat;

  // 14. Smooth gentle saddle for South Agora precinct (y = 3.4 m)
  const southAgoraFlat =
    (1 - smoothstep(16, 24, Math.abs(x + 6))) *
    (1 - smoothstep(14, 22, Math.abs(z - 66)));
  h = h * (1 - southAgoraFlat) + 3.4 * southAgoraFlat;

  // 15. Smooth eastern theatre overlook terrace (x~64, z~66, y~13.8 m)
  const theatreOverlook = gaussian2D(x, z, 64, 66, 12, 12);
  const smoothTheatre = clamp01(theatreOverlook * 1.1);
  h = h * (1 - smoothTheatre) + 13.8 * smoothTheatre;

  // 16. Flatten mainland Roman Mausoleum pad (-38, -162, y=4.0 m)
  const mausFlat =
    (1 - smoothstep(20, 30, Math.abs(x + 38))) *
    (1 - smoothstep(24, 34, Math.abs(z + 162)));
  h = h * (1 - mausFlat) + 4.0 * mausFlat;

  return h;
}

export function sampleTerrainNormal(x: number, z: number): THREE.Vector3 {
  const eps = 0.5;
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
  if (z < -85) return 'Mainland Approach';
  if (Math.abs(x) <= 32 && z >= -36 && z <= 48) return 'Civic Centre';
  if (Math.abs(x + 6) <= 22 && z > 48 && z <= 84) return 'Civic Centre';
  if (x > 28 && z >= 42 && z <= 90) return 'Theatre Slope';
  if (x < -40 && z >= -20 && z <= 130) return 'Western Harbour';
  if (x > 52 && z < 42) return 'Eastern Harbour';
  if (x > 30 && z > 90) return 'Eastern Terraces';
  if (z > 90 && Math.hypot(x - 16, z - 110) < 34) return 'Acropolis';
  if (z > 118) return 'Southern Quarter';
  return 'Iasos Peninsula';
}

/**
 * Generates vertex-colored terrain BufferGeometry using the EXACT same height function
 * used by collision, waypoints, and the orthographic debug map.
 */
export function buildPeninsulaTerrainGeometry(
  segX = 160,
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

    // Coastal shallow sand -> dry coastal earth -> Mediterranean limestone/scrub -> rocky ridge
    if (y < -1.5) {
      c.setRGB(0.14, 0.30, 0.33); // deep seabed tint
    } else if (y < 0.25) {
      c.setRGB(0.56, 0.54, 0.44); // submerged sand / wet shore
    } else if (y < 2.2) {
      c.setRGB(0.68, 0.61, 0.48); // pale coastal shingle
    } else if (y < 14) {
      const t = (y - 2.2) / 11.8;
      c.setRGB(0.60 - t * 0.06, 0.56 - t * 0.06, 0.41 - t * 0.03); // warm Carian earth & dry maquis
    } else if (y < 30) {
      const t = (y - 14) / 16;
      c.setRGB(0.54 + t * 0.06, 0.50 + t * 0.04, 0.40 + t * 0.05); // olive-grey hillside
    } else {
      c.setRGB(0.64, 0.60, 0.54); // sun-bleached limestone acropolis ridge
    }

    // Subtle deterministic tone break-up
    const n = (Math.sin(x * 0.14) * Math.cos(z * 0.16)) * 0.025;
    colors[i * 3] = Math.max(0, Math.min(1, c.r + n));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, c.g + n));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, c.b + n));
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}
