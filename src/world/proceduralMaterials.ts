import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';

/**
 * M3 Art-Quality Deterministic Procedural PBR Material Library for Iasos ~150 CE.
 * Applies Core techniques from docs/IASOS_VISUAL_DIRECTION.md:
 *   - Beveling / mortar relief via Sobel tangent-space normal maps (linear)
 *   - Procedural noise & textures (512px cached once, never rebuilt per frame)
 *   - Roughness maps distinguishing satin marble, matte limestone, cedar & clay
 *   - Proper color spaces: albedo sRGB, normal/roughness linear (NoColorSpace)
 *   - Subtle contact-AO decal material for grounding column bases & thresholds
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
  terracottaRoof: THREE.MeshStandardMaterial;
  timberDark: THREE.MeshStandardMaterial;
  bronzeHardware: THREE.MeshStandardMaterial;
  linenCanopy: THREE.MeshStandardMaterial;
  stoneRoad: THREE.MeshStandardMaterial;
  interpretivePath: THREE.MeshStandardMaterial;
  mosaicFloor: THREE.MeshStandardMaterial;
  theatreStone: THREE.MeshStandardMaterial;
  quayStone: THREE.MeshStandardMaterial;
  terrainDetail: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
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

/** Converts a grayscale height canvas into a proper OpenGL tangent-space Normal Map canvas. */
function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.6): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const dst = oCtx.createImageData(w, h);

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 3x3 Sobel filter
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

  ctxA.fillStyle = mortarHex;
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#ebebeb';
  ctxR.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#181818';
  ctxH.fillRect(0, 0, size, size);

  const baseCol = new THREE.Color(baseHex);
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset;
      const y = r * rh;
      const bc = baseCol
        .clone()
        .offsetHSL((rand() - 0.5) * 0.015, (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.09);

      // Slight beveled block edge inside heightmap
      ctxH.fillStyle = '#a0a0a0';
      ctxH.fillRect(x + 2, y + 2, cw - 4, rh - 4);
      const bv = Math.floor(205 + rand() * 35);
      ctxH.fillStyle = `rgb(${bv},${bv},${bv})`;
      ctxH.fillRect(x + 5, y + 5, cw - 10, rh - 10);

      ctxA.fillStyle = `#${bc.getHexString()}`;
      ctxA.fillRect(x + 3, y + 3, cw - 6, rh - 6);

      const rough = Math.floor(178 + rand() * 52);
      ctxR.fillStyle = `rgb(${rough},${rough},${rough})`;
      ctxR.fillRect(x + 3, y + 3, cw - 6, rh - 6);

      // Tooling chisels & subtle weathering streaks
      for (let k = 0; k < 34; k++) {
        const px = x + 6 + rand() * (cw - 12);
        const py = y + 6 + rand() * (rh - 12);
        ctxA.fillStyle = rand() > 0.5 ? 'rgba(65,52,38,0.08)' : 'rgba(255,248,232,0.06)';
        ctxA.fillRect(px, py, 2 + rand() * 8, 1 + rand() * 4);
        ctxH.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
        ctxH.fillRect(px, py, 2 + rand() * 5, 2 + rand() * 3);
      }
    }
  }

  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    roughnessMap: finalizeTexture(cRough, false, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 2.8), false, repeatX, repeatY),
  };
}

function createMarblePavingKit(seed: number, repeat = 8) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  ctxA.fillStyle = '#8b8071';
  ctxA.fillRect(0, 0, size, size);
  ctxR.fillStyle = '#dcdcdc';
  ctxR.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#202020';
  ctxH.fillRect(0, 0, size, size);

  const tiles = 4;
  const s = size / tiles;
  // Subtle warm ivory, pale grey & marmor Iassense rose-toned accents (C - E04 pending full text)
  const palette = ['#ddd5c7', '#d2c7b6', '#cbbfb2', '#d7c8bd', '#c7bdb2', '#d4c3b8'];

  for (let r = 0; r < tiles; r++) {
    for (let c = 0; c < tiles; c++) {
      ctxA.fillStyle = palette[Math.floor(rand() * palette.length)];
      ctxA.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);

      ctxH.fillStyle = '#b4b4b4';
      ctxH.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);
      ctxH.fillStyle = '#e8e8e8';
      ctxH.fillRect(c * s + 5, r * s + 5, s - 10, s - 10);

      // Gentle veined stone figure
      for (let v = 0; v < 2; v++) {
        ctxA.strokeStyle = v === 0 ? 'rgba(130, 112, 102, 0.22)' : 'rgba(165, 118, 108, 0.14)';
        ctxA.lineWidth = 1.6;
        ctxA.beginPath();
        ctxA.moveTo(c * s + 4, r * s + rand() * s);
        ctxA.bezierCurveTo(
          c * s + s * 0.3,
          r * s + rand() * s,
          c * s + s * 0.7,
          r * s + rand() * s,
          c * s + s - 4,
          r * s + rand() * s
        );
        ctxA.stroke();
      }

      const rv = Math.floor(108 + rand() * 52); // foot-worn satin marble
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(c * s + 2, r * s + 2, s - 4, s - 4);
    }
  }

  return {
    map: finalizeTexture(cAlb, true, repeat, repeat),
    roughnessMap: finalizeTexture(cRough, false, repeat, repeat),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 2.0), false, repeat, repeat),
  };
}

