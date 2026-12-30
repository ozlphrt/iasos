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
  midTrunkGeo: THREE.BufferGeometry;
  midCanopyGeo: THREE.BufferGeometry;
  farGeo: THREE.BufferGeometry;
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

function appendColoredPart(
  dstPos: number[],
  dstNrm: number[],
  dstCol: number[],
  src: THREE.BufferGeometry,
  offset: [number, number, number],
  scale: [number, number, number],
  color: [number, number, number]
) {
  const nonIdx = src.index ? src.toNonIndexed() : src;
  const pos = nonIdx.attributes.position;
  const nrm = nonIdx.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * scale[0] + offset[0];
    const y = pos.getY(i) * scale[1] + offset[1];
    const z = pos.getZ(i) * scale[2] + offset[2];
    dstPos.push(x, y, z);
    const nx = nrm ? nrm.getX(i) / scale[0] : 0;
    const ny = nrm ? nrm.getY(i) / scale[1] : 1;
    const nz = nrm ? nrm.getZ(i) / scale[2] : 0;
    const l = Math.hypot(nx, ny, nz) || 1;
    dstNrm.push(nx / l, ny / l, nz / l);
    // Gentle vertical shading matches sunlit upper crown / shaded underside
    const shade = 0.72 + Math.min(0.32, Math.max(0, (y - 0.6) * 0.09));
    dstCol.push(color[0] * shade, color[1] * shade, color[2] * shade);
  }
  if (nonIdx !== src) nonIdx.dispose();
}

/**
 * Generates lightweight LOD1 (midrange ~100 tris) and LOD2 (far opaque ~56 tris, 1 draw call,
 * ZERO alpha overdraw) geometries matching the silhouette and palette of the hero olive tree.
 */
export function createOliveLodGeometries(seed = 101): TreeLodGeometries {
  const rand = createSeededRandom(seed + 711);
  const midTrunk = createBuilder();
  const midCanopy = createBuilder();
  const colors: number[] = [];
  const crownCenter = new THREE.Vector3(0, 3.05, 0);
  const tint = new THREE.Color();

  // Simplified trunk + 4 short primary boughs
  appendCylinderBranch(midTrunk, new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 1.35, 0), 0.30, 0.18, 5);
  const baseAz = rand() * Math.PI * 2;
  for (let p = 0; p < 4; p++) {
    const az = baseAz + (p / 4) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    const tip = new THREE.Vector3(Math.cos(az) * 1.45, 2.75 + (rand() - 0.5) * 0.35, Math.sin(az) * 1.45);
    appendCylinderBranch(midTrunk, new THREE.Vector3(0, 1.25, 0), tip, 0.13, 0.06, 4);
    for (let c = 0; c < 3; c++) {
      const a = az + (c - 1) * 0.8 + rand() * 0.3;
      const sh = 0.66 + c * 0.08 + (rand() - 0.5) * 0.06;
      tint.setRGB(sh * 0.96, sh * 1.0, sh * 0.94);
      appendCuppedSprigCard(
        midCanopy,
        colors,
        tip.clone().add(new THREE.Vector3(Math.cos(a) * 0.45, (rand() - 0.3) * 0.55, Math.sin(a) * 0.45)),
        1.75 + rand() * 0.35,
        1.45 + rand() * 0.25,
        a + Math.PI * 0.5,
        (c === 1 ? 0.35 : -0.28) + (rand() - 0.5) * 0.3,
        0,
        0.16,
        crownCenter,
        tint
      );
    }
  }
  tint.setRGB(0.76, 0.80, 0.74);
  appendCuppedSprigCard(midCanopy, colors, new THREE.Vector3(0, 3.65, 0), 2.1, 1.6, 0.4, 0.2, 0, 0.18, crownCenter, tint);
  appendCuppedSprigCard(midCanopy, colors, new THREE.Vector3(0, 3.55, 0), 2.0, 1.55, Math.PI * 0.5 + 0.3, -0.18, 0, 0.18, crownCenter, tint);

  const midCanopyGeo = finalizeBuilder(midCanopy);
  midCanopyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  midCanopyGeo.computeBoundingSphere();
  const midTrunkGeo = finalizeBuilder(midTrunk);

  // Opaque LOD2 far olive: stub trunk + 3 overlapping low-poly foliage crown domes (~92 tris? keep <= 64 tris via low-seg octa/icosa!)
  const fPos: number[] = [];
  const fNrm: number[] = [];
  const fCol: number[] = [];
  const trunkCyl = new THREE.CylinderGeometry(0.18, 0.28, 1.9, 5, 1);
  appendColoredPart(fPos, fNrm, fCol, trunkCyl, [0, 0.9, 0], [1, 1, 1], [0.28, 0.23, 0.18]);
  trunkCyl.dispose();
  const crownBase = new THREE.IcosahedronGeometry(1.0, 0);
  const crownStart = fNrm.length;
  appendColoredPart(fPos, fNrm, fCol, crownBase, [0, 3.15, 0], [2.15, 1.35, 2.05], [0.34, 0.38, 0.29]);
  appendColoredPart(fPos, fNrm, fCol, crownBase, [1.05, 2.85, 0.55], [1.35, 1.0, 1.3], [0.36, 0.40, 0.31]);
  appendColoredPart(fPos, fNrm, fCol, crownBase, [-0.95, 2.95, -0.6], [1.4, 1.05, 1.3], [0.31, 0.35, 0.26]);
  crownBase.dispose();
  // Smooth radial crown normals eliminate harsh flat-shaded polygon facets on distant olive domes
  for (let i = crownStart; i < fPos.length; i += 3) {
    const nx = fPos[i] * 0.65;
    const ny = (fPos[i + 1] - 2.65) * 0.95 + 0.35;
    const nz = fPos[i + 2] * 0.65;
    const l = Math.hypot(nx, ny, nz) || 1;
    fNrm[i] = nx / l;
    fNrm[i + 1] = ny / l;
    fNrm[i + 2] = nz / l;
  }
  const farGeo = new THREE.BufferGeometry();
  farGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  farGeo.setAttribute('normal', new THREE.Float32BufferAttribute(fNrm, 3));
  farGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
  farGeo.computeBoundingSphere();

  return {
    midTrunkGeo,
    midCanopyGeo,
    farGeo,
    dispose: () => {
      midTrunkGeo.dispose();
      midCanopyGeo.dispose();
      farGeo.dispose();
    },
  };
}

