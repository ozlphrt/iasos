import * as THREE from 'three';
import { createSeededRandom } from './coordinates.ts';

/**
 * #31 Fractal Trees + #29 Instanced Foliage:
 * Seeded recursive 3D branching tree generators cached once at startup (zero per-frame CPU rebuild).
 * Outputs merged BufferGeometries (position, normal, uv) ready for GPU <instancedMesh>.
 */

interface MeshBuilder {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function createBuilder(): MeshBuilder {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function appendCylinderBranch(
  b: MeshBuilder,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  r0: number,
  r1: number,
  radialSegs = 5
) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  if (len < 1e-4) return;
  dir.normalize();

  const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangent = new THREE.Vector3().crossVectors(dir, ref).normalize();
  const bitangent = new THREE.Vector3().crossVectors(dir, tangent).normalize();

  const baseIdx = b.positions.length / 3;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let ring = 0; ring <= 1; ring++) {
    const center = ring === 0 ? p0 : p1;
    const radius = ring === 0 ? r0 : r1;
    const vCoord = ring;
    for (let i = 0; i <= radialSegs; i++) {
      const a = (i / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      n.set(
        tangent.x * ca + bitangent.x * sa,
        tangent.y * ca + bitangent.y * sa,
        tangent.z * ca + bitangent.z * sa
      ).normalize();
      v.copy(center).addScaledVector(n, radius);
      b.positions.push(v.x, v.y, v.z);
      b.normals.push(n.x, n.y, n.z);
      b.uvs.push(i / radialSegs, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < radialSegs; i++) {
    const a = baseIdx + i;
    const c = baseIdx + stride + i;
    b.indices.push(a, a + 1, c, a + 1, c + 1, c);
  }
}

function appendFoliageCrossCard(
  b: MeshBuilder,
  center: THREE.Vector3,
  width: number,
  height: number,
  yaw: number,
  tilt: number
) {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ'));
  const hw = width * 0.5;
  const hh = height * 0.5;
  const corners = [
    new THREE.Vector3(-hw, -hh, 0),
    new THREE.Vector3(hw, -hh, 0),
    new THREE.Vector3(hw, hh, 0),
    new THREE.Vector3(-hw, hh, 0),
  ];
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
  const baseIdx = b.positions.length / 3;
  const uvs: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (let i = 0; i < 4; i++) {
    const p = corners[i].clone().applyQuaternion(quat).add(center);
    b.positions.push(p.x, p.y, p.z);
    b.normals.push(normal.x, normal.y, normal.z);
    b.uvs.push(uvs[i][0], uvs[i][1]);
  }
  b.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
}

function finalizeBuilder(b: MeshBuilder): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
  geo.setIndex(b.indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Low, dense volumetric 3D Mediterranean maquis bush (lentisk / kermes oak / phrygana)
 * built from 24 cupped V-fold sprig cards arranged in 3–4 irregular leafy mounds with
 * smooth hemispherical radial normals and grounded AO vertex colors (~1.1–1.4 m tall,
 * ~1.8–2.2 m wide before instance scaling).
 */
export function createMaquisBushGeometry(seed = 303): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const b = createBuilder();
  const colors: number[] = [];
  const crownCenter = new THREE.Vector3(0, 0.42, 0);
  const tint = new THREE.Color();

  const moundCount = 4;
  const baseAz = rand() * Math.PI * 2;
  for (let m = 0; m < moundCount; m++) {
    const a = baseAz + (m / moundCount) * Math.PI * 2 + (rand() - 0.5) * 0.55;
    const dist = m === 0 ? 0.08 : 0.36 + rand() * 0.32;
    const mx = Math.cos(a) * dist;
    const mz = Math.sin(a) * dist;
    const mh = m === 0 ? 0.68 + rand() * 0.22 : 0.42 + rand() * 0.26;
    const cardsInMound = 6;

    for (let c = 0; c < cardsInMound; c++) {
      const ca = (c / cardsInMound) * Math.PI * 2 + rand() * 0.55;
      const cr = 0.08 + rand() * 0.26;
      const center = new THREE.Vector3(
        mx + Math.cos(ca) * cr,
        Math.max(0.28, mh + (rand() - 0.5) * 0.28),
        mz + Math.sin(ca) * cr
      );
      // Sunlit Mediterranean bush AO: 0.68 interior/low -> 1.00 outer/top (never black blobs!)
      const hNorm = Math.max(0, Math.min(1, center.y / 1.05));
      const rNorm = Math.max(0, Math.min(1, Math.hypot(center.x, center.z) / 1.05));
      const ao = 0.68 + hNorm * 0.18 + rNorm * 0.14 + (rand() - 0.5) * 0.06;
      const cool = rand() > 0.5 ? 0.03 : -0.02;
      tint.setRGB(
        Math.max(0.62, Math.min(1.02, ao * (0.98 + cool * 0.4))),
        Math.max(0.64, Math.min(1.02, ao * (1.02 + cool * 0.3))),
        Math.max(0.60, Math.min(0.98, ao * (0.92 + cool * 0.7)))
      );
      appendCuppedSprigCard(
        b,
        colors,
        center,
        0.78 + rand() * 0.36,
        0.66 + rand() * 0.32,
        ca + Math.PI * 0.5 + (rand() - 0.5) * 0.7,
        (c % 2 === 0 ? 0.32 : -0.26) + (rand() - 0.5) * 0.45,
        (rand() - 0.5) * 0.36,
        0.10 + rand() * 0.05,
        crownCenter,
        tint
      );
    }
  }

  const geo = finalizeBuilder(b);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

export interface FractalTreeGeometries {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
}

/**
 * Watertight continuous parallel-transport spline tube sharing vertex rings seamlessly
 * across all joints — eliminates horizontal gaps/slits on olive trunks and curved boughs!
 */
function appendContinuousSplineTube(
  b: MeshBuilder,
  points: THREE.Vector3[],
  radii: number[],
  radialSegs: number,
  fluteAmp = 0,
  twistOffset = 0,
  vScale = 0.55
) {
  if (points.length < 2) return;
  const ringCount = points.length;
  const stride = radialSegs + 1;
  const baseIdx = b.positions.length / 3;

  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i < ringCount; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(points[1], points[0]);
    else if (i === ringCount - 1) t.subVectors(points[ringCount - 1], points[ringCount - 2]);
    else t.subVectors(points[i + 1], points[i - 1]);
    if (t.lengthSq() < 1e-6) t.set(0, 1, 0);
    tangents.push(t.normalize());
  }

  let normal = new THREE.Vector3();
  const ref = Math.abs(tangents[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  normal.crossVectors(tangents[0], ref).normalize();
  const binormal = new THREE.Vector3();
  const qRot = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const rn = new THREE.Vector3();
  let accLen = 0;

  for (let r = 0; r < ringCount; r++) {
    if (r > 0) {
      accLen += points[r].distanceTo(points[r - 1]);
      qRot.setFromUnitVectors(tangents[r - 1], tangents[r]);
      normal.applyQuaternion(qRot).normalize();
    }
    binormal.crossVectors(tangents[r], normal).normalize();
    const center = points[r];
    const baseR = radii[r];
    const tw = twistOffset + r * 0.52;
    const vCoord = accLen * vScale;
    const fAmp = fluteAmp * (r === 0 ? 1.25 : 1 - r / (ringCount * 1.4));

    for (let i = 0; i <= radialSegs; i++) {
      const a = (i / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const flute =
        fAmp > 0.002
          ? 1 + fAmp * (Math.sin(a * 3 + tw) * 0.65 + Math.cos(a * 5 - tw * 1.3) * 0.35)
          : 1;
      rn.set(
        normal.x * ca + binormal.x * sa,
        normal.y * ca + binormal.y * sa,
        normal.z * ca + binormal.z * sa
      ).normalize();
      v.copy(center).addScaledVector(rn, baseR * flute);
      b.positions.push(v.x, v.y, v.z);
      b.normals.push(rn.x, rn.y, rn.z);
      b.uvs.push(i / radialSegs, vCoord);
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    const r0 = baseIdx + r * stride;
    const r1 = baseIdx + (r + 1) * stride;
    for (let i = 0; i < radialSegs; i++) {
      b.indices.push(r0 + i, r0 + i + 1, r1 + i, r0 + i + 1, r1 + i + 1, r1 + i);
    }
  }
}

/**
 * Cupped V-fold olive sprig card (6 verts, 4 tris) with smooth radial crown normals
 * and baked interior crown AO vertex colors (eliminates dark flat billboard X-creases!).
 */
function appendCuppedSprigCard(
  b: MeshBuilder,
  colors: number[],
  center: THREE.Vector3,
  width: number,
  height: number,
  yaw: number,
  tilt: number,
  roll: number,
  cupDepth: number,
  crownCenter: THREE.Vector3,
  tintColor: THREE.Color
) {
  const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, roll, 'YXZ'));
  const hw = width * 0.5;
  const hh = height * 0.5;
  const localPts = [
    new THREE.Vector3(-hw, -hh, cupDepth),
    new THREE.Vector3(0, -hh, -cupDepth * 0.45),
    new THREE.Vector3(hw, -hh, cupDepth),
    new THREE.Vector3(-hw, hh, cupDepth),
    new THREE.Vector3(0, hh, -cupDepth * 0.45),
    new THREE.Vector3(hw, hh, cupDepth),
  ];
  const uvs: Array<[number, number]> = [
    [0, 0],
    [0.5, 0],
    [1, 0],
    [0, 1],
    [0.5, 1],
    [1, 1],
  ];
  const baseIdx = b.positions.length / 3;
  const nrm = new THREE.Vector3();
  for (let i = 0; i < 6; i++) {
    const p = localPts[i].applyQuaternion(quat).add(center);
    b.positions.push(p.x, p.y, p.z);
    // Smooth radial spherical crown normal blends cards together seamlessly under sunlight
    nrm.set(p.x - crownCenter.x, p.y - crownCenter.y + 0.55, p.z - crownCenter.z);
    if (nrm.lengthSq() < 1e-5) nrm.set(0, 1, 0);
    nrm.normalize();
    b.normals.push(nrm.x, nrm.y, nrm.z);
    b.uvs.push(uvs[i][0], uvs[i][1]);
    // Gentle vertical brightening from base to airy tips
    const tipLift = i >= 3 ? 1.04 : 0.96;
    colors.push(
      Math.min(1.12, tintColor.r * tipLift),
      Math.min(1.12, tintColor.g * tipLift),
      Math.min(1.12, tintColor.b * tipLift)
    );
  }
  b.indices.push(
    baseIdx + 0, baseIdx + 1, baseIdx + 4,
    baseIdx + 0, baseIdx + 4, baseIdx + 3,
    baseIdx + 1, baseIdx + 2, baseIdx + 5,
    baseIdx + 1, baseIdx + 5, baseIdx + 4
  );
}

/**
 * Generates an authentic Mediterranean olive tree (Olea europaea) modeled after
 * real reference specimens:
 *   - Gnarled fluted silver-grey trunk with root flare (y = 0..1.35 m)
 *   - 4 sinuous wide-spreading vase-shaped primary scaffold boughs visible below the crown
 *   - Secondary limbs & slender upturned tertiary shoots
 *   - Airy rounded-vase crown of cupped lanceolate-leaf sprig cards with smooth radial normals,
 *     baked interior AO vertex colors, wispy upward water-shoots, and dappled sky gaps.
 * Origin at ground level (y = 0). Total height ~4.8–5.1 m, span ~4.5–5.0 m.
 */
export function createFractalOliveTreeGeometries(seed = 101): FractalTreeGeometries {
  const rand = createSeededRandom(seed);
  const trunk = createBuilder();
  const canopy = createBuilder();
  const canopyColors: number[] = [];
  const crownCenter = new THREE.Vector3(0, 3.05, 0);
  const tint = new THREE.Color();

  const addCanopyCluster = (pos: THREE.Vector3, cardCount: number, sizeScale: number, waterShoot = false) => {
    const distFromCenter = pos.distanceTo(crownCenter);
    const heightNorm = Math.max(0, Math.min(1, (pos.y - 1.75) / 2.95));
    const outerFactor = Math.max(0, Math.min(1, distFromCenter / 2.35));
    // Grounded crown AO: inner/lower 0.50-0.62 -> mid 0.68-0.78 -> sunlit outer tips 0.80-0.88 (NO glowing yellow-green!)
    const aoBase = 0.50 + heightNorm * 0.22 + outerFactor * 0.14;

    for (let c = 0; c < cardCount; c++) {
      const shade = aoBase + (rand() - 0.5) * 0.08;
      // Slight per-cluster silvery-sage vs deeper olive variation
      const silvery = rand() > 0.45 ? 0.04 : -0.02;
      tint.setRGB(
        Math.max(0.46, Math.min(0.88, shade * (0.96 + silvery * 0.5))),
        Math.max(0.48, Math.min(0.90, shade * (1.00 + silvery * 0.4))),
        Math.max(0.44, Math.min(0.86, shade * (0.94 + silvery * 0.85)))
      );

      if (waterShoot) {
        appendCuppedSprigCard(
          canopy,
          canopyColors,
          pos.clone().add(new THREE.Vector3((rand() - 0.5) * 0.35, 0.22 + rand() * 0.35, (rand() - 0.5) * 0.35)),
          0.85 * sizeScale,
          1.32 * sizeScale,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.32,
          (rand() - 0.5) * 0.24,
          0.11,
          crownCenter,
          tint
        );
      } else {
        const w = (1.18 + rand() * 0.46) * sizeScale;
        const h = w * (0.86 + rand() * 0.18);
        appendCuppedSprigCard(
          canopy,
          canopyColors,
          pos.clone().add(new THREE.Vector3((rand() - 0.5) * 0.55, (rand() - 0.5) * 0.36, (rand() - 0.5) * 0.55)),
          w,
          h,
          (c / cardCount) * Math.PI + rand() * 0.85,
          (c % 2 === 0 ? 0.24 : -0.34) + (rand() - 0.5) * 0.42,
          (rand() - 0.5) * 0.36,
          0.14 + rand() * 0.08,
          crownCenter,
          tint
        );
      }
    }
  };

  // Watertight gnarled fluted trunk with wide root flare (continuous parallel-transport spline tube — ZERO slits!)
  const trunkPts = [
    new THREE.Vector3(0, -0.06, 0),
    new THREE.Vector3((rand() - 0.5) * 0.08, 0.28, (rand() - 0.5) * 0.08),
    new THREE.Vector3((rand() - 0.5) * 0.16, 0.64, (rand() - 0.5) * 0.16),
    new THREE.Vector3((rand() - 0.5) * 0.18, 1.00, (rand() - 0.5) * 0.18),
    new THREE.Vector3((rand() - 0.5) * 0.14, 1.32, (rand() - 0.5) * 0.14),
  ];
  const trunkR = [0.35, 0.27, 0.23, 0.22, 0.20];
  appendContinuousSplineTube(trunk, trunkPts, trunkR, 9, 0.15, 0, 0.55);

  // 4 wide-spreading sinuous vase-shaped primary scaffold boughs (continuous tubes!)
  const forkBase = trunkPts[trunkPts.length - 1];
  const primaryCount = 4;
  const baseAz = rand() * Math.PI * 2;
  for (let p = 0; p < primaryCount; p++) {
    const az = baseAz + (p / primaryCount) * Math.PI * 2 + (rand() - 0.5) * 0.42;
    const outAngle = 0.78 + rand() * 0.24; // ~45°–58° wide sculptural flare
    const sinA = Math.sin(outAngle);
    const cosA = Math.cos(outAngle);
    const dir0 = new THREE.Vector3(Math.cos(az) * sinA, cosA, Math.sin(az) * sinA).normalize();
    const start = trunkPts[3].clone().lerp(forkBase, 0.35 + rand() * 0.45);
    const p1 = start.clone().addScaledVector(dir0, 0.62 + rand() * 0.16);
    const dir1 = new THREE.Vector3(Math.cos(az + (rand() - 0.5) * 0.25) * 0.70, 0.71, Math.sin(az + (rand() - 0.5) * 0.25) * 0.70).normalize();
    const p2 = p1.clone().addScaledVector(dir1, 0.68 + rand() * 0.18);
    const dir2 = new THREE.Vector3(Math.cos(az + (rand() - 0.5) * 0.28) * 0.48, 0.88, Math.sin(az + (rand() - 0.5) * 0.28) * 0.48).normalize();
    const p3 = p2.clone().addScaledVector(dir2, 0.64 + rand() * 0.16);

    appendContinuousSplineTube(trunk, [start, p1, p2, p3], [0.145, 0.115, 0.092, 0.072], 6, 0.07, p * 0.8, 0.65);

    // 2–3 secondary limbs branching smoothly from upper bough
    const secCount = p % 2 === 0 ? 3 : 2;
    for (let s = 0; s < secCount; s++) {
      const sAz = az + (s - (secCount - 1) * 0.5) * 0.92 + (rand() - 0.5) * 0.35;
      const sStart = p2.clone().lerp(p3, s === 0 ? 0.35 : 0.88);
      const sSpread = 0.56 + rand() * 0.32;
      const sDir0 = new THREE.Vector3(
        Math.cos(sAz) * Math.sin(sSpread),
        Math.cos(sSpread) * 0.92 + 0.18,
        Math.sin(sAz) * Math.sin(sSpread)
      ).normalize();
      const sMid = sStart.clone().addScaledVector(sDir0, 0.55 + rand() * 0.18);
      const sDir1 = sDir0.clone().add(new THREE.Vector3(0, 0.34, 0)).normalize();
      const sEnd = sMid.clone().addScaledVector(sDir1, 0.52 + rand() * 0.16);

      appendContinuousSplineTube(trunk, [sStart, sMid, sEnd], [0.068, 0.048, 0.032], 4, 0, s, 0.75);

      if (sEnd.y > 2.35) {
        addCanopyCluster(sMid.clone().lerp(sEnd, 0.5), 2, 0.94, false);
      }

      // 2 slender upturned tertiary shoots per secondary limb
      for (let t = 0; t < 2; t++) {
        const tAz = sAz + (t === 0 ? -0.55 : 0.55) + (rand() - 0.5) * 0.35;
        const tDir = new THREE.Vector3(
          Math.cos(tAz) * 0.56,
          0.80 + rand() * 0.25,
          Math.sin(tAz) * 0.56
        ).normalize();
        const tEnd = sEnd.clone().addScaledVector(tDir, 0.46 + rand() * 0.22);
        appendContinuousSplineTube(trunk, [sEnd, tEnd], [0.030, 0.014], 3, 0, t, 0.85);
        addCanopyCluster(tEnd, 2, 1.0, false);
      }

      // Wispy vertical water-shoot rising along outer/upper crown rim
      if (sEnd.y > 2.85 || rand() > 0.35) {
        addCanopyCluster(sEnd.clone().add(new THREE.Vector3(0, 0.38, 0)), 1, 0.92 + rand() * 0.2, true);
      }
    }
  }

  // Unified central-vase crown fill (12 cards across inner/upper crown so canopy reads as ONE cohesive silhouette!)
  for (let u = 0; u < 6; u++) {
    const a = (u / 6) * Math.PI * 2 + rand() * 0.45;
    const r = 0.22 + rand() * 0.68;
    const posLow = new THREE.Vector3(Math.cos(a) * r * 0.85, 3.05 + rand() * 0.55, Math.sin(a) * r * 0.85);
    const posTop = new THREE.Vector3(Math.cos(a + 0.3) * r, 3.72 + rand() * 0.55, Math.sin(a + 0.3) * r);
    addCanopyCluster(posLow, 1, 1.08, false);
    addCanopyCluster(posTop, 1, 1.06, false);
    if (u < 4) {
      addCanopyCluster(posTop.clone().add(new THREE.Vector3(0, 0.42, 0)), 1, 1.04, true);
    }
  }

  const canopyGeo = finalizeBuilder(canopy);
  canopyGeo.setAttribute('color', new THREE.Float32BufferAttribute(canopyColors, 3));
  canopyGeo.computeBoundingSphere();

  return {
    trunkGeo: finalizeBuilder(trunk),
    canopyGeo,
  };
}

export interface TreeLodGeometries {
  midGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  farGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  midTrunkGeos?: [THREE.BufferGeometry, THREE.BufferGeometry];
  midCanopyGeos?: [THREE.BufferGeometry, THREE.BufferGeometry];
  dispose: () => void;
}

/**
 * Generates an organic multi-tiered Mediterranean cypress spire with subtle wind-sculpted
 * tiered foliage clusters (replaces simple stacked cones). Origin at y = 0, height ~7.6 m.
 */
export function createFractalCypressGeometry(seed = 202): FractalTreeGeometries {
  const rand = createSeededRandom(seed);
  const trunk = createBuilder();
  const canopy = createBuilder();

  const h = 7.4;
  appendCylinderBranch(trunk, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2.2, 0), 0.18, 0.12, 6);
  appendCylinderBranch(trunk, new THREE.Vector3(0, 2.2, 0), new THREE.Vector3(0.06, h, 0.04), 0.12, 0.03, 5);

  const tiers = 11;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 1.45 + t * (h - 1.3);
    const profile = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96);
    const ringR = Math.max(0.18, profile * 1.02 + (rand() - 0.5) * 0.12);
    const twigs = t > 0.8 ? 3 : 5;
    for (let k = 0; k < twigs; k++) {
      const a = (k / twigs) * Math.PI * 2 + i * 0.8 + rand() * 0.4;
      const tip = new THREE.Vector3(Math.cos(a) * ringR, y + 0.38, Math.sin(a) * ringR);
      appendCylinderBranch(trunk, new THREE.Vector3(0, y - 0.15, 0), tip, 0.04, 0.015, 3);
      appendFoliageCrossCard(
        canopy,
        tip.clone().multiplyScalar(0.75).setY(y + 0.25),
        Math.max(0.85, ringR * 1.65),
        1.45,
        a + Math.PI * 0.5,
        0.18
      );
    }
  }

  return {
    trunkGeo: finalizeBuilder(trunk),
    canopyGeo: finalizeBuilder(canopy),
  };
}

interface ColoredMeshAccum {
  pos: number[];
  nrm: number[];
  uv: number[];
  col: number[];
}

function makeAccum(): ColoredMeshAccum {
  return { pos: [], nrm: [], uv: [], col: [] };
}

function finalizeAccum(a: ColoredMeshAccum): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3));
  g.computeBoundingSphere();
  return g;
}

