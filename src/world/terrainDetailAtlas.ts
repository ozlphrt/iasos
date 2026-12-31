import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';

/**
 * Single-init seamless toroidal PBR atlas encoding natural Aegean Carian limestone scree:
 *   - Natural gritty calcareous earth bed (NO uniform cracked-mud Voronoi honeycomb!)
 *   - ~96 bold, varied, organically clustered angular cleaved limestone rocks per 5.6 m tile:
 *       ~14 large embedded limestone rocks/slabs (30–65 cm, majorR 16–30 px)
 *       ~34 medium angular stones (14–30 cm, majorR 8–16 px)
 *       ~48 small broken chips (6–14 cm, majorR 4–8 px) clustered near larger rocks
 *   - Strong baked 3D shade relief: off-center ridge/crown, tilted split facets, internal fracture
 *     lines, crown-vs-flank albedo contrast, and deep grounded contact AO (0.26–0.42 skirt) so
 *     rocks retain convincing 3D presence even inside full cast shadow.
 *
 * Physical tile span = 5.6 m × 5.6 m at 512×512 (1.09 cm/texel).
 * Outputs two RGBA8 mipmapped textures:
 *   - albedoAO      (SRGB):   RGB = pale silver-grey & warm weathered Carian limestone, A = crevice AO
 *   - normalRough   (Linear): RG = tangent-space normal, B = matte roughness (0.84–0.96), A = height
 */

export interface TerrainScreeAtlas {
  albedoAO: THREE.DataTexture;
  normalRough: THREE.DataTexture;
  tileSizeMeters: number;
  dispose: () => void;
}

const ATLAS_SIZE = 512;
const TILE_METERS = 9.2;

