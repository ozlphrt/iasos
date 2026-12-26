import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';

/**
 * Visual Overhaul Pass 1 — Multi-Octave fBM Procedural PBR Material Library.
 * Cached once at startup (zero per-frame generation):
 *   - True tileable 2D value noise / fBM for realistic stone grain, marble veins & plaster
 *   - Sobel tangent-space normal maps (linear NoColorSpace)
 *   - Physically varied roughness maps (sRGB albedos / linear roughness)
 *   - Domestic multi-story shuttered-window facade textures
 *   - Alpha-masked olive leaf sprig foliage texture
 */

export interface MaterialKit {
  limestoneWall: THREE.MeshStandardMaterial;
  limestoneDark: THREE.MeshStandardMaterial;
  limestoneTrim: THREE.MeshStandardMaterial;
  agoraMarblePaving: THREE.MeshStandardMaterial;
  agoraMarbleColumn: THREE.MeshStandardMaterial;
  polychromeAccentMarble: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterOchre: THREE.MeshStandardMaterial;
  domesticFacadeWarm: THREE.MeshStandardMaterial;
  domesticFacadeOchre: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  timberDark: THREE.MeshStandardMaterial;
  darkRecess: THREE.MeshStandardMaterial;
  bronzeHardware: THREE.MeshStandardMaterial;
  linenCanopy: THREE.MeshStandardMaterial;
  stoneRoad: THREE.MeshStandardMaterial;
  interpretivePath: THREE.MeshStandardMaterial;
  mosaicFloor: THREE.MeshStandardMaterial;
  theatreStone: THREE.MeshStandardMaterial;
  quayStone: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
  foliageOliveSprite: THREE.MeshStandardMaterial;
  foliageCypress: THREE.MeshStandardMaterial;
  foliageTrunk: THREE.MeshStandardMaterial;
  contactAo: THREE.MeshBasicMaterial;
  evidenceWire: THREE.MeshBasicMaterial;
  confidenceMaterials: Record<'A' | 'B' | 'C' | 'D' | 'null', THREE.MeshStandardMaterial>;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Fast tileable 2D value noise over period `per`. */
function tileNoise(x: number, y: number, per: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % per) + per) % per;
  const x1 = (x0 + 1) % per;
  const y0 = ((iy % per) + per) % per;
  const y1 = (y0 + 1) % per;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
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
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.6): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const dst = oCtx.createImageData(w, h);

  const sample = (x: number, y: number) =>
    src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const dz = 1.0 / strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
      const idx = (y * w + x) * 4;
      dst.data[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 1] = Math.round(((dy * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      dst.data[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  return outCanvas;
}

/** Rich weathered Carian ashlar limestone with porous fBM stone grain & vertical grime. */
function createAshlarKit(
  seed: number,
  baseHex: string,
  mortarHex: string,
  rows: number,
  cols: number,
  repeatX: number,
  repeatY: number
) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const baseCol = new THREE.Color(baseHex);
  const mortCol = new THREE.Color(mortarHex);
  const rh = size / rows;
  const cw = size / cols;

  // Per-block tint variation
  const blockTint: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const arr: number[] = [];
    for (let c = 0; c <= cols + 1; c++) {
      arr.push((rand() - 0.5) * 0.16);
    }
    blockTint.push(arr);
  }

  for (let y = 0; y < size; y++) {
    const rIdx = Math.min(rows - 1, Math.floor(y / rh));
    const ly = y - rIdx * rh;
    const offset = rIdx % 2 === 1 ? cw * 0.5 : 0;

    for (let x = 0; x < size; x++) {
      const shiftedX = (x + offset) % size;
      const cIdx = Math.min(cols - 1, Math.floor(shiftedX / cw));
      const lx = shiftedX - cIdx * cw;

      const u = x / size;
      const v = y / size;
      const grain = fbmTile(u, v, 8, seed, 4);
      const streak = fbmTile(u * 2, v * 0.5, 6, seed + 17, 3);

      const edgeDist = Math.min(lx, cw - lx, ly, rh - ly);
      const isMortar = edgeDist < 3.2;
      const bevel = Math.min(1, Math.max(0, (edgeDist - 3.2) / 5.5));

      const idx = (y * size + x) * 4;
      if (isMortar) {
        const m = 0.8 + grain * 0.3;
        imgA.data[idx] = Math.round(mortCol.r * 255 * m);
        imgA.data[idx + 1] = Math.round(mortCol.g * 255 * m);
        imgA.data[idx + 2] = Math.round(mortCol.b * 255 * m);
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 242;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.round(28 + grain * 25);
        imgH.data[idx + 3] = 255;
      } else {
        const tint = blockTint[rIdx][cIdx];
        // Subtle grime darkening near top/bottom joint
        const jointAo = 0.86 + 0.14 * bevel;
        const lum = (0.86 + grain * 0.24 - (streak > 0.62 ? (streak - 0.62) * 0.35 : 0) + tint) * jointAo;
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(baseCol.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseCol.g * 255 * lum * 0.99)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseCol.b * 255 * lum * 0.97)));
        imgA.data[idx + 3] = 255;

        const rv = Math.min(248, Math.max(175, Math.round(205 + (0.5 - grain) * 48)));
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
        imgR.data[idx + 3] = 255;

        const hv = Math.min(255, Math.round(115 + bevel * 92 + grain * 44));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);

  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    roughnessMap: finalizeTexture(cRough, false, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.2), false, repeatX, repeatY),
  };
}