/** 20-flute vertical marble column normal & subtle drum joint albedo. */
function createFlutedColumnKit() {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  ctxA.fillStyle = '#dfd7c8';
  ctxA.fillRect(0, 0, size, size);

  const flutes = 20;
  const fw = size / flutes;
  for (let i = 0; i < flutes; i++) {
    const g = ctxH.createLinearGradient(i * fw, 0, (i + 1) * fw, 0);
    g.addColorStop(0.0, '#f2f2f2'); // sharp arris
    g.addColorStop(0.14, '#707070');
    g.addColorStop(0.5, '#383838'); // deep flute channel
    g.addColorStop(0.86, '#707070');
    g.addColorStop(1.0, '#f2f2f2');
    ctxH.fillStyle = g;
    ctxH.fillRect(i * fw, 0, fw, size);

    ctxA.fillStyle = 'rgba(120,108,92,0.09)';
    ctxA.fillRect(i * fw + fw * 0.35, 0, fw * 0.3, size);
  }

  // Subtle horizontal column drum seams
  for (const dy of [64, 128, 192]) {
    ctxA.fillStyle = 'rgba(92,80,68,0.22)';
    ctxA.fillRect(0, dy, size, 2);
    ctxH.fillStyle = '#202020';
    ctxH.fillRect(0, dy, size, 2);
  }

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.2), false, 1, 1),
  };
}