function tileHash(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = tileHash(ix, iy, period, seed);
  const b = tileHash(ix + 1, iy, period, seed);
  const c = tileHash(ix, iy + 1, period, seed);
  const d = tileHash(ix + 1, iy + 1, period, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function wrapDelta(a: number, b: number, n: number): number {
  let d = a - b;
  if (d > n * 0.5) d -= n;
  else if (d < -n * 0.5) d += n;
  return d;
}

interface PlacedRock {
  cx: number;
  cy: number;
  r: number;
  tier: 'large' | 'medium' | 'small';
}

function stampRock(
  cx: number,
  cy: number,
  majorR: number,
  aspect: number,
  tier: 'large' | 'medium' | 'small',
  seed: number,
  rockIdx: number,
  rng: () => number,
  height: Float32Array,
  ao: Float32Array,
  rough: Float32Array,
  colR: Float32Array,
  colG: Float32Array,
  colB: Float32Array
) {
  const N = ATLAS_SIZE;
  const minorR = majorR / aspect;
  const boundR = majorR * 1.12;
  const rot = rng() * Math.PI * 2;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const nSides = tier === 'large' ? 6 + Math.floor(rng() * 2) : 5 + Math.floor(rng() * 3);
  const planes: Array<{ nx: number; ny: number; d: number }> = [];
  for (let s = 0; s < nSides; s++) {
    const a = (s / nSides) * Math.PI * 2 + (rng() - 0.5) * 0.56;
    planes.push({
      nx: Math.cos(a),
      ny: Math.sin(a),
      d: 0.72 + rng() * 0.34,
    });
  }

  // Off-center ridge/crown + tilted planar cleavage facet + subtle internal fracture line
  const ridgeOffX = (rng() - 0.5) * 0.44;
  const ridgeOffY = (rng() - 0.5) * 0.44;
  const ridgeAng = rng() * Math.PI;
  const ridgeNx = Math.cos(ridgeAng);
  const ridgeNy = Math.sin(ridgeAng);
  const tiltX = (rng() - 0.5) * 0.42;
  const tiltY = (rng() - 0.5) * 0.42;
  const crackOff = (rng() - 0.5) * 0.36;
  const hasCrack = tier !== 'small' && rng() < 0.72;

  const peakBase = tier === 'large' ? 0.62 : tier === 'medium' ? 0.46 : 0.30;
  const peakH = peakBase + rng() * 0.22;

  // Weathered silver-grey & warm cream Carian limestone matching ledgeRock & Rock051
  const warmShift = (rng() - 0.45) * 0.08;
  const valShift = 0.88 + rng() * 0.20;
  const crownSR = clamp01(0.84 * valShift + warmShift * 0.5);
  const crownSG = clamp01(0.82 * valShift + warmShift * 0.2);
  const crownSB = clamp01(0.76 * valShift - warmShift * 0.4);
  const stoneRough = 0.835 + rng() * 0.055; // predominantly matte crowns (0.835–0.89)
  const speckleSeed = seed + rockIdx * 53;

  const rPx = Math.ceil(boundR * 1.24);
  for (let dy = -rPx; dy <= rPx; dy++) {
    const py = ((Math.round(cy) + dy) % N + N) % N;
    for (let dx = -rPx; dx <= rPx; dx++) {
      const px = ((Math.round(cx) + dx) % N + N) % N;
      const lx = (dx * cosR + dy * sinR) / majorR;
      const ly = (-dx * sinR + dy * cosR) / minorR;

      let maxProj = -9;
      for (let s = 0; s < nSides; s++) {
        const pl = planes[s];
        const p = (lx * pl.nx + ly * pl.ny) / pl.d;
        if (p > maxProj) maxProj = p;
      }
      if (maxProj > 1.24) continue;

      const idx = py * N + px;
      if (maxProj <= 1.0) {
        // Steep cleaved flanks -> crisp 3D facet shoulder -> tilted split top + off-center ridge
        const flankT = clamp01((1.0 - maxProj) / (tier === 'large' ? 0.28 : 0.24));
        const bevel = flankT * flankT * (3 - 2 * flankT);
        const ridgeDist = Math.abs((lx - ridgeOffX) * ridgeNx + (ly - ridgeOffY) * ridgeNy);
        const ridgeProfile = clamp01(1.0 - ridgeDist * 0.72) * 0.14;
        const facetTilt = (lx * tiltX + ly * tiltY) * 0.26;
        const crackDist = Math.abs((lx - ridgeOffX) * -ridgeNy + (ly - ridgeOffY) * ridgeNx - crackOff);
        const crackGroove = hasCrack ? (1.0 - clamp01(crackDist / 0.055)) * 0.14 * bevel : 0;

        const sp = tileValueNoise(px / N, py / N, 64, speckleSeed) - 0.5;
        const microChip = (tileValueNoise(px / N, py / N, 192, speckleSeed + 19) - 0.5) * 0.065;
        const hVal = 0.24 + bevel * (peakH + ridgeProfile + facetTilt) - crackGroove + microChip;

        if (hVal > height[idx]) {
          height[idx] = Math.min(1, Math.max(0, hVal));
          // Strong 3D shade relief baked right into AO & crown-vs-flank albedo!
          const flankDark = 0.74 + 0.26 * bevel; // steeper cleaved flanks ~26% darker
          const crackDark = 1.0 - crackGroove * 2.4;
          const ridgeLight = 1.0 + ridgeProfile * 0.45;
          const aoVal = (0.38 + 0.62 * bevel) * (1.0 - crackGroove * 2.6);
          ao[idx] = clamp01(aoVal);
          rough[idx] = clamp01(stoneRough + (1 - bevel) * 0.08 + sp * 0.035);

          const mineral = 1 + sp * 0.16;
          const lichen = sp > 0.27 ? 0.038 : 0;
          const tone = flankDark * crackDark * ridgeLight * mineral;
          colR[idx] = clamp01(crownSR * tone + lichen * 0.55);
          colG[idx] = clamp01(crownSG * tone + lichen * 0.85);
          colB[idx] = clamp01(crownSB * tone - lichen * 0.35);
        }
      } else {
        // Deep grounded skirt contact AO (0.26–0.42 right at perimeter -> smooth falloff into earth)
        const skirtT = clamp01(1.0 - (maxProj - 1.0) / 0.24);
        const skirtAO = 1.0 - skirtT * skirtT * (tier === 'large' ? 0.70 : tier === 'medium' ? 0.58 : 0.44);
        if (skirtAO < ao[idx]) ao[idx] = Math.max(0.26, skirtAO);
        if (rough[idx] < 0.94) rough[idx] = 0.94;
      }
    }
  }
}

function generateAtlasData(seed: number): {
  albedoData: Uint8Array;
  nrData: Uint8Array;
} {
  const N = ATLAS_SIZE;
  const total = N * N;
  const height = new Float32Array(total);
  const ao = new Float32Array(total);
  const rough = new Float32Array(total);
  const colR = new Float32Array(total);
  const colG = new Float32Array(total);
  const colB = new Float32Array(total);

  // Layer 1: Natural gritty calcareous Mediterranean earth (NO uniform Voronoi honeycomb!)
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const idx = y * N + x;
      const nMacro = tileValueNoise(u, v, 16, seed + 101);
      const nMid = tileValueNoise(u + 0.23, v + 0.41, 48, seed + 211);
      const nFine = tileValueNoise(u + 0.61, v + 0.17, 128, seed + 307);
      const nGrit = tileValueNoise(u + 0.11, v + 0.79, 256, seed + 409);

      // Sparse 3–7 cm angular limestone flecks emerging organically from gritty soil
      const fleckRaw = nMid * 0.45 + nFine * 0.55;
      const fleck = fleckRaw > 0.69 ? clamp01((fleckRaw - 0.69) / 0.16) : 0;

      const soilH = (nMacro * 0.30 + nMid * 0.30 + nFine * 0.25 + nGrit * 0.15) * 0.20 + fleck * 0.12;
      height[idx] = soilH;
      ao[idx] = 0.76 + 0.22 * (nMid * 0.55 + nFine * 0.45) - (fleck > 0 ? 0.04 : 0);
      rough[idx] = clamp01(0.92 + (nFine - 0.5) * 0.06 - fleck * 0.04);

      // Warm dusty Carian calcareous soil (#7c7260 – #9c9280) speckled with pale limestone grit
      const tone = 0.84 + (nMacro * 0.45 + nMid * 0.35 + nGrit * 0.20 - 0.5) * 0.32;
      const earthR = 0.55 * tone;
      const earthG = 0.50 * tone;
      const earthB = 0.42 * tone;
      colR[idx] = clamp01(earthR + fleck * 0.24);
      colG[idx] = clamp01(earthG + fleck * 0.24);
      colB[idx] = clamp01(earthB + fleck * 0.22);
    }
  }

  // Layer 2: ~96 bold, varied, organically clustered angular cleaved limestone rocks per 5.6 m tile
  const rng = createSeededRandom((Math.imul(seed | 0, 2654435761) ^ 0x517cc1b7) >>> 0);
  const placed: PlacedRock[] = [];
  let rockIdx = 0;

  const tryPlace = (cx: number, cy: number, majorR: number, tier: 'large' | 'medium' | 'small'): boolean => {
    const aspect = tier === 'large' ? 1.20 + rng() * 1.00 : 1.15 + rng() * 1.25;
    const boundR = majorR * 1.12;
    const overlapFactor = tier === 'small' ? 0.72 : 0.82;
    for (let k = 0; k < placed.length; k++) {
      const p = placed[k];
      const dx = wrapDelta(cx, p.cx, N);
      const dy = wrapDelta(cy, p.cy, N);
      const minDist = (boundR + p.r) * overlapFactor;
      if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    placed.push({ cx: ((cx % N) + N) % N, cy: ((cy % N) + N) % N, r: boundR, tier });
    stampRock(cx, cy, majorR, aspect, tier, seed, ++rockIdx, rng, height, ao, rough, colR, colG, colB);
    return true;
  };

  // 2a. ~12 large embedded limestone slabs/rocks (0.72–1.30 m span -> majorR 20–36 px at 9.2 m tile)
  let largeCount = 0;
  for (let attempt = 0; attempt < 420 && largeCount < 12; attempt++) {
    const cx = rng() * N;
    const cy = rng() * N;
    const majorR = 20.0 + rng() * 16.0;
    if (tryPlace(cx, cy, majorR, 'large')) largeCount++;
  }

  // 2b. ~30 medium angular limestone stones (0.36–0.68 m -> majorR 10–19 px) — 62% clustered near large rocks
  let medCount = 0;
  for (let attempt = 0; attempt < 700 && medCount < 30; attempt++) {
    let cx: number;
    let cy: number;
    if (placed.length > 0 && rng() < 0.62) {
      const anchor = placed[Math.floor(rng() * Math.min(placed.length, largeCount))];
      const ang = rng() * Math.PI * 2;
      const dist = anchor.r * (0.95 + rng() * 2.1);
      cx = ((anchor.cx + Math.cos(ang) * dist) % N + N) % N;
      cy = ((anchor.cy + Math.sin(ang) * dist) % N + N) % N;
    } else {
      cx = rng() * N;
      cy = rng() * N;
    }
    const majorR = 10.0 + rng() * 9.0;
    if (tryPlace(cx, cy, majorR, 'medium')) medCount++;
  }

  // 2c. ~46 small broken limestone chips (0.18–0.36 m -> majorR 5–10 px) — 78% clustered around parent stones
  let smallCount = 0;
  for (let attempt = 0; attempt < 900 && smallCount < 46; attempt++) {
    let cx: number;
    let cy: number;
    if (placed.length > 0 && rng() < 0.78) {
      const anchor = placed[Math.floor(rng() * placed.length)];
      const ang = rng() * Math.PI * 2;
      const dist = anchor.r * (0.88 + rng() * 1.65);
      cx = ((anchor.cx + Math.cos(ang) * dist) % N + N) % N;
      cy = ((anchor.cy + Math.sin(ang) * dist) % N + N) % N;
    } else {
      cx = rng() * N;
      cy = rng() * N;
    }
    const majorR = 5.0 + rng() * 5.0;
    if (tryPlace(cx, cy, majorR, 'small')) smallCount++;
  }

  const albedoData = new Uint8Array(total * 4);
  const nrData = new Uint8Array(total * 4);

  // Strong Sobel/central-difference tangent-space normals directly from unified heightfield
  const nStrength = 5.4;
  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const idx = y * N + x;

      const hL = height[y * N + xm];
      const hR = height[y * N + xp];
      const hD = height[ym * N + x];
      const hU = height[yp * N + x];
      const nx = (hL - hR) * nStrength;
      const ny = (hD - hU) * nStrength;
      const len = Math.sqrt(nx * nx + ny * ny + 1);
      const nnx = nx / len;
      const nny = ny / len;

      const o = idx * 4;
      albedoData[o] = Math.round(clamp01(colR[idx]) * 255);
      albedoData[o + 1] = Math.round(clamp01(colG[idx]) * 255);
      albedoData[o + 2] = Math.round(clamp01(colB[idx]) * 255);
      albedoData[o + 3] = Math.round(clamp01(ao[idx]) * 255);

      nrData[o] = Math.round(clamp01(nnx * 0.5 + 0.5) * 255);
      nrData[o + 1] = Math.round(clamp01(nny * 0.5 + 0.5) * 255);
      nrData[o + 2] = Math.round(clamp01(rough[idx]) * 255);
      nrData[o + 3] = Math.round(clamp01(height[idx]) * 255);
    }
  }

  return { albedoData, nrData };
}