/** Multi-octave turbulent marble slab paving with warm ivory, grey & rose Iassense veining. */
function createMarblePavingKit(seed: number, repeat = 9) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const tiles = 4;
  const s = size / tiles;
  const palette = [
    new THREE.Color('#ded6c7'),
    new THREE.Color('#d2c7b7'),
    new THREE.Color('#c8bdb1'),
    new THREE.Color('#dac9be'),
    new THREE.Color('#cdc4b7'),
  ];
  const cellCol = Array.from({ length: tiles * tiles }, () => palette[Math.floor(rand() * palette.length)]);
  const cellOff = Array.from({ length: tiles * tiles }, () => rand() * 10);

  for (let y = 0; y < size; y++) {
    const r = Math.floor(y / s);
    const ly = y - r * s;
    for (let x = 0; x < size; x++) {
      const c = Math.floor(x / s);
      const lx = x - c * s;
      const edge = Math.min(lx, s - lx, ly, s - ly);
      const idx = (y * size + x) * 4;

      if (edge < 2.2) {
        imgA.data[idx] = 112; imgA.data[idx + 1] = 104; imgA.data[idx + 2] = 92; imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 235; imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 35; imgH.data[idx + 3] = 255;
      } else {
        const base = cellCol[r * tiles + c];
        const u = x / size;
        const v = y / size;
        const n = fbmTile(u, v, 6, seed + (r * 4 + c) * 7, 4);
        const veinWave = Math.sin((u * 9 + v * 5 + cellOff[r * tiles + c]) + n * 5.2);
        const vein = Math.pow(Math.max(0, 1 - Math.abs(veinWave) * 5.5), 2);
        const bev = Math.min(1, (edge - 2.2) / 4.0);
        const ao = 0.88 + 0.12 * bev;

        const rCh = (base.r * 255 * (0.94 + n * 0.12) - vein * 44) * ao;
        const gCh = (base.g * 255 * (0.94 + n * 0.12) - vein * 58) * ao;
        const bCh = (base.b * 255 * (0.94 + n * 0.12) - vein * 52) * ao;
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(rCh)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(gCh)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(bCh)));
        imgA.data[idx + 3] = 255;

        // Foot-worn satin polish reflecting sky IBL cleanly
        const rv = Math.round(78 + n * 62 + (1 - bev) * 40);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(220, rv);
        imgR.data[idx + 3] = 255;

        const hv = Math.round(145 + bev * 78 + n * 24);
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;
      }
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);

  return {
    map: finalizeTexture(cAlb, true, repeat, repeat),
    roughnessMap: finalizeTexture(cRough, false, repeat, repeat),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 2.2), false, repeat, repeat),
  };
}

