import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';

/**
 * Deterministic procedural PBR material library for Iasos ~150 CE.
 * Follows docs/IASOS_VISUAL_DIRECTION.md:
 *   - Base color / albedo textures in sRGB
 *   - Normal and roughness maps in Linear color space
 *   - No pure spotless white fantasy marble; weathered but inhabited stone & plaster
 *   - Accessible color + hatched/striped pattern overlays for Confidence mode (A–D)
 */

export interface MaterialKit {
  limestoneWall: THREE.MeshStandardMaterial;
  limestoneDark: THREE.MeshStandardMaterial;
  agoraMarblePaving: THREE.MeshStandardMaterial;
  agoraMarbleColumn: THREE.MeshStandardMaterial;
  polychromeAccentMarble: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterOchre: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  timberDark: THREE.MeshStandardMaterial;
  stoneRoad: THREE.MeshStandardMaterial;
  theatreStone: THREE.MeshStandardMaterial;
  quayStone: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
  foliageTrunk: THREE.MeshStandardMaterial;
  evidenceWire: THREE.MeshBasicMaterial;
  confidenceMaterials: Record<'A' | 'B' | 'C' | 'D' | 'null', THREE.MeshStandardMaterial>;
  dispose: () => void;
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createAshlarTextures(
  seed: number,
  baseHex: string,
  mortarHex: string,
  rows = 6,
  cols = 3,
  repeatX = 2,
  repeatY = 1
) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cBump, ctxB] = makeCanvas(size);

  ctxA.fillStyle = mortarHex;
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#e5e5e5'; // rough mortar
  ctxR.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#303030'; // recessed mortar
  ctxB.fillRect(0, 0, size, size);

  const baseCol = new THREE.Color(baseHex);
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset;
      const y = r * rh;
      const tint = (rand() - 0.5) * 0.1;
      const bc = baseCol.clone().offsetHSL((rand() - 0.5) * 0.015, (rand() - 0.5) * 0.04, tint);
      ctxA.fillStyle = `#${bc.getHexString()}`;
      ctxA.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      const rough = Math.floor(175 + rand() * 50);
      ctxR.fillStyle = `rgb(${rough},${rough},${rough})`;
      ctxR.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      const bVal = Math.floor(185 + rand() * 45);
      ctxB.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      ctxB.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      // subtle surface weathering flecks
      for (let k = 0; k < 18; k++) {
        const px = x + 3 + rand() * (cw - 6);
        const py = y + 3 + rand() * (rh - 6);
        ctxA.fillStyle = rand() > 0.5 ? 'rgba(60,50,40,0.08)' : 'rgba(255,248,235,0.07)';
        ctxA.fillRect(px, py, 2 + rand() * 5, 1 + rand() * 3);
      }
    }
  }

  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    roughnessMap: finalizeTexture(cRough, false, repeatX, repeatY),
    bumpMap: finalizeTexture(cBump, false, repeatX, repeatY),
  };
}

function createMarblePavingTextures(seed: number, repeat = 6) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cBump, ctxB] = makeCanvas(size);

  ctxA.fillStyle = '#8b8173';
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#d4d4d4';
  ctxR.fillRect(0, 0, size, size);
  ctxB.fillStyle = '#404040';
  ctxB.fillRect(0, 0, size, size);

  const tiles = 4;
  const s = size / tiles;
  const palette = ['#ddd5c7', '#cfc5b4', '#c9bdb0', '#d6c8bc', '#c4bbb0'];

  for (let r = 0; r < tiles; r++) {
    for (let c = 0; c < tiles; c++) {
      const col = palette[Math.floor(rand() * palette.length)];
      ctxA.fillStyle = col;
      ctxA.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);

      // subtle marble veins (original artistic interpretation per E04)
      ctxA.strokeStyle = 'rgba(135, 118, 108, 0.22)';
      ctxA.lineWidth = 1.2;
      ctxA.beginPath();
      ctxA.moveTo(c * s + 3, r * s + rand() * s);
      ctxA.quadraticCurveTo(
        c * s + s * 0.5,
        r * s + rand() * s,
        c * s + s - 3,
        r * s + rand() * s
      );
      ctxA.stroke();

      const rv = Math.floor(110 + rand() * 55); // gently polished foot-worn marble
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);

      ctxB.fillStyle = '#d8d8d8';
      ctxB.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);
    }
  }

  return {
    map: finalizeTexture(cAlb, true, repeat, repeat),
    roughnessMap: finalizeTexture(cRough, false, repeat, repeat),
    bumpMap: finalizeTexture(cBump, false, repeat, repeat),
  };
}

function createTerracottaTextures(seed: number, repeatX = 6, repeatY = 2) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cBump, ctxB] = makeCanvas(size);

  const cols = 8;
  const w = size / cols;
  for (let i = 0; i < cols; i++) {
    const shade = (rand() - 0.5) * 20;
    const r = Math.min(255, Math.max(0, 168 + shade));
    const g = Math.min(255, Math.max(0, 88 + shade * 0.6));
    const b = Math.min(255, Math.max(0, 58 + shade * 0.4));
    ctxA.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
    ctxA.fillRect(i * w, 0, w, size);

    ctxA.fillStyle = 'rgba(40,18,10,0.28)';
    ctxA.fillRect(i * w, 0, 3, size);

    // horizontal overlap lines
    for (let y = 0; y < size; y += 64) {
      ctxA.fillStyle = 'rgba(30,15,10,0.22)';
      ctxA.fillRect(i * w, y, w, 3);
      ctxB.fillStyle = '#505050';
      ctxB.fillRect(i * w, y, w, 4);
    }

    const grad = ctxB.createLinearGradient(i * w, 0, (i + 1) * w, 0);
    grad.addColorStop(0, '#555');
    grad.addColorStop(0.5, '#e8e8e8');
    grad.addColorStop(1, '#555');
    ctxB.fillStyle = grad;
    ctxB.fillRect(i * w, 0, w, size);
  }

  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    bumpMap: finalizeTexture(cBump, false, repeatX, repeatY),
  };
}