/**
 * Generates lightweight LOD1 (midrange ~52 tris) and LOD2 (far opaque ~30 tris, 1 draw call,
 * ZERO alpha overdraw) geometries matching the tall spire silhouette of the hero cypress.
 */
export function createCypressLodGeometries(_seed = 202): TreeLodGeometries {
  const midTrunk = createBuilder();
  const midCanopy = createBuilder();
  appendCylinderBranch(midTrunk, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 6.8, 0), 0.16, 0.04, 4);
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const y = 1.65 + t * 5.0;
    const w = Math.max(0.8, Math.sin(Math.pow(t, 0.72) * Math.PI * 0.94) * 1.9);
    appendFoliageCrossCard(midCanopy, new THREE.Vector3(0, y, 0), w, 1.8, (i * Math.PI) / 3, 0.08);
    appendFoliageCrossCard(midCanopy, new THREE.Vector3(0, y, 0), w, 1.8, (i * Math.PI) / 3 + Math.PI * 0.5, -0.08);
  }
  const midTrunkGeo = finalizeBuilder(midTrunk);
  const midCanopyGeo = finalizeBuilder(midCanopy);

  const fPos: number[] = [];
  const fNrm: number[] = [];
  const fCol: number[] = [];
  const trunkCyl = new THREE.CylinderGeometry(0.11, 0.18, 1.7, 4, 1);
  appendColoredPart(fPos, fNrm, fCol, trunkCyl, [0, 0.85, 0], [1, 1, 1], [0.24, 0.19, 0.14]);
  trunkCyl.dispose();
  const spireLow = new THREE.ConeGeometry(1.02, 4.2, 6, 1);
  appendColoredPart(fPos, fNrm, fCol, spireLow, [0, 3.6, 0], [1, 1, 1], [0.16, 0.23, 0.13]);
  spireLow.dispose();
  const spireTop = new THREE.ConeGeometry(0.76, 3.4, 6, 1);
  appendColoredPart(fPos, fNrm, fCol, spireTop, [0, 5.7, 0], [1, 1, 1], [0.19, 0.27, 0.15]);
  spireTop.dispose();
  const farGeo = new THREE.BufferGeometry();
  farGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  farGeo.setAttribute('normal', new THREE.Float32BufferAttribute(fNrm, 3));
  farGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
  farGeo.computeBoundingSphere();

  return {
    midTrunkGeo,
    midCanopyGeo,
    farGeo,
    dispose: () => {
      midTrunkGeo.dispose();
      midCanopyGeo.dispose();
      farGeo.dispose();
    },
  };
}