/** Multi-octave veined rose-red accent marble (marmor Iassense artistic interpretation, C). */
function createPolychromeMarbleKit(seed: number) {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = fbmTile(u, v, 5, seed, 4);
      const band = Math.sin((u * 6 + v * 4) * Math.PI + n * 6.5);
      const streak = Math.pow(Math.max(0, band), 4);
      const idx = (y * size + x) * 4;
      imgA.data[idx] = Math.round(172 + n * 24 + streak * 55);
      imgA.data[idx + 1] = Math.round(112 + n * 20 + streak * 95);
      imgA.data[idx + 2] = Math.round(98 + n * 18 + streak * 95);
      imgA.data[idx + 3] = 255;
      const rv = Math.round(72 + (1 - streak) * 58);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 2, 1),
    roughnessMap: finalizeTexture(cRough, false, 2, 1),
  };
}

/** 20-flute vertical marble column shaft normal & drum joints. */
function createFlutedColumnKit() {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const flutes = 20;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isDrum = y === 64 || y === 128 || y === 192;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fPhase = (u * flutes) % 1;
      const arris = Math.abs(fPhase - 0.5) * 2; // 0 in trough, 1 at ridge
      const fluteH = Math.pow(arris, 1.45);
      const grain = fbmTile(u, v, 8, 99, 3);
      const idx = (y * size + x) * 4;

      const shade = isDrum ? 0.65 : 0.84 + fluteH * 0.14 + (grain - 0.5) * 0.08;
      imgA.data[idx] = Math.min(255, Math.round(226 * shade));
      imgA.data[idx + 1] = Math.min(255, Math.round(218 * shade));
      imgA.data[idx + 2] = Math.min(255, Math.round(202 * shade));
      imgA.data[idx + 3] = 255;

      const hv = isDrum ? 25 : Math.round(35 + fluteH * 200);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.8), false, 1, 1),
  };
}

/** Weathered imbrex & tegula Mediterranean terracotta roof tiles. */
function createTerracottaKit(seed: number, repeatX = 6, repeatY = 2) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  const cols = 10;
  const rows = 6;
  const w = size / cols;
  const h = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const shade = (rand() - 0.5) * 34;
      const cr = Math.min(255, Math.max(0, 174 + shade));
      const cg = Math.min(255, Math.max(0, 88 + shade * 0.58));
      const cb = Math.min(255, Math.max(0, 54 + shade * 0.38));
      ctxA.fillStyle = `rgb(${Math.round(cr)},${Math.round(cg)},${Math.round(cb)})`;
      ctxA.fillRect(i * w, r * h, w, h);

      // Curved cover tile (imbrex) ridge
      const hg = ctxH.createLinearGradient(i * w, 0, (i + 1) * w, 0);
      hg.addColorStop(0.0, '#2c2c2c');
      hg.addColorStop(0.28, '#f0f0f0');
      hg.addColorStop(0.56, '#2c2c2c');
      hg.addColorStop(1.0, '#858585');
      ctxH.fillStyle = hg;
      ctxH.fillRect(i * w, r * h, w, h);

      // Dark horizontal tile lap shadow
      ctxA.fillStyle = 'rgba(30, 14, 8, 0.34)';
      ctxA.fillRect(i * w, r * h, w, 5);
      ctxH.fillStyle = '#181818';
      ctxH.fillRect(i * w, r * h, w, 5);

      ctxA.fillStyle = 'rgba(36, 16, 8, 0.22)';
      ctxA.fillRect(i * w, r * h, 3, h);
    }
  }
  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.6), false, repeatX, repeatY),
  };
}