function pushWoodTube(
  a: ColoredMeshAccum,
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  r0: number,
  r1: number,
  sides: number,
  colBottom: [number, number, number],
  colTop: [number, number, number]
) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  if (dir.lengthSq() < 1e-6) return;
  dir.normalize();
  const ref = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const t = new THREE.Vector3().crossVectors(dir, ref).normalize();
  const b = new THREE.Vector3().crossVectors(dir, t).normalize();
  const ringPt = (c: THREE.Vector3, r: number, i: number) => {
    const ang = (i / sides) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const n = new THREE.Vector3(t.x * ca + b.x * sa, t.y * ca + b.y * sa, t.z * ca + b.z * sa).normalize();
    return { p: c.clone().addScaledVector(n, r), n };
  };
  for (let i = 0; i < sides; i++) {
    const a0 = ringPt(p0, r0, i);
    const a1 = ringPt(p0, r0, i + 1);
    const b0 = ringPt(p1, r1, i);
    const b1 = ringPt(p1, r1, i + 1);
    const verts = [a0, a1, b1, a0, b1, b0];
    const cols = [colBottom, colBottom, colTop, colBottom, colTop, colTop];
    const uvs: Array<[number, number]> = [[0, 0], [0.25, 0], [0.25, 0.25], [0, 0], [0.25, 0.25], [0, 0.25]];
    for (let k = 0; k < 6; k++) {
      a.pos.push(verts[k].p.x, verts[k].p.y, verts[k].p.z);
      a.nrm.push(verts[k].n.x, verts[k].n.y, verts[k].n.z);
      a.uv.push(uvs[k][0], uvs[k][1]);
      a.col.push(cols[k][0], cols[k][1], cols[k][2]);
    }
  }
}

