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
 * Low, dense Mediterranean maquis bush (lentisk / kermes oak / phrygana) built from
 * crossed alpha cards so one instanced draw call covers every shrub on the rocky slopes.
 * Origin at ground level, about 1.3 m tall and 1.8 m wide before instance scaling.
 */
export function createMaquisBushGeometry(seed = 303): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const b = createBuilder();
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rand() * 0.5;
    const r = 0.25 + rand() * 0.45;
    const center = new THREE.Vector3(Math.cos(a) * r, 0.35 + rand() * 0.75, Math.sin(a) * r);
    appendFoliageCrossCard(b, center, 1.15 + rand() * 0.6, 0.95 + rand() * 0.5, a + rand() * 1.2, (rand() - 0.5) * 0.9);
  }
  return finalizeBuilder(b);
}

export interface FractalTreeGeometries {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
}

/**
 * Generates a gnarled Mediterranean olive tree via 3-generation seeded recursive branching.
 * Origin at ground level (y = 0). Total height ~4.8 m before instance scaling.
 */
export function createFractalOliveTreeGeometries(seed = 101): FractalTreeGeometries {
  const rand = createSeededRandom(seed);
  const trunk = createBuilder();
  const canopy = createBuilder();

  const growBranch = (
    start: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    radius: number,
    depth: number
  ) => {
    const end = start.clone().addScaledVector(dir, len);
    appendCylinderBranch(trunk, start, end, radius, radius * 0.66, depth === 0 ? 6 : 4);

    if (depth >= 2) {
      // Terminal foliage tuft: 3 intersecting angled leaf cards using alpha-masked olive texture
      const cardSize = 1.9 + rand() * 0.9;
      for (let c = 0; c < 3; c++) {
        appendFoliageCrossCard(
          canopy,
          end.clone().add(new THREE.Vector3((rand() - 0.5) * 0.45, rand() * 0.35, (rand() - 0.5) * 0.45)),
          cardSize,
          cardSize * 0.84,
          (c * Math.PI) / 3 + rand() * 0.6,
          (c === 2 ? -0.58 : 0.16) + (rand() - 0.5) * 0.3
        );
      }
      return;
    }

    const children = depth === 0 ? 3 : 2 + (rand() > 0.45 ? 1 : 0);
    const baseAzimuth = rand() * Math.PI * 2;
    for (let i = 0; i < children; i++) {
      const az = baseAzimuth + (i / children) * Math.PI * 2 + (rand() - 0.5) * 0.55;
      const spread = (depth === 0 ? 0.52 : 0.68) + rand() * 0.28;
      const childDir = new THREE.Vector3(
        Math.sin(spread) * Math.cos(az),
        Math.cos(spread) * 0.95 + 0.18,
        Math.sin(spread) * Math.sin(az)
      )
        .addScaledVector(dir, 0.38)
        .normalize();

      // Slight intermediate gnarl on primary limbs
      const mid = start.clone().lerp(end, 0.82 + rand() * 0.18);
      growBranch(mid, childDir, len * (0.64 + rand() * 0.14), radius * 0.62, depth + 1);
    }
  };

  // Gnarled double-segment base trunk curving gently skyward
  const base0 = new THREE.Vector3(0, 0, 0);
  const base1 = new THREE.Vector3((rand() - 0.5) * 0.28, 1.05, (rand() - 0.5) * 0.28);
  appendCylinderBranch(trunk, base0, base1, 0.44, 0.32, 8);
  growBranch(base1, new THREE.Vector3((rand() - 0.5) * 0.18, 1.0, (rand() - 0.5) * 0.18).normalize(), 1.35, 0.32, 0);

  return {
    trunkGeo: finalizeBuilder(trunk),
    canopyGeo: finalizeBuilder(canopy),
  };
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