/** Multi-story Mediterranean domestic plaster facade with stone plinth & shuttered windows. */
function createDomesticFacadeKit(seed: number, plasterHex: string) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  ctxA.fillStyle = plasterHex;
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#b8b8b8';
  ctxH.fillRect(0, 0, size, size);

  // Troweled plaster subtle mottling
  for (let i = 0; i < 650; i++) {
    ctxA.fillStyle = rand() > 0.5 ? 'rgba(255,248,232,0.06)' : 'rgba(80,62,42,0.06)';
    ctxA.fillRect(rand() * size, rand() * size, 6 + rand() * 18, 4 + rand() * 12);
  }

  // Stone foundation plinth at bottom
  ctxA.fillStyle = '#8b7e6b';
  ctxA.fillRect(0, size - 48, size, 48);
  ctxH.fillStyle = '#d8d8d8';
  ctxH.fillRect(0, size - 48, size, 48);

  // Two dark shuttered recessed windows
  for (const wx of [54, 158]) {
    ctxA.fillStyle = '#2d241d';
    ctxA.fillRect(wx, 58, 44, 52);
    ctxH.fillStyle = '#282828';
    ctxH.fillRect(wx, 58, 44, 52);
    // Stone lintel & sill
    ctxA.fillStyle = '#cfc3ae';
    ctxA.fillRect(wx - 4, 52, 52, 6);
    ctxA.fillRect(wx - 4, 110, 52, 5);
    // Warm timber shutters
    ctxA.fillStyle = '#6c4d32';
    ctxA.fillRect(wx - 10, 58, 10, 52);
    ctxA.fillRect(wx + 44, 58, 10, 52);
  }

  // Ground doorway
  ctxA.fillStyle = '#382a20';
  ctxA.fillRect(108, size - 78, 40, 78);
  ctxH.fillStyle = '#202020';
  ctxH.fillRect(108, size - 78, 40, 78);
  ctxA.fillStyle = '#d2c5af';
  ctxA.fillRect(102, size - 84, 52, 7);

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.4), false, 1, 1),
  };
}

/** Procedural alpha-masked Mediterranean olive leaf sprig cluster (Alpha masking technique). */
function createOliveSprigTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = createSeededRandom(444);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 165; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.65) * 102;
    const lx = 128 + Math.cos(angle) * rad;
    const ly = 128 + Math.sin(angle) * rad;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rand() * Math.PI * 2);
    const tone = rand();
    ctx.fillStyle =
      tone < 0.35
        ? '#586e44'
        : tone < 0.7
          ? '#6f8557'
          : '#445736'; // authentic dusty silver-olive palette
    ctx.beginPath();
    ctx.ellipse(0, 0, 14 + rand() * 8, 5 + rand() * 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createTimberKit(seed: number) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);
  for (let y = 0; y < size; y += 2) {
    const v = (Math.sin(y * 0.24) + (rand() - 0.5)) * 14;
    ctxA.fillStyle = `rgb(${Math.round(92 + v)},${Math.round(64 + v * 0.7)},${Math.round(42 + v * 0.5)})`;
    ctxA.fillRect(0, y, size, 2);
    const hv = Math.round(135 + v * 2.5);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(0, y, size, 2);
  }
  return {
    map: finalizeTexture(cAlb, true, 2, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 2.0), false, 2, 1),
  };
}

function createMosaicFloorKit() {
  const size = 512;
  const rand = createSeededRandom(808);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  ctx.fillStyle = '#ddd4c1';
  ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#c8c8c8';
  ctxH.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#33302c'; ctx.lineWidth = 22; ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 10; ctx.strokeRect(48, 48, size - 96, size - 96);
  ctx.strokeStyle = '#c89b54'; ctx.lineWidth = 6; ctx.strokeRect(64, 64, size - 128, size - 128);

  const mid = size / 2;
  ctx.beginPath(); ctx.arc(mid, mid, 128, 0, Math.PI * 2); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 12; ctx.stroke();
  ctx.beginPath(); ctx.arc(mid, mid, 108, 0, Math.PI * 2); ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 8; ctx.stroke();
  for (let p = 0; p < 12; p++) {
    ctx.save(); ctx.translate(mid, mid); ctx.rotate((p / 12) * Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(22, -46); ctx.lineTo(0, -96); ctx.lineTo(-22, -46); ctx.closePath();
    ctx.fillStyle = p % 3 === 0 ? '#33302c' : p % 3 === 1 ? '#a85d3d' : '#c89b54';
    ctx.fill(); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(mid, mid, 24, 0, Math.PI * 2); ctx.fillStyle = '#ddd4c1'; ctx.fill(); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 5; ctx.stroke();

  const step = 8;
  ctx.strokeStyle = 'rgba(70,62,52,0.14)'; ctx.lineWidth = 1;
  ctxH.strokeStyle = '#606060'; ctxH.lineWidth = 1;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
    ctxH.beginPath(); ctxH.moveTo(g, 0); ctxH.lineTo(g, size); ctxH.stroke();
    ctxH.beginPath(); ctxH.moveTo(0, g); ctxH.lineTo(size, g); ctxH.stroke();
  }
  for (let k = 0; k < 500; k++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.08)' : 'rgba(40,32,24,0.07)';
    ctx.fillRect(Math.floor(rand() * (size / step)) * step, Math.floor(rand() * (size / step)) * step, step, step);
  }
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.8), false, 1, 1),
  };
}

function createContactAoTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(18, 15, 10, 0.50)');
  g.addColorStop(0.55, 'rgba(18, 15, 10, 0.18)');
  g.addColorStop(1.0, 'rgba(18, 15, 10, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createConfidenceTexture(code: 'A' | 'B' | 'C' | 'D' | 'null'): THREE.CanvasTexture {
  const meta = getConfidenceMeta(code === 'null' ? null : code);
  const [canvas, ctx] = makeCanvas(128);
  ctx.fillStyle = meta.color;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 6;
  if (meta.pattern === 'stripe-light') {
    for (let x = -128; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'stripe-diagonal') {
    for (let x = -128; x < 256; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'crosshatch') {
    for (let x = -128; x < 256; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 128, 0); ctx.lineTo(x, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'dotted') {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 16; y < 128; y += 32) for (let x = 16; x < 128; x += 32) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
  }
  return finalizeTexture(canvas, true, 3, 3);
}

export function createMaterialKit(): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };

  const limestone = createAshlarKit(101, '#d3c4aa', '#8b7b64', 6, 3, 3, 1.5);
  const darkStone = createAshlarKit(202, '#9c9180', '#585045', 5, 2, 3, 1);
  const paving = createMarblePavingKit(303, 9);
  const polyMarble = createPolychromeMarbleKit(333);
  const fluted = createFlutedColumnKit();
  const roof = createTerracottaKit(404, 6, 2);
  const domWarm = createDomesticFacadeKit(611, '#dfd2ba');
  const domOchre = createDomesticFacadeKit(622, '#cfa97b');
  const timber = createTimberKit(505);
  const mosaic = createMosaicFloorKit();
  const oliveSprite = track(createOliveSprigTexture());
  const aoTex = track(createContactAoTexture());

  [
    limestone.map, limestone.roughnessMap, limestone.normalMap,
    darkStone.map, darkStone.roughnessMap, darkStone.normalMap,
    paving.map, paving.roughnessMap, paving.normalMap,
    polyMarble.map, polyMarble.roughnessMap,
    fluted.map, fluted.normalMap,
    roof.map, roof.normalMap,
    domWarm.map, domWarm.normalMap,
    domOchre.map, domOchre.normalMap,
    timber.map, timber.normalMap,
    mosaic.map, mosaic.normalMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  return {
    limestoneWall: trackMat(new THREE.MeshStandardMaterial({
      map: limestone.map, roughnessMap: limestone.roughnessMap, normalMap: limestone.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05), roughness: 0.9, metalness: 0.0,
    })),
    limestoneDark: trackMat(new THREE.MeshStandardMaterial({
      map: darkStone.map, roughnessMap: darkStone.roughnessMap, normalMap: darkStone.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92, metalness: 0.0,
    })),
    limestoneTrim: trackMat(new THREE.MeshStandardMaterial({
      color: '#e1d7c5', roughness: 0.68, metalness: 0.01,
    })),
    agoraMarblePaving: trackMat(new THREE.MeshStandardMaterial({
      map: paving.map, roughnessMap: paving.roughnessMap, normalMap: paving.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.72, metalness: 0.01, envMapIntensity: 0.55,
    })),
    agoraMarbleColumn: trackMat(new THREE.MeshStandardMaterial({
      map: fluted.map, normalMap: fluted.normalMap, normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.56, metalness: 0.02, envMapIntensity: 0.85,
    })),
    polychromeAccentMarble: trackMat(new THREE.MeshStandardMaterial({
      map: polyMarble.map, roughnessMap: polyMarble.roughnessMap,
      roughness: 0.62, metalness: 0.02, envMapIntensity: 0.65,
    })),
    plasterWarm: trackMat(new THREE.MeshStandardMaterial({ color: '#dfd3bc', roughness: 0.92, metalness: 0.0 })),
    plasterOchre: trackMat(new THREE.MeshStandardMaterial({ color: '#caa87b', roughness: 0.91, metalness: 0.0 })),
    domesticFacadeWarm: trackMat(new THREE.MeshStandardMaterial({
      map: domWarm.map, normalMap: domWarm.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.9,
    })),
    domesticFacadeOchre: trackMat(new THREE.MeshStandardMaterial({
      map: domOchre.map, normalMap: domOchre.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.9,
    })),
    terracottaRoof: trackMat(new THREE.MeshStandardMaterial({
      map: roof.map, normalMap: roof.normalMap, normalScale: new THREE.Vector2(1.3, 1.3),
      roughness: 0.84, metalness: 0.0,
    })),
    timberDark: trackMat(new THREE.MeshStandardMaterial({
      map: timber.map, normalMap: timber.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.82, metalness: 0.0,
    })),
    darkRecess: trackMat(new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 0.98, metalness: 0.0 })),
    bronzeHardware: trackMat(new THREE.MeshStandardMaterial({ color: '#8a6b36', roughness: 0.3, metalness: 0.88 })),
    linenCanopy: trackMat(new THREE.MeshStandardMaterial({ color: '#e6dcc6', roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide })),
    stoneRoad: trackMat(new THREE.MeshStandardMaterial({
      map: darkStone.map, normalMap: darkStone.normalMap, normalScale: new THREE.Vector2(0.65, 0.65),
      color: '#c2b8a5', roughness: 0.9, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    interpretivePath: trackMat(new THREE.MeshStandardMaterial({
      color: '#cbbe9f', roughness: 0.95, metalness: 0.0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    mosaicFloor: trackMat(new THREE.MeshStandardMaterial({
      map: mosaic.map, normalMap: mosaic.normalMap, normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.58, metalness: 0.01, envMapIntensity: 0.7,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })),
    theatreStone: trackMat(new THREE.MeshStandardMaterial({ color: '#d6cebf', roughness: 0.76, metalness: 0.0 })),
    quayStone: trackMat(new THREE.MeshStandardMaterial({
      map: darkStone.map, normalMap: darkStone.normalMap, normalScale: new THREE.Vector2(1.05, 1.05),
      color: '#b6aa97', roughness: 0.82, metalness: 0.0,
    })),
    foliageCanopy: trackMat(new THREE.MeshStandardMaterial({ color: '#536841', roughness: 0.94, metalness: 0.0 })),
    foliageOliveSprite: trackMat(new THREE.MeshStandardMaterial({
      map: oliveSprite, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0,
    })),
    foliageCypress: trackMat(new THREE.MeshStandardMaterial({ color: '#334a2d', roughness: 0.94, metalness: 0.0 })),
    foliageTrunk: trackMat(new THREE.MeshStandardMaterial({ color: '#5c4837', roughness: 0.95, metalness: 0.0 })),
    contactAo: trackMat(new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })),
    evidenceWire: trackMat(new THREE.MeshBasicMaterial({ color: '#f59e0b', wireframe: true, transparent: true, opacity: 0.78 })),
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
}

export function pickConfidenceMaterial(kit: MaterialKit, c: Confidence): THREE.MeshStandardMaterial {
  return kit.confidenceMaterials[c ?? 'null'];
}