/**
 * Asymmetric crinkled low-poly foliage lobe (irregular scalloped skirt + pinched crown peak +
 * tucked underside). Normals are biased smoothly upward/outward so silhouettes catch Mediterranean
 * sunlight like soft leaf masses instead of flat polygonal facets or smooth bowling-ball spheres.
 */
function pushOrganicLobe(
  a: ColoredMeshAccum,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  sides: number,
  rand: () => number,
  colBot: [number, number, number],
  colMid: [number, number, number],
  colTop: [number, number, number],
  crownCenterY: number,
  uvScale = 0.55,
  topFlat = 0.65
) {
  const yaw0 = rand() * Math.PI * 2;
  const skirtPts: THREE.Vector3[] = [];
  const shoulderPts: THREE.Vector3[] = [];
  for (let i = 0; i < sides; i++) {
    const ang = yaw0 + (i / sides) * Math.PI * 2 + (rand() - 0.5) * (0.38 / sides) * Math.PI;
    const scallop = (i % 2 === 0 ? 1.07 : 0.90) + (rand() - 0.5) * 0.16;
    const vy = (rand() - 0.5) * ry * 0.24;
    skirtPts.push(new THREE.Vector3(
      cx + Math.cos(ang) * rx * scallop,
      cy - ry * 0.16 + vy,
      cz + Math.sin(ang) * rz * scallop
    ));
    const sAng = ang + (Math.PI / sides) * 0.28 + (rand() - 0.5) * 0.16;
    const sScallop = 0.72 * (0.94 + (rand() - 0.5) * 0.16);
    shoulderPts.push(new THREE.Vector3(
      cx + Math.cos(sAng) * rx * sScallop,
      cy + ry * (0.44 + (rand() - 0.5) * 0.12),
      cz + Math.sin(sAng) * rz * sScallop
    ));
  }
  const topPt = new THREE.Vector3(
    cx + (rand() - 0.5) * rx * 0.20,
    cy + ry * (topFlat + 0.16 + (rand() - 0.5) * 0.12),
    cz + (rand() - 0.5) * rz * 0.20
  );
  const botPt = new THREE.Vector3(
    cx + (rand() - 0.5) * rx * 0.16,
    cy - ry * (0.44 + rand() * 0.10),
    cz + (rand() - 0.5) * rz * 0.16
  );

  const emitVert = (p: THREE.Vector3, c: [number, number, number], shadeMul: number) => {
    a.pos.push(p.x, p.y, p.z);
    // Outward-and-upward crown normal blends lobes softly with zero harsh facets or spherical highlights
    let nx = (p.x - cx * 0.35) * 0.65;
    let ny = (p.y - crownCenterY) * 0.90 + 0.85;
    let nz = (p.z - cz * 0.35) * 0.65;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    a.nrm.push(nx, ny, nz);
    a.uv.push(p.x * uvScale + 0.5, p.z * uvScale + p.y * uvScale * 0.4 + 0.5);
    a.col.push(c[0] * shadeMul, c[1] * shadeMul, c[2] * shadeMul);
  };

  const colShoulder: [number, number, number] = [
    colMid[0] * 0.45 + colTop[0] * 0.55,
    colMid[1] * 0.45 + colTop[1] * 0.55,
    colMid[2] * 0.45 + colTop[2] * 0.55,
  ];

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    const p0 = skirtPts[i];
    const p1 = skirtPts[next];
    const u0 = shoulderPts[i];
    const u1 = shoulderPts[next];
    const s0 = 0.94 + rand() * 0.12;
    const s1 = 0.94 + rand() * 0.12;
    // Lower skirt -> upper shoulder quad (soft domed belly)
    emitVert(p0, colMid, s0);
    emitVert(p1, colMid, s1);
    emitVert(u1, colShoulder, s1 * 1.02);
    emitVert(p0, colMid, s0);
    emitVert(u1, colShoulder, s1 * 1.02);
    emitVert(u0, colShoulder, s0 * 1.02);
    // Upper shoulder -> softly rounded crown cap (CCW outward)
    emitVert(u0, colShoulder, s0 * 1.02);
    emitVert(u1, colShoulder, s1 * 1.02);
    emitVert(topPt, colTop, 0.97 + rand() * 0.06);
    // Tucked shaded underside
    emitVert(p1, colMid, s1 * 0.88);
    emitVert(p0, colMid, s0 * 0.88);
    emitVert(botPt, colBot, 0.94);
  }
}