function createTerracottaKit(seed: number, repeatX = 8, repeatY = 2) {
  const size = 512;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  const cols = 10;
  const w = size / cols;
  for (let i = 0; i < cols; i++) {
    const shade = (rand() - 0.5) * 26;
    const r = Math.min(255, Math.max(0, 174 + shade));
    const g = Math.min(255, Math.max(0, 91 + shade * 0.6));
    const b = Math.min(255, Math.max(0, 58 + shade * 0.4));
    ctxA.fillStyle = `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
    ctxA.fillRect(i * w, 0, w, size);

    // Imbrex curved cover ridge highlight + shadow valley
    const hg = ctxH.createLinearGradient(i * w, 0, (i + 1) * w, 0);
    hg.addColorStop(0.0, '#383838');
    hg.addColorStop(0.28, '#e8e8e8');
    hg.addColorStop(0.56, '#383838');
    hg.addColorStop(1.0, '#787878');
    ctxH.fillStyle = hg;
    ctxH.fillRect(i * w, 0, w, size);

    ctxA.fillStyle = 'rgba(42,18,8,0.28)';
    ctxA.fillRect(i * w, 0, 4, size);

    // Tegula horizontal overlap lines
    for (let y = 0; y < size; y += 85) {
      ctxA.fillStyle = 'rgba(30,14,8,0.24)';
      ctxA.fillRect(i * w, y, w, 4);
      ctxH.fillStyle = '#242424';
      ctxH.fillRect(i * w, y, w, 5);
    }
  }

  return {
    map: finalizeTexture(cAlb, true, repeatX, repeatY),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 3.0), false, repeatX, repeatY),
  };
}

function createTimberKit(seed: number) {
  const size = 256;
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cHeight, ctxH] = makeCanvas(size);

  ctxA.fillStyle = '#5c412c';
  ctxA.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#909090';
  ctxH.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    const v = (Math.sin(y * 0.23) + (rand() - 0.5)) * 12;
    ctxA.fillStyle = `rgb(${Math.round(92 + v)},${Math.round(65 + v * 0.7)},${Math.round(44 + v * 0.5)})`;
    ctxA.fillRect(0, y, size, 2);
    const hv = Math.round(135 + v * 2.5);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(0, y, size, 2);
  }
  return {
    map: finalizeTexture(cAlb, true, 2, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cHeight, 1.8), false, 2, 1),
  };
}

/** Original procedurally synthesized Roman geometric tesserae mosaic (zero copied photos). */
function createMosaicFloorKit() {
  const size = 512;
  const rand = createSeededRandom(808);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  ctx.fillStyle = '#ddd4c1'; // pale ivory tesserae field
  ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#c8c8c8';
  ctxH.fillRect(0, 0, size, size);

  // Outer charcoal meander-style framing band
  ctx.strokeStyle = '#33302c';
  ctx.lineWidth = 22;
  ctx.strokeRect(24, 24, size - 48, size - 48);

  // Inner terracotta-ochre double border
  ctx.strokeStyle = '#a85d3d';
  ctx.lineWidth = 10;
  ctx.strokeRect(48, 48, size - 96, size - 96);
  ctx.strokeStyle = '#c89b54';
  ctx.lineWidth = 6;
  ctx.strokeRect(64, 64, size - 128, size - 128);

  // Subtle geometric diamond grid in corners
  ctx.strokeStyle = '#47423b';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const cx = i % 2 === 0 ? 116 : size - 116;
    const cy = i < 2 ? 116 : size - 116;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.lineTo(cx + 30, cy);
    ctx.lineTo(cx, cy + 30);
    ctx.lineTo(cx - 30, cy);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#a85d3d' : '#3d5a5c';
    ctx.fill();
    ctx.stroke();
  }

  // Central compass rosette medallion
  const mid = size / 2;
  ctx.beginPath();
  ctx.arc(mid, mid, 128, 0, Math.PI * 2);
  ctx.strokeStyle = '#33302c';
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mid, mid, 108, 0, Math.PI * 2);
  ctx.strokeStyle = '#a85d3d';
  ctx.lineWidth = 8;
  ctx.stroke();

  for (let p = 0; p < 12; p++) {
    const a = (p / 12) * Math.PI * 2;
    ctx.save();
    ctx.translate(mid, mid);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(22, -46);
    ctx.lineTo(0, -96);
    ctx.lineTo(-22, -46);
    ctx.closePath();
    ctx.fillStyle = p % 3 === 0 ? '#33302c' : p % 3 === 1 ? '#a85d3d' : '#c89b54';
    ctx.fill();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(mid, mid, 24, 0, Math.PI * 2);
  ctx.fillStyle = '#ddd4c1';
  ctx.fill();
  ctx.strokeStyle = '#33302c';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Subtle individual tesserae grout grid overlay
  const step = 8;
  ctx.strokeStyle = 'rgba(70, 62, 52, 0.14)';
  ctx.lineWidth = 1;
  ctxH.strokeStyle = '#606060';
  ctxH.lineWidth = 1;
  for (let g = 0; g <= size; g += step) {
    ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(size, g); ctx.stroke();
    ctxH.beginPath(); ctxH.moveTo(g, 0); ctxH.lineTo(g, size); ctxH.stroke();
    ctxH.beginPath(); ctxH.moveTo(0, g); ctxH.lineTo(size, g); ctxH.stroke();
  }
  for (let k = 0; k < 600; k++) {
    const x = Math.floor(rand() * (size / step)) * step;
    const y = Math.floor(rand() * (size / step)) * step;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.08)' : 'rgba(40,32,24,0.07)';
    ctx.fillRect(x, y, step, step);
  }

  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.5), false, 1, 1),
  };
}

function createTerrainMicroNormal() {
  const size = 256;
  const rand = createSeededRandom(707);
  const [cH, ctx] = makeCanvas(size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    const v = Math.floor(85 + rand() * 85);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, r, r);
  }
  return finalizeTexture(heightToNormalCanvas(cH, 1.4), false, 36, 42);
}

function createContactAoTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(18, 16, 12, 0.42)');
  g.addColorStop(0.55, 'rgba(18, 16, 12, 0.16)');
  g.addColorStop(1.0, 'rgba(18, 16, 12, 0.0)');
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
    for (let x = -128; x < 256; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'stripe-diagonal') {
    for (let x = -128; x < 256; x += 20) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'crosshatch') {
    for (let x = -128; x < 256; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 128, 0); ctx.lineTo(x, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'dotted') {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 16; y < 128; y += 32) {
      for (let x = 16; x < 128; x += 32) {
        ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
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

  const limestone = createAshlarKit(101, '#cfc0a6', '#8d7d66', 6, 3, 3, 1.5);
  const darkStone = createAshlarKit(202, '#9a8f7e', '#5c5448', 5, 2, 3, 1);
  const paving = createMarblePavingKit(303, 9);
  const fluted = createFlutedColumnKit();
  const roof = createTerracottaKit(404, 10, 2.5);
  const timber = createTimberKit(505);
  const mosaic = createMosaicFloorKit();
  const terrainNormal = track(createTerrainMicroNormal());
  const aoTex = track(createContactAoTexture());

  [
    limestone.map,
    limestone.roughnessMap,
    limestone.normalMap,
    darkStone.map,
    darkStone.roughnessMap,
    darkStone.normalMap,
    paving.map,
    paving.roughnessMap,
    paving.normalMap,
    fluted.map,
    fluted.normalMap,
    roof.map,
    roof.normalMap,
    timber.map,
    timber.normalMap,
    mosaic.map,
    mosaic.normalMap,
  ].forEach(track);

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  return {
    limestoneWall: trackMat(
      new THREE.MeshStandardMaterial({
        map: limestone.map,
        roughnessMap: limestone.roughnessMap,
        normalMap: limestone.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.9,
        metalness: 0.0,
      })
    ),
    limestoneDark: trackMat(
      new THREE.MeshStandardMaterial({
        map: darkStone.map,
        roughnessMap: darkStone.roughnessMap,
        normalMap: darkStone.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughness: 0.92,
        metalness: 0.0,
      })
    ),
    limestoneTrim: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dfd5c3',
        roughness: 0.72,
        metalness: 0.01,
      })
    ),
    agoraMarblePaving: trackMat(
      new THREE.MeshStandardMaterial({
        map: paving.map,
        roughnessMap: paving.roughnessMap,
        normalMap: paving.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.58,
        metalness: 0.02,
      })
    ),
    agoraMarbleColumn: trackMat(
      new THREE.MeshStandardMaterial({
        map: fluted.map,
        normalMap: fluted.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.52,
        metalness: 0.02,
      })
    ),
    polychromeAccentMarble: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#b58474', // marmor Iassense rose-toned accent interpretation (C - E04 pending full text)
        roughness: 0.44,
        metalness: 0.03,
      })
    ),
    plasterWarm: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#dfd3bc',
        roughness: 0.91,
        metalness: 0.0,
      })
    ),
    plasterOchre: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9a87c',
        roughness: 0.9,
        metalness: 0.0,
      })
    ),
    terracottaRoof: trackMat(
      new THREE.MeshStandardMaterial({
        map: roof.map,
        normalMap: roof.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughness: 0.85,
        metalness: 0.0,
      })
    ),
    timberDark: trackMat(
      new THREE.MeshStandardMaterial({
        map: timber.map,
        normalMap: timber.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.84,
        metalness: 0.0,
      })
    ),
    bronzeHardware: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#7a5f32',
        roughness: 0.36,
        metalness: 0.85,
      })
    ),
    linenCanopy: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e5dcc8',
        roughness: 0.95,
        metalness: 0.0,
        side: THREE.DoubleSide,
      })
    ),
    stoneRoad: trackMat(
      new THREE.MeshStandardMaterial({
        map: darkStone.map,
        normalMap: darkStone.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: '#bfb5a2',
        roughness: 0.92,
        metalness: 0.0,
      })
    ),
    interpretivePath: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9bc9e',
        roughness: 0.95,
        metalness: 0.0,
      })
    ),
    mosaicFloor: trackMat(
      new THREE.MeshStandardMaterial({
        map: mosaic.map,
        normalMap: mosaic.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.58,
        metalness: 0.02,
      })
    ),
    theatreStone: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d4ccbe',
        roughness: 0.78,
        metalness: 0.0,
      })
    ),
    quayStone: trackMat(
      new THREE.MeshStandardMaterial({
        map: darkStone.map,
        normalMap: darkStone.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        color: '#b5aa98',
        roughness: 0.82,
        metalness: 0.0,
      })
    ),
    terrainDetail: trackMat(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        normalMap: terrainNormal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.94,
        metalness: 0.0,
      })
    ),
    foliageCanopy: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#536841',
        roughness: 0.94,
        metalness: 0.0,
      })
    ),
    foliageCypress: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#344c2e',
        roughness: 0.94,
        metalness: 0.0,
      })
    ),
    foliageTrunk: trackMat(
      new THREE.MeshStandardMaterial({
        color: '#5a4738',
        roughness: 0.95,
        metalness: 0.0,
      })
    ),
    contactAo: trackMat(
      new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        depthWrite: false,
      })
    ),
    evidenceWire: trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        wireframe: true,
        transparent: true,
        opacity: 0.78,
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
}

export function pickConfidenceMaterial(kit: MaterialKit, c: Confidence): THREE.MeshStandardMaterial {
  return kit.confidenceMaterials[c ?? 'null'];
}