const atlasCache = new Map<string, TerrainScreeAtlas>();

export function getTerrainScreeAtlas(seed = 1500, anisotropy = 4): TerrainScreeAtlas {
  const key = `${Math.round(seed)}:${anisotropy}`;
  const hit = atlasCache.get(key);
  if (hit) return hit;

  const { albedoData, nrData } = generateAtlasData(Math.round(seed));

  const albedoAO = new THREE.DataTexture(albedoData, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
  albedoAO.colorSpace = THREE.SRGBColorSpace;
  albedoAO.wrapS = THREE.RepeatWrapping;
  albedoAO.wrapT = THREE.RepeatWrapping;
  albedoAO.generateMipmaps = true;
  albedoAO.minFilter = THREE.LinearMipmapLinearFilter;
  albedoAO.magFilter = THREE.LinearFilter;
  albedoAO.anisotropy = anisotropy;
  albedoAO.needsUpdate = true;

  const normalRough = new THREE.DataTexture(nrData, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
  normalRough.colorSpace = THREE.NoColorSpace;
  normalRough.wrapS = THREE.RepeatWrapping;
  normalRough.wrapT = THREE.RepeatWrapping;
  normalRough.generateMipmaps = true;
  normalRough.minFilter = THREE.LinearMipmapLinearFilter;
  normalRough.magFilter = THREE.LinearFilter;
  normalRough.anisotropy = anisotropy;
  normalRough.needsUpdate = true;

  const entry: TerrainScreeAtlas = {
    albedoAO,
    normalRough,
    tileSizeMeters: TILE_METERS,
    dispose() {
      // Cached globally across terrain material swaps; call disposeAllTerrainScreeAtlases() on full teardown
    },
  };
  atlasCache.set(key, entry);
  return entry;
}

export function disposeAllTerrainScreeAtlases(): void {
  for (const entry of atlasCache.values()) {
    entry.albedoAO.dispose();
    entry.normalRough.dispose();
  }
  atlasCache.clear();
}

/**
 * Single-init seamless toroidal PBR atlas encoding natural Aegean Mediterranean maquis & phrygana:
 *   - Winding irregular multi-lobed thickets (2.5–7.5 m across, 4–7 overlapping warped lobes each)
 *     plus solitary phrygana tufts, leaving ~45–55% open winding dry-grass & dusty-soil channels
 *     (ZERO polka-dot repetition, ZERO bright neon green!).
 *   - Palette matched to `mbFolCol` & `SCRUB_PALETTE` (silvery olive-sage, dusty rosemary,
 *     kermes oak olive, warm tawny dry thyme).
 *
 * Physical tile span = 28.0 m × 28.0 m at 512×512 (~5.47 cm/texel).
 * Outputs two RGBA8 mipmapped textures:
 *   - albedoCov   (SRGB):   RGB = foliage / dry-grass underlay, A = shrub clump coverage mask (0..1)
 *   - normalRough (Linear): RG = domed shrub cluster normal, B = roughness (0.81–0.96), A = AO/contact skirt
 */
export interface TerrainMaquisAtlas {
  albedoCov: THREE.DataTexture;
  normalRough: THREE.DataTexture;
  tileSizeMeters: number;
  dispose: () => void;
}

const MAQUIS_ATLAS_SIZE = 512;
const MAQUIS_TILE_METERS = 28.0;

const MAQUIS_SRGB_PALETTE: ReadonlyArray<[number, number, number]> = [
  [0.45, 0.47, 0.41], // silvery olive-sage (matches mbFolCol edgeSage)
  [0.41, 0.45, 0.38], // dusty rosemary grey-green
  [0.37, 0.42, 0.34], // Mediterranean kermes oak
  [0.47, 0.46, 0.37], // warm sunlit phrygana
  [0.46, 0.43, 0.34], // tawny dry thyme
  [0.40, 0.44, 0.37], // lentisk sage
];

function stampMaquisLobe(
  cx: number,
  cy: number,
  majorR: number,
  aspect: number,
  rot: number,
  speciesRGB: [number, number, number],
  lobeSeed: number,
  height: Float32Array,
  cov: Float32Array,
  ao: Float32Array,
  rough: Float32Array,
  colR: Float32Array,
  colG: Float32Array,
  colB: Float32Array
) {
  const N = MAQUIS_ATLAS_SIZE;
  const minorR = majorR / aspect;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const pad = Math.ceil(majorR * 1.48);

  const phA = (lobeSeed % 97) * 0.064;
  const phB = ((lobeSeed * 3) % 89) * 0.071;

  for (let dy = -pad; dy <= pad; dy++) {
    const py = ((Math.round(cy) + dy) % N + N) % N;
    const v = py / N;
    for (let dx = -pad; dx <= pad; dx++) {
      const px = ((Math.round(cx) + dx) % N + N) % N;
      const u = px / N;
      const lx = (dx * cosR + dy * sinR) / majorR;
      const ly = (-dx * sinR + dy * cosR) / minorR;
      const ang = Math.atan2(ly, lx);
      // Irregular organic scalloped outline (never circular polka dots!)
      const edgeNoise =
        (tileValueNoise(u, v, 32, lobeSeed) - 0.5) * 0.42 +
        (tileValueNoise(u + 0.31, v + 0.57, 64, lobeSeed + 17) - 0.5) * 0.24 +
        Math.sin(ang * 3 + phA) * 0.08 +
        Math.cos(ang * 5 + phB) * 0.05;
      const rNorm = Math.hypot(lx, ly) + edgeNoise;
      const idx = py * N + px;

      if (rNorm < 1.0) {
        const edgeT = clamp01((1.0 - rNorm) / 0.36);
        const soft = edgeT * edgeT * (3 - 2 * edgeT);
        // Leafy domed canopy profile with fine sub-clump ruffle
        const leafN = tileValueNoise(u, v, 128, lobeSeed + 41);
        const fineN = tileValueNoise(u + 0.17, v + 0.73, 256, lobeSeed + 79);
        const ruffle = (leafN - 0.5) * 0.26 + (fineN - 0.5) * 0.14;
        const hVal = clamp01(0.22 + soft * (0.60 + 0.18 * leafN) + ruffle * 0.55 * soft);

        const covAdd = clamp01(soft * (0.86 + 0.24 * leafN));
        if (covAdd > cov[idx]) cov[idx] = covAdd;
        if (hVal > height[idx]) {
          height[idx] = hVal;
          // Sunlit sage margin, dark crevice shading strictly inside deep leafy folds
          const interior = clamp01((1.0 - rNorm) / 0.52);
          const crev = clamp01((leafN * 0.65 + fineN * 0.35 - 0.20) / 0.58);
          const shade = 1.0 - interior * (1.0 - crev) * 0.34;
          const rimLift = (1.0 - interior) * 0.06;
          const colTone = shade + rimLift + (fineN - 0.5) * 0.08;
          colR[idx] = clamp01(speciesRGB[0] * colTone);
          colG[idx] = clamp01(speciesRGB[1] * colTone);
          colB[idx] = clamp01(speciesRGB[2] * colTone);
          // Waxy Mediterranean olive/lentisk crowns slightly less matte (0.81–0.86) than dry soil (0.93–0.96)
          rough[idx] = clamp01(0.815 + (1.0 - crev) * 0.05 + (1.0 - soft) * 0.06);
          const lobeAO = clamp01(0.76 + 0.24 * crev + 0.10 * (1.0 - interior));
          ao[idx] = Math.min(ao[idx], Math.max(0.68, lobeAO));
        }
      } else if (rNorm < 1.38) {
        // Gentle grounded contact-shadow skirt hugging thicket perimeters (0.82 -> 1.0, zero dark puddle rings!)
        const sk = clamp01(1.0 - (rNorm - 1.0) / 0.38);
        const skirtAO = 1.0 - sk * sk * 0.16;
        if (skirtAO < ao[idx]) ao[idx] = Math.max(0.82, skirtAO);
      }
    }
  }
}

function generateMaquisAtlasData(seed: number): {
  albedoData: Uint8Array;
  nrData: Uint8Array;
} {
  const N = MAQUIS_ATLAS_SIZE;
  const total = N * N;
  const pxPerM = N / MAQUIS_TILE_METERS;
  const height = new Float32Array(total);
  const cov = new Float32Array(total);
  const ao = new Float32Array(total);
  const rough = new Float32Array(total);
  const colR = new Float32Array(total);
  const colG = new Float32Array(total);
  const colB = new Float32Array(total);

  // Base underlay: warm dry Mediterranean grass & calcareous earth channels
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const idx = y * N + x;
      const nMacro = tileValueNoise(u, v, 12, seed + 513);
      const nMid = tileValueNoise(u + 0.37, v + 0.19, 36, seed + 617);
      const nFine = tileValueNoise(u + 0.71, v + 0.43, 128, seed + 727);
      const grassMix = clamp01((nMacro * 0.55 + nMid * 0.45 - 0.25) / 0.55);

      height[idx] = (nMacro * 0.35 + nMid * 0.40 + nFine * 0.25) * 0.16;
      cov[idx] = 0;
      ao[idx] = 0.90 + 0.10 * nMid;
      rough[idx] = clamp01(0.925 + (nFine - 0.5) * 0.045);

      // Blend dusty calcareous earth (#827866) with dry golden-olive straw (#6d7057)
      const tR = 0.52 * (1 - grassMix) + 0.45 * grassMix;
      const tG = 0.48 * (1 - grassMix) + 0.47 * grassMix;
      const tB = 0.40 * (1 - grassMix) + 0.36 * grassMix;
      const vTone = 0.90 + (nFine - 0.5) * 0.14;
      colR[idx] = clamp01(tR * vTone);
      colG[idx] = clamp01(tG * vTone);
      colB[idx] = clamp01(tB * vTone);
    }
  }

  const rng = createSeededRandom((Math.imul(seed | 0, 2246822519) ^ 0x9e3779b9) >>> 0);

  // ~22 winding irregular multi-lobed thickets (4–7 overlapping warped lobes each, 2.5–7.5 m across)
  const thicketCount = 22;
  for (let t = 0; t < thicketCount; t++) {
    const anchorX = rng() * N;
    const anchorY = rng() * N;
    const driftAng = rng() * Math.PI * 2;
    const driftCos = Math.cos(driftAng);
    const driftSin = Math.sin(driftAng);
    const baseSpec = MAQUIS_SRGB_PALETTE[Math.floor(rng() * MAQUIS_SRGB_PALETTE.length)];
    const lobeCount = 4 + Math.floor(rng() * 4);
    for (let l = 0; l < lobeCount; l++) {
      const along = (l - (lobeCount - 1) * 0.5) * (0.9 + rng() * 0.65) * pxPerM;
      const perp = (rng() - 0.5) * 1.45 * pxPerM;
      const cx = anchorX + driftCos * along - driftSin * perp;
      const cy = anchorY + driftSin * along + driftCos * perp;
      const radM = 0.72 + rng() * 1.55; // 0.72–2.27 m lobe radius -> organic connected 2.5–7.5 m thickets
      const majorR = radM * pxPerM;
      const aspect = 1.08 + rng() * 0.58;
      const rot = driftAng + (rng() - 0.5) * 1.4;
      const specPick = rng() < 0.72 ? baseSpec : MAQUIS_SRGB_PALETTE[Math.floor(rng() * MAQUIS_SRGB_PALETTE.length)];
      const shadeJit = 0.92 + rng() * 0.16;
      const specRGB: [number, number, number] = [
        specPick[0] * shadeJit,
        specPick[1] * shadeJit,
        specPick[2] * shadeJit,
      ];
      stampMaquisLobe(
        cx,
        cy,
        majorR,
        aspect,
        rot,
        specRGB,
        seed + t * 97 + l * 31,
        height,
        cov,
        ao,
        rough,
        colR,
        colG,
        colB
      );
    }
  }

  // ~18 smaller solitary phrygana tufts (0.6–1.4 m diameter) scattered in open dry-grass gaps
  for (let s = 0; s < 18; s++) {
    const cx = rng() * N;
    const cy = rng() * N;
    const radM = 0.34 + rng() * 0.44;
    const specPick = MAQUIS_SRGB_PALETTE[Math.floor(rng() * MAQUIS_SRGB_PALETTE.length)];
    const shadeJit = 0.94 + rng() * 0.14;
    stampMaquisLobe(
      cx,
      cy,
      radM * pxPerM,
      1.12 + rng() * 0.48,
      rng() * Math.PI * 2,
      [specPick[0] * shadeJit, specPick[1] * shadeJit, specPick[2] * shadeJit],
      seed + 3001 + s * 47,
      height,
      cov,
      ao,
      rough,
      colR,
      colG,
      colB
    );
  }

  const albedoData = new Uint8Array(total * 4);
  const nrData = new Uint8Array(total * 4);
  const nStrength = 3.6;

  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const idx = y * N + x;

      const hL = height[y * N + xm];
      const hR = height[y * N + xp];
      const hD = height[ym * N + x];
      const hU = height[yp * N + x];
      const nx = (hL - hR) * nStrength;
      const ny = (hD - hU) * nStrength;
      const len = Math.sqrt(nx * nx + ny * ny + 1);
      const nnx = nx / len;
      const nny = ny / len;

      const o = idx * 4;
      albedoData[o] = Math.round(clamp01(colR[idx]) * 255);
      albedoData[o + 1] = Math.round(clamp01(colG[idx]) * 255);
      albedoData[o + 2] = Math.round(clamp01(colB[idx]) * 255);
      albedoData[o + 3] = Math.round(clamp01(cov[idx]) * 255);

      nrData[o] = Math.round(clamp01(nnx * 0.5 + 0.5) * 255);
      nrData[o + 1] = Math.round(clamp01(nny * 0.5 + 0.5) * 255);
      nrData[o + 2] = Math.round(clamp01(rough[idx]) * 255);
      nrData[o + 3] = Math.round(clamp01(ao[idx]) * 255);
    }
  }

  return { albedoData, nrData };
}