function buildOliveMidVariant(seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.24, 0.20, 0.16];
  const trunkColT: [number, number, number] = [0.38, 0.33, 0.26];
  // Matched silvery-olive sage luminance & hue with LOD0 (seamless LOD0 <-> LOD1 <-> LOD2 transitions)
  const colBot: [number, number, number] = [0.46, 0.52, 0.42];
  const colMid: [number, number, number] = [0.64, 0.70, 0.58];
  const colTop: [number, number, number] = [0.80, 0.85, 0.73];

  const leanX = (rand() - 0.5) * 0.30;
  const leanZ = (rand() - 0.5) * 0.30;
  const pRoot = new THREE.Vector3(0, -0.15, 0);
  const pFork = new THREE.Vector3(leanX, 1.25 + (rand() - 0.5) * 0.18, leanZ);
  pushWoodTube(a, pRoot, pFork, 0.30, 0.19, 4, trunkColB, trunkColT);

  // 3 short angled scaffold stubs + 5 fuller, taller, organically asymmetric crown lobes wrapping gently
  // toward the trunk fork (eliminates flat dark mushroom pancakes!)
  const baseAz = rand() * Math.PI * 2;
  for (let i = 0; i < 3; i++) {
    const az = baseAz + (i / 3) * Math.PI * 2 + (rand() - 0.5) * 0.6;
    const rad = 0.88 + rand() * 0.38;
    const tip = new THREE.Vector3(
      leanX + Math.cos(az) * rad,
      1.95 + (rand() - 0.5) * 0.42,
      leanZ + Math.sin(az) * rad
    );
    pushWoodTube(a, pFork, tip, 0.13, 0.06, 3, trunkColT, trunkColT);
    pushOrganicLobe(
      a,
      tip.x * 1.12, tip.y + 0.58, tip.z * 1.12,
      1.52 + rand() * 0.34, 1.18 + rand() * 0.24, 1.44 + rand() * 0.32,
      5, rand, colBot, colMid, colTop, 2.0, 0.44, 0.56
    );
  }
  // Upper rounded tufts with organic offset height (soft dome, never conical haystacks!)
  pushOrganicLobe(
    a,
    leanX + (rand() - 0.5) * 0.7, 3.05 + rand() * 0.32, leanZ + (rand() - 0.5) * 0.7,
    1.90 + rand() * 0.34, 1.24 + rand() * 0.22, 1.76 + rand() * 0.30,
    5, rand, colBot, colMid, colTop, 2.1, 0.44, 0.54
  );
  pushOrganicLobe(
    a,
    leanX + (rand() - 0.5) * 1.5, 2.82 + rand() * 0.36, leanZ + (rand() - 0.5) * 1.5,
    1.42 + rand() * 0.30, 1.08 + rand() * 0.22, 1.36 + rand() * 0.28,
    5, rand, colBot, colMid, colTop, 2.1, 0.44, 0.58
  );
  return finalizeAccum(a);
}