function createConfidenceTexture(code: 'A' | 'B' | 'C' | 'D' | 'null'): THREE.CanvasTexture {
  const meta = getConfidenceMeta(code === 'null' ? null : code);
  const [canvas, ctx] = makeCanvas(128);
  ctx.fillStyle = meta.color;
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 6;
  if (meta.pattern === 'stripe-light') {
    for (let x = -128; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
    }
  } else if (meta.pattern === 'stripe-diagonal') {
    for (let x = -128; x < 256; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
    }
  } else if (meta.pattern === 'crosshatch') {
    for (let x = -128; x < 256; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 128, 128);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 128, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
  } else if (meta.pattern === 'dotted') {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 16; y < 128; y += 32) {
      for (let x = 16; x < 128; x += 32) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return finalizeTexture(canvas, true, 3, 3);
}

export function createMaterialKit(): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const track = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const limestone = createAshlarTextures(101, '#cbbda4', '#8f816b', 6, 3, 2, 1);
  const darkStone = createAshlarTextures(202, '#9a9080', '#635b4e', 5, 2, 2, 1);
  const paving = createMarblePavingTextures(303, 7);
  const roof = createTerracottaTextures(404, 6, 2);

  [
    limestone.map,
    limestone.roughnessMap,
    limestone.bumpMap,
    darkStone.map,
    darkStone.roughnessMap,
    darkStone.bumpMap,
    paving.map,
    paving.roughnessMap,
    paving.bumpMap,
    roof.map,
    roof.bumpMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  const kit: MaterialKit = {
    limestoneWall: trackMat(
      new THREE.MeshStandardMaterial({
        map: limestone.map,
        roughnessMap: limestone.roughnessMap,
        bumpMap: limestone.bumpMap,
        bumpScale: 0.04,
        roughness: 0.88,
        metalness: 0.0,
      })
    ),
    limestoneDark: trackMat(
      new THREE.MeshStandardMaterial({
        map: darkStone.map,
        roughnessMap: darkStone.roughnessMap,
        bumpMap: darkStone.bumpMap,
        bumpScale: 0.06,
        roughness: 0.92,
        metalness: 0.0,
      })
    ),
    agoraMarblePaving: trackMat(
      new THREE.MeshStandardMaterial({
        map: paving.map,
        roughnessMap: paving.roughnessMap,
        bumpMap: paving.bumpMap,
        bumpScale: 0.02,
        roughness: 0.62,
        metalness: 0.02,
      })
    ),
    agoraMarbleColumn: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ded6c8',
        roughness: 0.56,
        metalness: 0.02,
      })
    ),
    polychromeAccentMarble: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b88f80', // subtle rose-red Carian-style marble interpretation (E04 pending full text)
        roughness: 0.48,
        metalness: 0.03,
      })
    ),
    plasterWarm: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dfd3bc',
        roughness: 0.9,
        metalness: 0.0,
      })
    ),
    plasterOchre: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ccb089',
        roughness: 0.9,
        metalness: 0.0,
      })
    ),
    terracottaRoof: trackMat(
      new THREE.MeshStandardMaterial({
        map: roof.map,
        bumpMap: roof.bumpMap,
        bumpScale: 0.05,
        roughness: 0.86,
        metalness: 0.0,
      })
    ),
    timberDark: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#5a412d',
        roughness: 0.86,
        metalness: 0.0,
      })
    ),
    stoneRoad: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a89e8c',
        roughness: 0.92,
        metalness: 0.0,
      })
    ),
    theatreStone: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d2cabd',
        roughness: 0.78,
        metalness: 0.0,
      })
    ),
    quayStone: trackMat(
      new THREE.MeshStandardMaterial({
        map: darkStone.map,
        bumpMap: darkStone.bumpMap,
        bumpScale: 0.06,
        color: '#b5aa98',
        roughness: 0.82,
        metalness: 0.0,
      })
    ),
    foliageCanopy: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#4c633b',
        roughness: 0.95,
        metalness: 0.0,
      })
    ),
    foliageTrunk: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#594738',
        roughness: 0.95,
        metalness: 0.0,
      })
    ),
    evidenceWire: trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        wireframe: true,
        transparent: true,
        opacity: 0.75,
      })
    ),
    confidenceMaterials: {
      A: trackMat(new THREE.MeshStandardMaterial({ map: confTexA, roughness: 0.7 })),
      B: trackMat(new THREE.MeshStandardMaterial({ map: confTexB, roughness: 0.7 })),
      C: trackMat(new THREE.MeshStandardMaterial({ map: confTexC, roughness: 0.7 })),
      D: trackMat(new THREE.MeshStandardMaterial({ map: confTexD, roughness: 0.7 })),
      null: trackMat(new THREE.MeshStandardMaterial({ map: confTexN, roughness: 0.7 })),
    },
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };

  return kit;
}

export function pickConfidenceMaterial(kit: MaterialKit, c: Confidence): THREE.MeshStandardMaterial {
  return kit.confidenceMaterials[c ?? 'null'];
}