const maquisAtlasCache = new Map<string, TerrainMaquisAtlas>();

export function getTerrainMaquisAtlas(seed = 1500, anisotropy = 4): TerrainMaquisAtlas {
  const key = `${Math.round(seed)}:${anisotropy}`;
  const hit = maquisAtlasCache.get(key);
  if (hit) return hit;

  const { albedoData, nrData } = generateMaquisAtlasData(Math.round(seed));

  const albedoCov = new THREE.DataTexture(albedoData, MAQUIS_ATLAS_SIZE, MAQUIS_ATLAS_SIZE, THREE.RGBAFormat);
  albedoCov.colorSpace = THREE.SRGBColorSpace;
  albedoCov.wrapS = THREE.RepeatWrapping;
  albedoCov.wrapT = THREE.RepeatWrapping;
  albedoCov.generateMipmaps = true;
  albedoCov.minFilter = THREE.LinearMipmapLinearFilter;
  albedoCov.magFilter = THREE.LinearFilter;
  albedoCov.anisotropy = anisotropy;
  albedoCov.needsUpdate = true;

  const normalRough = new THREE.DataTexture(nrData, MAQUIS_ATLAS_SIZE, MAQUIS_ATLAS_SIZE, THREE.RGBAFormat);
  normalRough.colorSpace = THREE.NoColorSpace;
  normalRough.wrapS = THREE.RepeatWrapping;
  normalRough.wrapT = THREE.RepeatWrapping;
  normalRough.generateMipmaps = true;
  normalRough.minFilter = THREE.LinearMipmapLinearFilter;
  normalRough.magFilter = THREE.LinearFilter;
  normalRough.anisotropy = anisotropy;
  normalRough.needsUpdate = true;

  const entry: TerrainMaquisAtlas = {
    albedoCov,
    normalRough,
    tileSizeMeters: MAQUIS_TILE_METERS,
    dispose() {
      // Cached globally across terrain material swaps; call disposeAllTerrainMaquisAtlases() on full teardown
    },
  };
  maquisAtlasCache.set(key, entry);
  return entry;
}

export function disposeAllTerrainMaquisAtlases(): void {
  for (const entry of maquisAtlasCache.values()) {
    entry.albedoCov.dispose();
    entry.normalRough.dispose();
  }
  maquisAtlasCache.clear();
}