function buildOliveFarVariant(seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.24, 0.20, 0.16];
  const trunkColT: [number, number, number] = [0.36, 0.31, 0.25];
  // Calibrated for #7a8a6d dappledCanopyTex to match LOD0/LOD1 silvery-olive tone (R8)
  const colBot: [number, number, number] = [0.46, 0.49, 0.44];
  const colMid: [number, number, number] = [0.64, 0.68, 0.60];
  const colTop: [number, number, number] = [0.80, 0.84, 0.74];

  pushWoodTube(a, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0, 1.65, 0), 0.28, 0.17, 4, trunkColB, trunkColT);
  const baseAz = rand() * Math.PI * 2;
  // Rounded-vase 3-lobe silhouette matching LOD0/LOD1 crown height (~5.3–5.5 m) and span
  pushOrganicLobe(
    a,
    Math.cos(baseAz) * 0.68, 3.05 + rand() * 0.14, Math.sin(baseAz) * 0.68,
    1.80 + rand() * 0.18, 1.38, 1.68 + rand() * 0.16,
    5, rand, colBot, colMid, colTop, 2.2, 0.36, 0.64
  );
  pushOrganicLobe(
    a,
    Math.cos(baseAz + 2.95) * 0.86, 2.96 + rand() * 0.14, Math.sin(baseAz + 2.95) * 0.86,
    1.72 + rand() * 0.16, 1.34, 1.64 + rand() * 0.16,
    5, rand, colBot, colMid, colTop, 2.2, 0.36, 0.64
  );
  pushOrganicLobe(
    a,
    (rand() - 0.5) * 0.28, 4.10 + rand() * 0.12, (rand() - 0.5) * 0.28,
    1.72 + rand() * 0.14, 1.42, 1.65 + rand() * 0.14,
    5, rand, colBot, colMid, colTop, 2.45, 0.36, 0.66
  );
  return finalizeAccum(a);
}

function buildCypressMidVariant(seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.19, 0.15, 0.11];
  const trunkColT: [number, number, number] = [0.27, 0.21, 0.16];
  // Deep cool evergreen hues matched to LOD0 foliageCypress (#8aa67a + cool shade)
  const colBot: [number, number, number] = [0.20, 0.29, 0.19];
  const colMid: [number, number, number] = [0.28, 0.40, 0.25];
  const colTop: [number, number, number] = [0.38, 0.51, 0.31];

  pushWoodTube(a, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0, 1.95, 0), 0.16, 0.09, 3, trunkColB, trunkColT);
  // Slender, tall, continuously overlapping Mediterranean cypress column (zero chunky Christmas-tree cones!)
  const tiers: Array<[number, number, number]> = [
    [2.55, 0.62, 1.95],
    [4.05, 0.68, 2.05],
    [5.45, 0.54, 1.92],
    [6.75, 0.34, 1.75],
  ];
  for (let i = 0; i < tiers.length; i++) {
    const [ty, rad, ry] = tiers[i];
    pushOrganicLobe(
      a,
      (rand() - 0.5) * 0.16, ty, (rand() - 0.5) * 0.16,
      rad * (0.92 + rand() * 0.18), ry, rad * (0.88 + rand() * 0.18),
      5, rand, colBot, colMid, colTop, 2.2, 0.46, 0.88
    );
  }
  return finalizeAccum(a);
}

function buildCypressFarVariant(seed: number): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.19, 0.15, 0.11];
  const trunkColT: [number, number, number] = [0.26, 0.20, 0.15];
  // Calibrated for #7a8a6d dappledCanopyTex to match LOD0 foliageCypress (#8aa67a) (R8)
  const colBot: [number, number, number] = [0.34, 0.44, 0.30];
  const colMid: [number, number, number] = [0.48, 0.60, 0.42];
  const colTop: [number, number, number] = [0.60, 0.72, 0.52];

  pushWoodTube(a, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0, 1.85, 0), 0.16, 0.09, 4, trunkColB, trunkColT);
  pushOrganicLobe(a, (rand() - 0.5) * 0.12, 3.35, (rand() - 0.5) * 0.12, 0.88, 2.25, 0.82, 5, rand, colBot, colMid, colTop, 2.0, 0.38, 0.86);
  pushOrganicLobe(a, (rand() - 0.5) * 0.14, 5.65, (rand() - 0.5) * 0.14, 0.60, 2.05, 0.56, 5, rand, colBot, colMid, colTop, 2.2, 0.38, 0.90);
  return finalizeAccum(a);
}

/**
 * Lightweight opaque maquis bush LOD (zero alpha discard) for mid-range & hillside scrub.
 */
export function createScrubLodGeometry(seed = 303): THREE.BufferGeometry {
  const rand = createSeededRandom(seed + 419);
  const a = makeAccum();
  // Calibrated for #7a8a6d dappledCanopyTex to match LOD0 maquis bush AO (0.68..1.00) (R8)
  const colBot: [number, number, number] = [0.64, 0.68, 0.58];
  const colMid: [number, number, number] = [0.78, 0.82, 0.72];
  const colTop: [number, number, number] = [0.92, 0.96, 0.86];
  pushOrganicLobe(a, 0, 0.46, 0, 0.92, 0.58, 0.84, 5, rand, colBot, colMid, colTop, 0.1, 0.6, 0.72);
  pushOrganicLobe(a, 0.52, 0.34, 0.28, 0.68, 0.46, 0.62, 5, rand, colBot, colMid, colTop, 0.1, 0.6, 0.70);
  pushOrganicLobe(a, -0.44, 0.38, -0.32, 0.66, 0.44, 0.60, 5, rand, colBot, colMid, colTop, 0.1, 0.6, 0.68);
  return finalizeAccum(a);
}

/**
 * Feathery mid-range olive tree (`LOD1`): gnarled trunk + 4 vase-shaped boughs + 14 wide
 * cupped V-fold olive-sprig cards (~8–10× fewer cards than LOD0, lightweight Lambert alphaTest,
 * zero PBR/SSS/shadows) giving organic sky-gapped silhouettes across mid-distance hillsides.
 */
function buildOliveMidLeafy(seed: number): FractalTreeGeometries {
  const rand = createSeededRandom(seed);
  const trunk = createBuilder();
  const canopy = createBuilder();
  const colors: number[] = [];
  const crownCenter = new THREE.Vector3(0, 3.05, 0);
  const tint = new THREE.Color();

  const pRoot = new THREE.Vector3(0, -0.15, 0);
  const pFork = new THREE.Vector3((rand() - 0.5) * 0.20, 1.28 + (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.20);
  appendCylinderBranch(trunk, pRoot, pFork, 0.30, 0.20, 4);

  const baseAz = rand() * Math.PI * 2;
  const tips: THREE.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const az = baseAz + (i / 4) * Math.PI * 2 + (rand() - 0.5) * 0.48;
    const rad = 1.28 + rand() * 0.42;
    const tip = new THREE.Vector3(
      pFork.x + Math.cos(az) * rad,
      2.45 + (rand() - 0.5) * 0.48,
      pFork.z + Math.sin(az) * rad
    );
    appendCylinderBranch(trunk, pFork, tip, 0.14, 0.06, 4);
    tips.push(tip);

  // 2 wide intersecting cupped sprig cards framing each scaffold bough tip (8 cards)
    for (let k = 0; k < 2; k++) {
      const hNorm = Math.max(0, Math.min(1, (tip.y - 1.75) / 2.6));
      // Matched AO range with LOD0 (0.50..0.88) now that LOD1 uses physical IBL fill (R8)
      const ao = 0.50 + hNorm * 0.24 + (rand() - 0.5) * 0.08;
      const silv = rand() > 0.45 ? 0.04 : -0.02;
      tint.setRGB(
        Math.max(0.46, Math.min(0.88, ao * (0.96 + silv * 0.5))),
        Math.max(0.48, Math.min(0.90, ao * (1.00 + silv * 0.4))),
        Math.max(0.44, Math.min(0.86, ao * (0.94 + silv * 0.85)))
      );
      appendCuppedSprigCard(
        canopy,
        colors,
        new THREE.Vector3(
          tip.x * 1.04 + (rand() - 0.5) * 0.30,
          tip.y + 0.34 + (rand() - 0.5) * 0.30,
          tip.z * 1.04 + (rand() - 0.5) * 0.30
        ),
        2.12 + rand() * 0.48,
        1.72 + rand() * 0.40,
        az + k * (Math.PI * 0.52) + (rand() - 0.5) * 0.35,
        (k % 2 === 0 ? 0.30 : -0.28) + (rand() - 0.5) * 0.25,
        (rand() - 0.5) * 0.24,
        0.16,
        crownCenter,
        tint
      );
    }
  }

  // 6 upper-crown cupped cards building a full, airy rounded-dome Mediterranean canopy
  for (let i = 0; i < 6; i++) {
    const az = baseAz + (i / 6) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const rad = i < 2 ? 0.20 + rand() * 0.30 : 0.72 + rand() * 0.52;
    const y = i < 2 ? 3.50 + rand() * 0.38 : 3.18 + rand() * 0.44;
    const ao = 0.64 + rand() * 0.20;
    const silv = rand() > 0.4 ? 0.04 : -0.02;
    tint.setRGB(
      Math.max(0.50, Math.min(0.88, ao * (0.96 + silv * 0.5))),
      Math.max(0.52, Math.min(0.90, ao * (1.00 + silv * 0.4))),
      Math.max(0.48, Math.min(0.86, ao * (0.94 + silv * 0.85)))
    );
    appendCuppedSprigCard(
      canopy,
      colors,
      new THREE.Vector3(pFork.x + Math.cos(az) * rad, y, pFork.z + Math.sin(az) * rad),
      2.08 + rand() * 0.56,
      1.70 + rand() * 0.44,
      az + Math.PI * 0.48 + (rand() - 0.5) * 0.4,
      (i % 2 === 0 ? 0.42 : -0.32) + (rand() - 0.5) * 0.28,
      (rand() - 0.5) * 0.26,
      0.16,
      crownCenter,
      tint
    );
  }

  const canopyGeo = finalizeBuilder(canopy);
  canopyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  canopyGeo.computeBoundingSphere();
  return {
    trunkGeo: finalizeBuilder(trunk),
    canopyGeo,
  };
}

/**
 * Feathery mid-range Mediterranean cypress (`LOD1`): slender stem + 12 crossed foliage cards
 * across 6 tapered spire tiers matching `LOD0` cypress height and column proportions.
 */
function buildCypressMidLeafy(seed: number): FractalTreeGeometries {
  const rand = createSeededRandom(seed);
  const trunk = createBuilder();
  const canopy = createBuilder();

  appendCylinderBranch(trunk, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0.05, 6.8, 0.03), 0.17, 0.04, 4);

  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 1.55 + t * 5.45;
    const profile = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.94);
    const ringR = Math.max(0.28, profile * 0.92);
    const w = Math.max(1.22, ringR * 2.45);
    const h = 1.92 + (1 - t) * 0.42;
    const baseA = i * 0.85 + rand() * 0.35;
    // 2 crossed vertical cards per tier = 12 lush spire cards (24 tris total)
    for (let k = 0; k < 2; k++) {
      appendFoliageCrossCard(
        canopy,
        new THREE.Vector3((rand() - 0.5) * 0.08, y, (rand() - 0.5) * 0.08),
        w,
        h,
        baseA + k * (Math.PI * 0.5),
        (k === 0 ? 0.08 : -0.08) + (rand() - 0.5) * 0.10
      );
    }
  }

  return {
    trunkGeo: finalizeBuilder(trunk),
    canopyGeo: finalizeBuilder(canopy),
  };
}

/**
 * Generates 2 distinct asymmetric organic LOD1 (both opaque dome fallback & feathery leafy cards)
 * and 2 LOD2 (distant hills, zero-alpha opaque crown) olive geometries.
 */
export function createOliveLodGeometries(seed = 101): TreeLodGeometries {
  const midGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    buildOliveMidVariant(seed + 711),
    buildOliveMidVariant(seed + 1327),
  ];
  const farGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    buildOliveFarVariant(seed + 2111),
    buildOliveFarVariant(seed + 2791),
  ];
  const leafy0 = buildOliveMidLeafy(seed + 3407);
  const leafy1 = buildOliveMidLeafy(seed + 4129);
  return {
    midGeos,
    farGeos,
    midTrunkGeos: [leafy0.trunkGeo, leafy1.trunkGeo],
    midCanopyGeos: [leafy0.canopyGeo, leafy1.canopyGeo],
    dispose: () => {
      midGeos[0].dispose();
      midGeos[1].dispose();
      farGeos[0].dispose();
      farGeos[1].dispose();
      leafy0.trunkGeo.dispose();
      leafy0.canopyGeo.dispose();
      leafy1.trunkGeo.dispose();
      leafy1.canopyGeo.dispose();
    },
  };
}

/**
 * Generates 2 distinct asymmetric organic LOD1 (both opaque dome fallback & feathery spire cards)
 * and 2 LOD2 (distant hills, zero-alpha opaque spire) Mediterranean cypress geometries.
 */
export function createCypressLodGeometries(seed = 202): TreeLodGeometries {
  const midGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    buildCypressMidVariant(seed + 823),
    buildCypressMidVariant(seed + 1451),
  ];
  const farGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [
    buildCypressFarVariant(seed + 2243),
    buildCypressFarVariant(seed + 2861),
  ];
  const leafy0 = buildCypressMidLeafy(seed + 3613);
  const leafy1 = buildCypressMidLeafy(seed + 4271);
  return {
    midGeos,
    farGeos,
    midTrunkGeos: [leafy0.trunkGeo, leafy1.trunkGeo],
    midCanopyGeos: [leafy0.canopyGeo, leafy1.canopyGeo],
    dispose: () => {
      midGeos[0].dispose();
      midGeos[1].dispose();
      farGeos[0].dispose();
      farGeos[1].dispose();
      leafy0.trunkGeo.dispose();
      leafy0.canopyGeo.dispose();
      leafy1.trunkGeo.dispose();
      leafy1.canopyGeo.dispose();
    },
  };
}

/**
 * Hillside-infill species (low-poly only, never used as hero geometry):
 * Turkish pine (Pinus brutia) — tall bare stem with layered irregular dark blue-green crown pads.
 */
function buildPineVariant(seed: number, far: boolean): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.20, 0.15, 0.11];
  const trunkColT: [number, number, number] = [0.30, 0.22, 0.16];
  const colBot: [number, number, number] = [0.15, 0.22, 0.14];
  const colMid: [number, number, number] = [0.27, 0.37, 0.22];
  const colTop: [number, number, number] = [0.40, 0.51, 0.30];
  const leanX = (rand() - 0.5) * 0.5;
  const leanZ = (rand() - 0.5) * 0.5;
  pushWoodTube(a, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(leanX, far ? 3.4 : 4.1, leanZ), 0.24, 0.13, far ? 3 : 4, trunkColB, trunkColT);
  const pads: Array<[number, number, number, number, number]> = far
    ? [
        [0.7, 4.3, 0.25, 1.55, 0.95],
        [-0.6, 5.2, -0.35, 1.45, 0.9],
      ]
    : [
        [0.95, 4.3, 0.25, 1.55, 0.92],
        [-0.85, 5.0, -0.4, 1.75, 0.98],
        [0.35, 5.85, 0.75, 1.5, 0.9],
        [-0.15, 6.55, -0.2, 1.05, 0.8],
      ];
  for (const [px, py, pz, rr, ry] of pads) {
    pushOrganicLobe(
      a,
      leanX + px + (rand() - 0.5) * 0.3, py + rand() * 0.2, leanZ + pz + (rand() - 0.5) * 0.3,
      rr * (0.92 + rand() * 0.2), ry, rr * (0.88 + rand() * 0.22),
      far ? 4 : 5, rand, colBot, colMid, colTop, 4.6, 0.5, 0.66
    );
  }
  return finalizeAccum(a);
}

/**
 * Kermes oak / carob style dense broad round-headed crown (short stem, deep green) for hillside infill.
 */
function buildOakVariant(seed: number, far: boolean): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const a = makeAccum();
  const trunkColB: [number, number, number] = [0.19, 0.15, 0.11];
  const trunkColT: [number, number, number] = [0.29, 0.23, 0.17];
  const colBot: [number, number, number] = [0.18, 0.25, 0.14];
  const colMid: [number, number, number] = [0.33, 0.43, 0.24];
  const colTop: [number, number, number] = [0.50, 0.60, 0.34];
  const leanX = (rand() - 0.5) * 0.3;
  const leanZ = (rand() - 0.5) * 0.3;
  pushWoodTube(a, new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(leanX, 1.35, leanZ), 0.30, 0.20, far ? 3 : 4, trunkColB, trunkColT);
  const baseAz = rand() * Math.PI * 2;
  const sideCount = far ? 2 : 3;
  for (let i = 0; i < sideCount; i++) {
    const az = baseAz + (i / sideCount) * Math.PI * 2 + (rand() - 0.5) * 0.6;
    const rad = 1.25 + rand() * 0.45;
    pushOrganicLobe(
      a,
      leanX + Math.cos(az) * rad, 2.35 + rand() * 0.45, leanZ + Math.sin(az) * rad,
      1.55 + rand() * 0.35, 1.28 + rand() * 0.25, 1.5 + rand() * 0.35,
      far ? 4 : 6, rand, colBot, colMid, colTop, 2.3, 0.5, 0.78
    );
  }
  pushOrganicLobe(
    a,
    leanX + (rand() - 0.5) * 0.6, 3.15 + rand() * 0.35, leanZ + (rand() - 0.5) * 0.6,
    2.0 + rand() * 0.35, 1.45 + rand() * 0.25, 1.9 + rand() * 0.3,
    far ? 5 : 6, rand, colBot, colMid, colTop, 2.3, 0.5, 0.74
  );
  return finalizeAccum(a);
}

function makeLodPair(
  build: (seed: number, far: boolean) => THREE.BufferGeometry,
  seed: number
): TreeLodGeometries {
  const midGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [build(seed + 911, false), build(seed + 1733, false)];
  const farGeos: [THREE.BufferGeometry, THREE.BufferGeometry] = [build(seed + 2377, true), build(seed + 3041, true)];
  return {
    midGeos,
    farGeos,
    dispose: () => {
      midGeos[0].dispose();
      midGeos[1].dispose();
      farGeos[0].dispose();
      farGeos[1].dispose();
    },
  };
}

/** 2 mid (~70–90 tris) + 2 far (~30 tris) Turkish-pine variants for hillside infill. */
export function createPineLodGeometries(seed = 404): TreeLodGeometries {
  return makeLodPair(buildPineVariant, seed);
}

/** 2 mid (~80–100 tris) + 2 far (~35 tris) kermes-oak/carob variants for hillside infill. */
export function createOakLodGeometries(seed = 505): TreeLodGeometries {
  return makeLodPair(buildOakVariant, seed);
}
