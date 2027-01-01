import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { AGORA_METRICS } from './agoraGeometry.ts';
import { BAKDAKHIN_METRICS } from './bakdakhinGeometry.ts';
import { BOULEUTERION_METRICS } from './bouleuterionGeometry.ts';
import { CIVIC_ROT_Y, civicLocalToWorld, rotatePointAround, VILLA_ROT_Y } from './civicTransform.ts';
import { DEFAULT_PROCEDURAL_RULES, getSeededHousePlacements } from './cityBlockouts.ts';
import { MOSAICS_HOUSE_METRICS } from './MosaicsHouseComplex.tsx';
import { SOUTH_AGORA_METRICS } from './SouthAgoraComplex.tsx';
import { THEATRE_METRICS } from './TheatreComplex.tsx';
import { sampleTerrainHeight } from './terrain.ts';

export type LabelMockupMode = '1' | '2' | '3' | '4' | '5' | 'ref' | null;

export interface DecalPlacement {
  pos: [number, number, number];
  /** Euler XYZ rotation in world space (or local when transformed by parent wrapper). */
  rot: [number, number, number];
  /** Width × height in meters along the decal plane. */
  size: [number, number];
  /** Primary short uppercase title rendered onto the stone/roof/paving. */
  title: string;
  /** Optional concise secondary line (era / typology). */
  subtitle?: string;
  /** Chapter ordinal shown on Option 4 (clearly marking it as a modern interpretive overlay). */
  indexCode: string;
  /** Light ink for dark stone/terracotta surfaces vs dark mineral ink for pale limestone/marble. */
  tone: 'dark-on-light' | 'light-on-dark';
  /** Human-readable surface description for documentation / comparison sheets. */
  surfaceLabel: string;
  /** Optional font weight override (e.g. '700' for bolder flight-path mockups). */
  fontWeight?: string;
  /** Optional same-color stroke width (px in canvas space) to thicken serif strokes. */
  strokeBoost?: number;
  /** Optional fill multiplier (1.0..1.5) to scale lettering up to fill the target surface. */
  fillScale?: number;
  /** Optional stone-grain alpha erosion multiplier (default 1.0; lower = more solid). */
  erosionStrength?: number;
}

export interface LandmarkDecalSpec {
  id: string;
  number: string;
  displayName: string;
  era: string;
  options: Record<'1' | '2' | '3' | '4' | '5', DecalPlacement>;
  /** Exact world camera poses [cx, cy, cz, tx, ty, tz] for comparable capture sheets. */
  eyeCam: [number, number, number, number, number, number];
  aerialCam: [number, number, number, number, number, number];
  /** Optional per-option camera override when an exterior/interior surface faces the opposite side. */
  refCam?: [number, number, number, number, number, number];
}

function getInitialMockupParams(): { mode: LabelMockupMode; landmarkId: string } {
  if (typeof window === 'undefined') return { mode: null, landmarkId: 'ch01-mausoleum' };
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('labelMockup');
  const mode: LabelMockupMode =
    raw === '1' || raw === '2' || raw === '3' || raw === '4' || raw === '5' || raw === 'ref'
      ? raw
      : null;
  const landmarkId = params.get('mockupLandmark') || 'ch01-mausoleum';
  return { mode, landmarkId };
}

/** Deterministic pseudo-random for stone/brushstroke alpha erosion grain. */
function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates a subtle, semi-transparent architectural decal texture with ZERO box, border,
 * background fill, or glow. Procedural alpha erosion breaks up strokes so underlying masonry,
 * terracotta ribs, or marble veins stay clearly visible through every letter.
 */
export function buildDecalTexture(mode: '1' | '2' | '3' | '4' | '5', spec: DecalPlacement): THREE.CanvasTexture {
  // R14: Exact 1:1 canvas-to-plane aspect ratio (no clamping!) so lettering never stretches horizontally
  const aspect = spec.size[0] / Math.max(0.05, spec.size[1]);
  const cw = aspect > 10 ? 2048 : aspect > 6 ? 1536 : 1024;
  const ch = Math.max(64, Math.round(cw / aspect));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }
  ctx.clearRect(0, 0, cw, ch);

  const isLight = spec.tone === 'light-on-dark';
  const ink = isLight
    ? mode === '2'
      ? 'rgba(246, 240, 226, 0.92)'
      : 'rgba(240, 232, 214, 0.95)'
    : mode === '3'
      ? 'rgba(42, 34, 26, 0.92)'
      : 'rgba(38, 30, 22, 0.95)';
  const subInk = isLight ? 'rgba(235, 224, 200, 0.80)' : 'rgba(66, 53, 39, 0.82)';

  const fitFont = (text: string, fontFamily: string, weight: string, maxPx: number, maxW: number, tracking: number) => {
    let px = maxPx;
    while (px > 12) {
      ctx.font = `${weight} ${px}px ${fontFamily}`;
      const metrics = ctx.measureText(text);
      const total = metrics.width + Math.max(0, text.length - 1) * tracking * (px / maxPx);
      if (total <= maxW) break;
      px -= 2;
    }
    return px;
  };

  const drawTracked = (
    text: string,
    cx: number,
    cy: number,
    tracking: number,
    align: 'center' | 'left',
    fill: string,
    strokePx = 0
  ) => {
    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.lineWidth = strokePx;
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'middle';
    const widths = [...text].map((c) => ctx.measureText(c).width);
    const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, text.length - 1) * tracking;
    let x = align === 'center' ? cx - total * 0.5 : cx;
    for (let i = 0; i < text.length; i++) {
      if (strokePx > 0) ctx.strokeText(text[i], x, cy);
      ctx.fillText(text[i], x, cy);
      x += widths[i] + tracking;
    }
    return total;
  };

  const upper = spec.title.toUpperCase();
  const fillMult = Math.max(1.0, Math.min(1.5, spec.fillScale ?? 1.0));
  const strokePx = Math.max(0, spec.strokeBoost ?? 0);

  if (mode === '1') {
    // Option 1: Painted Wall Lettering — classic Roman mineral-wash serif, tracked caps
    const serif = 'Georgia, "Palatino Linotype", "Times New Roman", serif';
    const fw = spec.fontWeight ?? '500';
    const maxW = cw * (fillMult > 1.05 ? 0.96 : 0.90);
    const rawH = spec.subtitle ? 0.42 * fillMult : 0.54 * fillMult;
    const maxHFrac = Math.min(spec.subtitle ? 0.62 : 0.86, rawH);
    const trackRatio = fillMult > 1.15 ? 0.09 : 0.14;
    const darkInk = isLight ? ink : fillMult > 1.1 ? 'rgba(30, 22, 16, 0.98)' : ink;
    const darkSubInk = isLight ? subInk : fillMult > 1.1 ? 'rgba(42, 31, 22, 0.95)' : subInk;
    const titlePx = fitFont(upper, serif, fw, Math.round(ch * maxHFrac), maxW, Math.round(ch * maxHFrac * trackRatio));
    ctx.font = `${fw} ${titlePx}px ${serif}`;
    const ty = spec.subtitle ? ch * 0.39 : ch * 0.51;
    drawTracked(upper, cw * 0.5, ty, Math.max(2, titlePx * trackRatio), 'center', darkInk, strokePx);
    if (spec.subtitle) {
      const subText = spec.subtitle.toUpperCase();
      const subFw = spec.fontWeight ? '600' : '400';
      const subMaxH = Math.round(titlePx * (fillMult > 1.15 ? 0.40 : 0.36));
      const subPx = fitFont(subText, serif, subFw, subMaxH, cw * 0.94, Math.round(subMaxH * 0.14));
      ctx.font = `${subFw} ${subPx}px ${serif}`;
      drawTracked(subText, cw * 0.5, ch * 0.77, Math.max(2, subPx * 0.13), 'center', darkSubInk, strokePx * 0.5);
    }
  } else if (mode === '2') {
    // Option 2: Roof Lettering — large understated wide-tracked chalk/lime wash for aerial views
    const sans = '"Segoe UI", Inter, "Helvetica Neue", Arial, sans-serif';
    const titlePx = fitFont(upper, sans, '300', Math.round(ch * 0.50), cw * 0.90, 14);
    ctx.font = `300 ${titlePx}px ${sans}`;
    drawTracked(upper, cw * 0.5, spec.subtitle ? ch * 0.43 : ch * 0.50, Math.max(3, titlePx * 0.20), 'center', ink);
    if (spec.subtitle) {
      const subText = spec.subtitle.toUpperCase();
      const subPx = fitFont(subText, sans, '400', Math.round(titlePx * 0.30), cw * 0.82, 8);
      ctx.font = `400 ${subPx}px ${sans}`;
      drawTracked(subText, cw * 0.5, ch * 0.77, Math.max(2, subPx * 0.22), 'center', subInk);
    }
  } else if (mode === '3') {
    // Option 3: Paving Lettering — flush lapidary serif + faint carved hairline above/below
    const serif = 'Georgia, "Times New Roman", serif';
    const titlePx = fitFont(upper, serif, '600', Math.round(ch * 0.40), cw * 0.86, 10);
    ctx.font = `600 ${titlePx}px ${serif}`;
    const lineW = drawTracked(upper, cw * 0.5, spec.subtitle ? ch * 0.45 : ch * 0.50, Math.max(2, titlePx * 0.16), 'center', ink);
    ctx.fillStyle = isLight ? 'rgba(235, 224, 200, 0.45)' : 'rgba(42, 34, 26, 0.42)';
    const barW = Math.min(cw * 0.72, Math.max(120, lineW * 0.55));
    ctx.fillRect((cw - barW) * 0.5, ch * 0.18, barW, Math.max(2, ch * 0.012));
    ctx.fillRect((cw - barW) * 0.5, ch * 0.82, barW, Math.max(2, ch * 0.012));
    if (spec.subtitle) {
      const subText = spec.subtitle.toUpperCase();
      const subPx = fitFont(subText, serif, '400', Math.round(titlePx * 0.34), cw * 0.78, 5);
      ctx.font = `400 ${subPx}px ${serif}`;
      drawTracked(subText, cw * 0.5, ch * 0.71, Math.max(2, subPx * 0.20), 'center', subInk);
    }
  } else if (mode === '4') {
    // Option 4: Architectural Inscription — engraved frieze band clearly marked as modern interpretive overlay
    const serif = 'Georgia, "Times New Roman", serif';
    const sans = '"Segoe UI", Inter, Arial, sans-serif';
    const tag = `${spec.indexCode} · ${upper}`;
    const modernTag = `OVERLAY · ${(spec.subtitle || 'INTERPRETIVE').toUpperCase()}`;
    const titlePx = fitFont(tag, serif, '500', Math.round(ch * 0.46), cw * 0.62, 6);
    const subPx = fitFont(modernTag, sans, '500', Math.round(ch * 0.26), cw * 0.32, 3);
    // Subtle 1.5px engraved chisel highlight (NOT a drop shadow)
    const bevelFill = isLight ? 'rgba(20, 16, 12, 0.45)' : 'rgba(255, 248, 232, 0.55)';
    const mainX = cw * 0.04;
    ctx.font = `500 ${titlePx}px ${serif}`;
    drawTracked(tag, mainX + 1.5, ch * 0.51 + 1.5, Math.max(1.5, titlePx * 0.12), 'left', bevelFill);
    const drawnW = drawTracked(tag, mainX, ch * 0.51, Math.max(1.5, titlePx * 0.12), 'left', ink);
    // Thin vertical modern-overlay separator tick
    const tickX = Math.min(cw * 0.68, mainX + drawnW + cw * 0.032);
    ctx.fillStyle = isLight ? 'rgba(222, 186, 118, 0.78)' : 'rgba(128, 86, 36, 0.78)';
    ctx.fillRect(tickX, ch * 0.28, Math.max(2, cw * 0.0025), ch * 0.44);
    // Clean modern humanist sans interpretive tag (distinguishes overlay from ancient carving)
    ctx.font = `500 ${subPx}px ${sans}`;
    drawTracked(modernTag, tickX + cw * 0.02, ch * 0.51, Math.max(1.5, subPx * 0.14), 'left', subInk);
  } else {
    // Option 5: Minimal Surface Decal — left-aligned geometric sans, hairline rule, restrained era
    const sans = '"Segoe UI", Inter, "Helvetica Neue", Arial, sans-serif';
    const titlePx = fitFont(upper, sans, '500', Math.round(ch * 0.38), cw * 0.88, 6);
    ctx.font = `500 ${titlePx}px ${sans}`;
    const lx = cw * 0.05;
    drawTracked(upper, lx, ch * 0.36, Math.max(1.5, titlePx * 0.10), 'left', ink);
    ctx.fillStyle = ink;
    ctx.fillRect(lx, ch * 0.58, Math.min(cw * 0.24, Math.max(60, titlePx * 2.1)), Math.max(2, ch * 0.018));
    if (spec.subtitle) {
      const subText = `${spec.indexCode}  ·  ${spec.subtitle}`;
      const subPx = fitFont(subText, sans, '400', Math.round(titlePx * 0.40), cw * 0.84, 2);
      ctx.font = `400 ${subPx}px ${sans}`;
      drawTracked(subText, lx, ch * 0.76, Math.max(1, subPx * 0.06), 'left', subInk);
    }
  }

  // Procedural stone-grain / rib / flagstone alpha erosion so underlying material texture shows through
  const erosionMult = Math.max(0, Math.min(1.5, spec.erosionStrength ?? 1.0));
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const seed = upper.length * 17 + Number(mode) * 101;
  const specks = mode === '2' ? 950 : mode === '3' ? 750 : 600;
  for (let i = 0; i < specks; i++) {
    const px = hash2(i, 1, seed) * cw;
    const py = hash2(i, 2, seed) * ch;
    const r = 1.5 + hash2(i, 3, seed) * (mode === '2' ? 9 : 5.5);
    const a = (0.08 + hash2(i, 4, seed) * (mode === '2' ? 0.28 : 0.22)) * erosionMult;
    ctx.fillStyle = `rgba(0,0,0,${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(px, py, r * 1.4, r * 0.7, hash2(i, 5, seed) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle joint/rib break lines for terracotta roof tiles (mode 2) and paving joints (mode 3)
  if (mode === '2') {
    for (let x = 24; x < cw; x += 38) {
      ctx.fillStyle = `rgba(0,0,0,${(0.16 + hash2(x, 9, seed) * 0.16).toFixed(3)})`;
      ctx.fillRect(x, 0, 2.5, ch);
    }
  } else if (mode === '3') {
    for (let y = 32; y < ch; y += 64) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, y, cw, 2);
    }
    for (let x = 48; x < cw; x += 96) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, 0, 2, ch);
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Exact orientation helper for horizontal surface decals (zero Euler gimbal twist). */
export function flatRot(yawRad = 0): [number, number, number] {
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
  const qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  qYaw.multiply(qFlat);
  const e = new THREE.Euler().setFromQuaternion(qYaw, 'XYZ');
  return [e.x, e.y, e.z];
}

/** Exact orientation helper for pitched roof decals (yaw around world Y, then tilt downhill toward local +Z). */
function pitchedRot(yawRad: number, pitchFromHorizontalRad: number): [number, number, number] {
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
  const qPitch = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI / 2 + pitchFromHorizontalRad
  );
  qYaw.multiply(qPitch);
  const e = new THREE.Euler().setFromQuaternion(qYaw, 'XYZ');
  return [e.x, e.y, e.z];
}

function civicDecalQ(
  lx: number,
  ly: number,
  lz: number,
  yawLocal: number,
  pitchFromHorizontalRad: number
): { pos: [number, number, number]; rot: [number, number, number] } {
  const wp = civicLocalToWorld(lx, lz);
  return {
    pos: [wp.x, ly, wp.z],
    rot: pitchedRot(CIVIC_ROT_Y + yawLocal, pitchFromHorizontalRad),
  };
}

function civicFlat(
  lx: number,
  ly: number,
  lz: number,
  yawLocal = 0
): { pos: [number, number, number]; rot: [number, number, number] } {
  const wp = civicLocalToWorld(lx, lz);
  return { pos: [wp.x, ly, wp.z], rot: flatRot(CIVIC_ROT_Y + yawLocal) };
}

function theatreDecalQ(lx: number, ly: number, lz: number, yawLocal: number, pitchFromHorizontalRad: number) {
  const p = transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [lx, ly, lz],
    [0, 0, 0]
  );
  return { pos: p.pos, rot: pitchedRot(-Math.PI * 0.25 + yawLocal, pitchFromHorizontalRad) };
}

function theatreFlat(lx: number, ly: number, lz: number, yawLocal = 0) {
  const p = transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [lx, ly, lz],
    [0, 0, 0]
  );
  return { pos: p.pos, rot: flatRot(-Math.PI * 0.25 + yawLocal) };
}

function villaDecalQ(lx: number, ly: number, lz: number, yawLocal: number, pitchFromHorizontalRad: number) {
  const p = transformLocalToWorld(
    [MOSAICS_HOUSE_METRICS.cx, MOSAICS_HOUSE_METRICS.baseY, MOSAICS_HOUSE_METRICS.cz],
    VILLA_ROT_Y,
    [lx, ly, lz],
    [0, 0, 0]
  );
  return { pos: p.pos, rot: pitchedRot(VILLA_ROT_Y + yawLocal, pitchFromHorizontalRad) };
}

function villaFlat(lx: number, ly: number, lz: number, yawLocal = 0) {
  const p = transformLocalToWorld(
    [MOSAICS_HOUSE_METRICS.cx, MOSAICS_HOUSE_METRICS.baseY, MOSAICS_HOUSE_METRICS.cz],
    VILLA_ROT_Y,
    [lx, ly, lz],
    [0, 0, 0]
  );
  return { pos: p.pos, rot: flatRot(VILLA_ROT_Y + yawLocal) };
}

/** Transforms a local-space placement inside a Y-rotated parent group into world position & Euler. */
export function transformLocalToWorld(
  origin: [number, number, number],
  parentRotY: number,
  localPos: [number, number, number],
  localRot: [number, number, number]
): { pos: [number, number, number]; rot: [number, number, number] } {
  const cos = Math.cos(parentRotY);
  const sin = Math.sin(parentRotY);
  const wx = origin[0] + localPos[0] * cos + localPos[2] * sin;
  const wy = origin[1] + localPos[1];
  const wz = origin[2] - localPos[0] * sin + localPos[2] * cos;
  const qParent = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), parentRotY);
  const qLocal = new THREE.Quaternion().setFromEuler(new THREE.Euler(localRot[0], localRot[1], localRot[2], 'YXZ'));
  qParent.multiply(qLocal);
  const e = new THREE.Euler().setFromQuaternion(qParent, 'XYZ');
  return { pos: [wx, wy, wz], rot: [e.x, e.y, e.z] };
}

function civicDecal(
  lx: number,
  ly: number,
  lz: number,
  localRot: [number, number, number]
): { pos: [number, number, number]; rot: [number, number, number] } {
  const wp = civicLocalToWorld(lx, lz);
  const qParent = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), CIVIC_ROT_Y);
  const qLocal = new THREE.Quaternion().setFromEuler(new THREE.Euler(localRot[0], localRot[1], localRot[2], 'YXZ'));
  qParent.multiply(qLocal);
  const e = new THREE.Euler().setFromQuaternion(qParent, 'XYZ');
  return { pos: [wp.x, ly, wp.z], rot: [e.x, e.y, e.z] };
}

function civicCam(cx: number, cy: number, cz: number, tx: number, ty: number, tz: number): [number, number, number, number, number, number] {
  const c = civicLocalToWorld(cx, cz);
  const t = civicLocalToWorld(tx, tz);
  return [c.x, cy, c.z, t.x, ty, t.z];
}

function theatreDecal(
  lx: number,
  ly: number,
  lz: number,
  localRot: [number, number, number]
) {
  return transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [lx, ly, lz],
    localRot
  );
}

function theatreCam(cx: number, cy: number, cz: number, tx: number, ty: number, tz: number): [number, number, number, number, number, number] {
  const c = transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [cx, cy, cz],
    [0, 0, 0]
  );
  const t = transformLocalToWorld(
    [THEATRE_METRICS.orchestraX, THEATRE_METRICS.orchestraY, THEATRE_METRICS.orchestraZ],
    -Math.PI * 0.25,
    [tx, ty, tz],
    [0, 0, 0]
  );
  return [c.pos[0], c.pos[1], c.pos[2], t.pos[0], t.pos[1], t.pos[2]];
}

function villaDecal(
  lx: number,
  ly: number,
  lz: number,
  localRot: [number, number, number]
) {
  return transformLocalToWorld(
    [MOSAICS_HOUSE_METRICS.cx, MOSAICS_HOUSE_METRICS.baseY, MOSAICS_HOUSE_METRICS.cz],
    VILLA_ROT_Y,
    [lx, ly, lz],
    localRot
  );
}

function villaCam(cx: number, cy: number, cz: number, tx: number, ty: number, tz: number): [number, number, number, number, number, number] {
  const c = rotatePointAround(
    MOSAICS_HOUSE_METRICS.cx + cx,
    MOSAICS_HOUSE_METRICS.cz + cz,
    MOSAICS_HOUSE_METRICS.cx,
    MOSAICS_HOUSE_METRICS.cz,
    VILLA_ROT_Y
  );
  const t = rotatePointAround(
    MOSAICS_HOUSE_METRICS.cx + tx,
    MOSAICS_HOUSE_METRICS.cz + tz,
    MOSAICS_HOUSE_METRICS.cx,
    MOSAICS_HOUSE_METRICS.cz,
    VILLA_ROT_Y
  );
  return [c.x, MOSAICS_HOUSE_METRICS.baseY + cy, c.z, t.x, MOSAICS_HOUSE_METRICS.baseY + ty, t.z];
}

export function buildAllLandmarkDecalSpecs(): LandmarkDecalSpec[] {
  // Ch 01: Mainland Mausoleum / Balık Pazarı (-112, 2.8, -261)
  const mBase = 2.8;
  // Ch 02: Agora local coords
  const ag = AGORA_METRICS;
  // Ch 03: Bouleuterion local coords
  const bl = BOULEUTERION_METRICS;
  // Ch 04: South Agora local coords
  const sa = SOUTH_AGORA_METRICS;
  // Ch 06: East Gate terrain heights
  const egTyN = sampleTerrainHeight(286, 13.8);
  const egTyS = sampleTerrainHeight(286, 26.5);
  const egTyRoad = sampleTerrainHeight(292.0, 20.0);
  // Ch 08: Pick the single most prominent 2-storey Acropolis terrace house nearest (185, 285)
  const allHouses = getSeededHousePlacements(DEFAULT_PROCEDURAL_RULES);
  const acropCandidates = allHouses.filter((h) => h.x > 130 && h.x < 245 && h.z > 220 && h.z < 340);
  const acropHouse =
    acropCandidates
      .filter((h) => h.twoStorey)
      .sort((a, b) => Math.hypot(a.x - 190, a.z - 280) - Math.hypot(b.x - 190, b.z - 280))[0] ??
    acropCandidates.sort((a, b) => b.wallHeight - a.wallHeight)[0] ??
    allHouses[0];
  const ahTurn = acropHouse.ridgeTurn === 1;
  const ahYaw = acropHouse.rotationY + (ahTurn ? Math.PI / 2 : 0);
  const ahW = ahTurn ? acropHouse.sizeZ : acropHouse.sizeX;
  const ahD = ahTurn ? acropHouse.sizeX : acropHouse.sizeZ;
  const ahBaseY = acropHouse.maxCornerY + 0.35;
  const ahRoofPeak = ahBaseY + acropHouse.wallHeight + acropHouse.roofHeight;
  const ahMidSlopeY = ahBaseY + acropHouse.wallHeight + acropHouse.roofHeight * 0.52;
  const ahSlopeAngle = Math.atan2(acropHouse.roofHeight, ahD * 0.5);
  const ahWall = transformLocalToWorld(
    [acropHouse.x, ahBaseY, acropHouse.z],
    ahYaw,
    [0, acropHouse.wallHeight * 0.52, ahD * 0.5 + 0.05],
    [0, 0, 0]
  );
  const ahRoof = {
    pos: transformLocalToWorld(
      [acropHouse.x, 0, acropHouse.z],
      ahYaw,
      [0, ahMidSlopeY + 0.16, ahD * 0.25],
      [0, 0, 0]
    ).pos,
    rot: pitchedRot(ahYaw, ahSlopeAngle),
  };
  const ahPaving = {
    pos: transformLocalToWorld(
      [acropHouse.x, ahBaseY, acropHouse.z],
      ahYaw,
      [0, 0.08, ahD * 0.5 + 0.85],
      [0, 0, 0]
    ).pos,
    rot: flatRot(ahYaw),
  };
  const ahFrieze = transformLocalToWorld(
    [acropHouse.x, ahBaseY, acropHouse.z],
    ahYaw,
    [0, acropHouse.wallHeight - 0.36, ahD * 0.5 + 0.08],
    [0, 0, 0]
  );
  const ahMin = transformLocalToWorld(
    [acropHouse.x, ahBaseY, acropHouse.z],
    ahYaw,
    [0, -0.85, ahD * 0.5 + 0.50],
    [0, 0, 0]
  );
  const ahEyeC = transformLocalToWorld(
    [acropHouse.x, ahBaseY, acropHouse.z],
    ahYaw,
    [1.8, 3.6, ahD * 0.5 + 10.5],
    [0, 0, 0]
  );
  const ahAirC = transformLocalToWorld(
    [acropHouse.x, ahRoofPeak, acropHouse.z],
    ahYaw,
    [6.0, 10.5, ahD * 0.5 + 15.0],
    [0, 0, 0]
  );

  // Ch 10: Sanctuary of Demeter and Kore (165, 576)
  let demMaxH = -Infinity;
  for (const dx of [-9.5, 0, 9.5]) {
    for (const dz of [-8.0, 0, 8.0]) {
      const h = sampleTerrainHeight(165 + dx, 576 + dz);
      if (h > demMaxH) demMaxH = h;
    }
  }
  const demY = demMaxH - 0.15;

  // Ch 11: Western Harbour & Byzantine Tower (East Mole Tower at 31.5, 1.45, 580)
  const moleTopY = 1.45;

  // Ch 12: Bakdakhin Tomb (307.3, baseY, -825.1)
  const bk = BAKDAKHIN_METRICS;
  const bkY = sampleTerrainHeight(bk.anchorX, bk.anchorZ);
  const bkDoorApronY = sampleTerrainHeight(bk.anchorX, bk.anchorZ + 4.6);

  return [
    // 01 — Mainland Mausoleum (Balık Pazarı)
    {
      id: 'ch01-mausoleum',
      number: '01',
      displayName: 'Mainland Mausoleum (Balık Pazarı)',
      era: '2nd c. CE · Roman Temple-Tomb',
      eyeCam: [-75.5, 8.2, -242.0, -104.0, 5.4, -252.0],
      aerialCam: [-78.0, 29.0, -214.0, -110.0, 5.2, -256.0],
      refCam: [-74.0, 16.0, -226.0, -112.0, 10.5, -261.0],
      options: {
        '1': {
          pos: [-112 + 20.26, mBase + 2.55, -261 + 12.8],
          rot: [0, Math.PI / 2, 0],
          size: [14.0, 2.7],
          title: 'Balik Pazari',
          subtitle: 'Mausoleum · 2nd c. CE',
          indexCode: '01',
          tone: 'dark-on-light',
          surfaceLabel: 'East exterior ashlar enclosure wall (south wing)',
        },
        '2': {
          // South portico roof is rotated Math.PI so high back (+0.85) is at +Z (exterior) and slopes down north (-Z)
          pos: [-112 + 8.0, mBase + 3.98 + 0.62 + 0.08, -261 + 21.7],
          rot: pitchedRot(Math.PI, Math.atan2(0.73, 4.6)),
          size: [16.5, 3.2],
          title: 'Balik Pazari',
          subtitle: 'Mausoleum',
          indexCode: '01',
          tone: 'light-on-dark',
          surfaceLabel: 'South portico terracotta tile roof slope',
        },
        '3': {
          pos: [-112 + 12.0, mBase + 0.28, -261 + 10.0],
          rot: flatRot(Math.PI * 0.25),
          size: [10.5, 2.8],
          title: 'Mausoleum Court',
          subtitle: 'Roman Temenos · 2nd c. CE',
          indexCode: '01',
          tone: 'dark-on-light',
          surfaceLabel: 'Veined marble courtyard paving (SE quadrant)',
        },
        '4': {
          pos: [-112 + 20.28, mBase + 4.18, -261 + 12.8],
          rot: [0, Math.PI / 2, 0],
          size: [14.5, 0.85],
          title: 'Mainland Mausoleum',
          subtitle: '2nd c. CE',
          indexCode: '01',
          tone: 'dark-on-light',
          surfaceLabel: 'East enclosure upper cornice/ashlar band',
        },
        '5': {
          pos: [-112 + 7.2, mBase + 2.45, -261 + 24.26],
          rot: [0, 0, 0],
          size: [11.5, 2.4],
          title: 'Balik Pazari',
          subtitle: 'Temple-tomb & temenos',
          indexCode: '01',
          tone: 'dark-on-light',
          surfaceLabel: 'South exterior ashlar enclosure wall',
        },
      },
    },

    // 02 — North Propylon & Roman Agora
    {
      id: 'ch02-agora',
      number: '02',
      displayName: 'North Propylon & Roman Agora',
      era: '4th c. BCE – 6th c. CE',
      eyeCam: civicCam(25.0, 9.0, -104.0, 22.0, 7.2, -79.0),
      aerialCam: civicCam(46.0, 36.0, -118.0, 20.0, 6.0, -56.0),
      refCam: civicCam(52.0, 22.0, -110.0, 22.0, 10.0, -34.0),
      options: {
        '1': {
          ...civicDecal(33.5, ag.baseY + 2.65, ag.outerMinZ - 0.46, [0, Math.PI, 0]),
          size: [16.0, 2.9],
          title: 'Roman Agora',
          subtitle: 'North Propylon · 2nd c. CE',
          indexCode: '02',
          tone: 'dark-on-light',
          surfaceLabel: 'North stoa exterior ashlar back wall',
        },
        '2': {
          ...civicDecalQ(31.0, ag.baseY + 6.17 + 1.0 + 0.18, -77.3, Math.PI, Math.atan2(2.0, 7.15)),
          size: [22.0, 4.4],
          title: 'Roman Agora',
          subtitle: 'Civic Plaza · 62 × 82 m',
          indexCode: '02',
          tone: 'light-on-dark',
          surfaceLabel: 'North stoa north-facing terracotta gable roof slope',
        },
        '3': {
          ...civicFlat(18.0, ag.baseY + 0.28, -50.0, Math.PI),
          size: [18.0, 4.2],
          title: 'Roman Agora',
          subtitle: 'Hadrianic Marble Plaza',
          indexCode: '02',
          tone: 'dark-on-light',
          surfaceLabel: 'Open Agora marble courtyard paving',
        },
        '4': {
          ...civicDecal(33.5, ag.baseY + 4.55, ag.outerMinZ - 0.48, [0, Math.PI, 0]),
          size: [19.0, 0.92],
          title: 'North Propylon & Agora',
          subtitle: '130s CE',
          indexCode: '02',
          tone: 'dark-on-light',
          surfaceLabel: 'North exterior upper entablature/ashlar course',
        },
        '5': {
          ...civicDecal(3.0, ag.baseY + 2.5, ag.outerMinZ - 0.46, [0, Math.PI, 0]),
          size: [13.0, 2.6],
          title: 'Roman Agora',
          subtitle: 'Corinthian civic plaza',
          indexCode: '02',
          tone: 'dark-on-light',
          surfaceLabel: 'North stoa exterior wall (west of portal)',
        },
      },
    },

    // 03 — Bouleuterion (Council Hall)
    {
      id: 'ch03-bouleuterion',
      number: '03',
      displayName: 'Bouleuterion (Council Hall)',
      era: '4th c. BCE – 1st c. CE',
      eyeCam: civicCam(-28.0, 9.6, 36.5, -12.5, 8.0, 36.5),
      aerialCam: civicCam(-32.0, 26.0, 20.0, -2.0, 6.2, 36.0),
      refCam: civicCam(-28.0, 19.0, 20.0, -2.0, 9.5, 34.8),
      options: {
        '1': {
          ...civicDecal(-13.30, bl.baseY + 4.2, 37.0, [0, -Math.PI / 2, 0]),
          size: [11.5, 2.4],
          title: 'Bouleuterion',
          subtitle: 'Council Hall · 1st c. CE',
          indexCode: '03',
          tone: 'dark-on-light',
          surfaceLabel: 'West exterior limestone facade wall',
        },
        '2': {
          ...civicFlat(-12.2, bl.baseY + 7.12, 37.0, -Math.PI / 2),
          size: [12.0, 1.5],
          title: 'Bouleuterion',
          indexCode: '03',
          tone: 'dark-on-light',
          surfaceLabel: 'Open-sky west perimeter parapet top coping (no roof invented)',
        },
        '3': {
          ...civicFlat(0.0, bl.baseY + 0.28, 32.0, -Math.PI / 2),
          size: [6.4, 1.8],
          title: 'Council Hall',
          subtitle: 'Orchestra · 1st c. CE',
          indexCode: '03',
          tone: 'dark-on-light',
          surfaceLabel: 'Interior marble floor north of orchestra',
        },
        '4': {
          ...civicDecal(-13.32, bl.baseY + 2.86, 37.0, [0, -Math.PI / 2, 0]),
          size: [14.0, 0.58],
          title: 'Bouleuterion',
          subtitle: 'Council Hall',
          indexCode: '03',
          tone: 'dark-on-light',
          surfaceLabel: 'West facade dressed limestone stringcourse band',
        },
        '5': {
          ...civicDecal(-13.30, bl.baseY + 4.1, 37.0, [0, -Math.PI / 2, 0]),
          size: [10.5, 2.1],
          title: 'Bouleuterion',
          subtitle: 'Open-sky marble senate',
          indexCode: '03',
          tone: 'dark-on-light',
          surfaceLabel: 'West exterior limestone wall',
        },
      },
    },

    // 04 — South Agora Precinct
    {
      id: 'ch04-south-agora',
      number: '04',
      displayName: 'South Agora Precinct',
      era: '4th c. BCE – Roman',
      eyeCam: civicCam(sa.cx + 22.0, 9.2, sa.cz - 2.0, sa.cx + 3.0, 7.2, sa.cz),
      aerialCam: civicCam(sa.cx + 32.0, 29.0, sa.cz - 24.0, sa.cx, 6.2, sa.cz),
      refCam: civicCam(sa.cx + 28.0, 17.5, sa.cz - 18.0, sa.cx, 10.5, sa.cz),
      options: {
        '1': {
          ...civicDecal(sa.cx + 4.08, sa.baseY + 2.75, sa.cz, [0, Math.PI / 2, 0]),
          size: [10.0, 1.9],
          title: 'South Agora',
          subtitle: 'Hecatomnid Sanctuary',
          indexCode: '04',
          tone: 'dark-on-light',
          surfaceLabel: 'Central temple cella east exterior wall',
        },
        '2': {
          ...civicDecalQ(sa.cx + 2.10, sa.baseY + 4.5 + 1.0 + 0.16, sa.cz, Math.PI / 2, Math.atan2(2.0, 4.2)),
          size: [13.5, 2.8],
          title: 'South Agora',
          subtitle: 'Temple Precinct',
          indexCode: '04',
          tone: 'light-on-dark',
          surfaceLabel: 'Temple east pitched terracotta gable roof slope',
        },
        '3': {
          ...civicFlat(sa.cx, sa.baseY + 0.25, sa.cz - 15.0, Math.PI / 2),
          size: [9.5, 2.6],
          title: 'South Agora',
          subtitle: 'Peribolos Court · 4th c. BCE',
          indexCode: '04',
          tone: 'dark-on-light',
          surfaceLabel: 'Marble peribolos courtyard north of temple',
        },
        '4': {
          ...civicDecal(sa.cx + 8.95, sa.baseY + 4.18, sa.cz, [0, Math.PI / 2, 0]),
          size: [18.0, 0.72],
          title: 'South Agora Precinct',
          subtitle: '4th c. BCE',
          indexCode: '04',
          tone: 'dark-on-light',
          surfaceLabel: 'East portico travertine architrave beam',
        },
        '5': {
          ...civicDecal(sa.cx + 4.06, sa.baseY + 0.72, sa.cz, [0, Math.PI / 2, 0]),
          size: [9.6, 0.96],
          title: 'South Agora',
          subtitle: 'Sanctuary court & temple',
          indexCode: '04',
          tone: 'dark-on-light',
          surfaceLabel: 'Central temple podium east ashlar face',
        },
      },
    },

    // 05 — The Hillside Theatre
    {
      id: 'ch05-theatre',
      number: '05',
      displayName: 'The Hillside Theatre',
      era: 'Hellenistic – 1887',
      eyeCam: theatreCam(2.0, 7.2, 16.0, 0.0, 4.6, -11.0),
      aerialCam: theatreCam(16.0, 32.0, 34.0, 0.0, 4.0, -4.0),
      refCam: theatreCam(12.0, 24.0, 28.0, 0.0, 12.0, -2.0),
      options: {
        '1': {
          ...theatreDecal(0.0, 6.89, -11.68, [0, 0, 0]),
          size: [14.5, 2.4],
          title: 'Hillside Theatre',
          subtitle: 'Hellenistic – Roman Cavea',
          indexCode: '05',
          tone: 'dark-on-light',
          surfaceLabel: 'Upper skene stone wall band facing cavea',
        },
        '2': {
          ...theatreDecalQ(0.0, 9.03 + 0.80 + 0.16, -11.64, 0, Math.atan2(1.6, 2.718)),
          size: [18.5, 2.7],
          title: 'Iasos Theatre',
          subtitle: '25-Row Cavea',
          indexCode: '05',
          tone: 'light-on-dark',
          surfaceLabel: 'Stage building pitched terracotta roof slope',
        },
        '3': {
          ...theatreFlat(0.0, 0.28, 0.0, 0),
          size: [6.8, 2.0],
          title: 'Theatre',
          subtitle: 'Orchestra · 25 Tiers',
          indexCode: '05',
          tone: 'dark-on-light',
          surfaceLabel: 'Concentric marble orchestra floor',
        },
        '4': {
          ...theatreDecal(0.0, 5.48, -10.88, [0, 0, 0]),
          size: [18.5, 0.68],
          title: 'The Hillside Theatre',
          subtitle: 'Hellenistic',
          indexCode: '05',
          tone: 'dark-on-light',
          surfaceLabel: 'Scaenae frons marble entablature frieze band',
        },
        '5': {
          ...theatreDecal(0.0, 0.68, -8.46, [0, 0, 0]),
          size: [11.0, 1.15],
          title: 'Hillside Theatre',
          subtitle: 'Scaenae frons & orchestra',
          indexCode: '05',
          tone: 'dark-on-light',
          surfaceLabel: 'Raised stone pulpitum front facing orchestra',
        },
      },
    },

    // 06 — East Gate, Walls & Zeus Precinct
    {
      id: 'ch06-east-gate',
      number: '06',
      displayName: 'East Gate, Walls & Zeus Precinct',
      era: '4th c. BCE – Byzantine',
      eyeCam: [305.5, egTyS + 4.2, 20.5, 286.0, egTyN + 3.0, 19.5],
      aerialCam: [320.0, egTyS + 24.0, 38.0, 286.0, egTyN + 2.5, 20.0],
      refCam: [320.0, egTyS + 16.0, 36.0, 284.0, egTyN + 6.5, 20.0],
      options: {
        '1': {
          pos: [286 + 3.26, egTyN + 3.0, 13.8],
          rot: [0, Math.PI / 2, 0],
          size: [5.4, 1.5],
          title: 'East Gate',
          subtitle: 'Tower T.01 · 4th c. BCE',
          indexCode: '06',
          tone: 'dark-on-light',
          surfaceLabel: 'Tower T.01 east exterior ashlar face',
        },
        '2': {
          pos: [286, egTyN + 5.76, 13.8],
          rot: flatRot(Math.PI / 2),
          size: [5.4, 2.2],
          title: 'East Gate',
          indexCode: '06',
          tone: 'dark-on-light',
          surfaceLabel: 'Tower T.01 flat stone roof deck',
        },
        '3': {
          pos: [293.0, egTyRoad + 0.14, 20.0],
          rot: flatRot(Math.PI / 2),
          size: [6.8, 2.2],
          title: 'East Gate',
          subtitle: 'City Walls Approach',
          indexCode: '06',
          tone: 'light-on-dark',
          surfaceLabel: 'Dressed stone gateway approach road',
        },
        '4': {
          pos: [286 + 3.16, egTyS + 4.25, 26.5],
          rot: [0, Math.PI / 2, 0],
          size: [5.6, 0.56],
          title: 'East Gate',
          subtitle: 'Zeus Precinct',
          indexCode: '06',
          tone: 'dark-on-light',
          surfaceLabel: 'Tower T.02 upper masonry course band',
        },
        '5': {
          pos: [286 + 3.38, egTyS + 2.05, 26.5],
          rot: [0, Math.PI / 2, 0],
          size: [5.4, 1.7],
          title: 'East Gate',
          subtitle: '4th c. BCE fortifications',
          indexCode: '06',
          tone: 'dark-on-light',
          surfaceLabel: 'Tower T.02 battered base east face',
        },
      },
    },

    // 07 — Eastern Harbour
    {
      id: 'ch07-east-harbour',
      number: '07',
      displayName: 'Eastern Harbour',
      era: 'Ancient – Medieval Trade',
      eyeCam: [414.0, 6.2, 26.0, 385.0, 1.4, 25.0],
      aerialCam: [426.0, 22.0, 48.0, 385.0, 1.2, 25.0],
      refCam: [425.0, 18.0, 44.0, 383.0, 5.2, 26.0],
      options: {
        '1': {
          pos: [391.68, 0.72, 25.0],
          rot: [0, Math.PI / 2, 0],
          size: [14.0, 0.92],
          title: 'Eastern Harbour',
          subtitle: 'Commercial Quay',
          indexCode: '07',
          tone: 'light-on-dark',
          surfaceLabel: 'Seaward ashlar harbour quay apron',
        },
        '2': {
          pos: [385.0, 1.42, 12.0],
          rot: flatRot(Math.PI / 2),
          size: [18.0, 4.4],
          title: 'East Harbour',
          subtitle: 'Trade Bay',
          indexCode: '07',
          tone: 'dark-on-light',
          surfaceLabel: 'Broad flat quay stone deck (no roofed structure)',
        },
        '3': {
          pos: [385.0, 1.42, 26.0],
          rot: flatRot(Math.PI / 2),
          size: [16.0, 3.6],
          title: 'Eastern Harbour',
          subtitle: 'Marble & Olive Oil Quay',
          indexCode: '07',
          tone: 'dark-on-light',
          surfaceLabel: 'Central harbour quay flagstone paving',
        },
        '4': {
          pos: [391.70, 1.18, 25.0],
          rot: [0, Math.PI / 2, 0],
          size: [16.0, 0.42],
          title: 'Eastern Harbour',
          subtitle: 'Ancient Anchorage',
          indexCode: '07',
          tone: 'light-on-dark',
          surfaceLabel: 'Quay coping stone edge band',
        },
        '5': {
          pos: [387.5, 1.42, 38.0],
          rot: flatRot(Math.PI / 2),
          size: [12.0, 3.0],
          title: 'East Harbour',
          subtitle: 'Maritime anchorage',
          indexCode: '07',
          tone: 'dark-on-light',
          surfaceLabel: 'South quay deck edge',
        },
      },
    },

    // 08 — Acropolis & Residential Terraces
    {
      id: 'ch08-acropolis-housing',
      number: '08',
      displayName: 'Acropolis & Residential Terraces',
      era: 'Hellenistic – 13th c. CE',
      eyeCam: [ahEyeC.pos[0], ahEyeC.pos[1], ahEyeC.pos[2], acropHouse.x, ahBaseY + 2.8, acropHouse.z],
      aerialCam: [ahAirC.pos[0], ahAirC.pos[1], ahAirC.pos[2], acropHouse.x, ahBaseY + 2.4, acropHouse.z],
      refCam: [ahAirC.pos[0] + 10, ahAirC.pos[1] + 6, ahAirC.pos[2] + 8, 156, 56.5, 286],
      options: {
        '1': {
          pos: ahWall.pos,
          rot: ahWall.rot,
          size: [Math.max(4.4, ahW * 0.72), Math.max(1.5, acropHouse.wallHeight * 0.36)],
          title: 'Terrace Quarter',
          subtitle: 'Acropolis · Hellenistic',
          indexCode: '08',
          tone: 'dark-on-light',
          surfaceLabel: `Downhill lime-plaster facade (${acropHouse.id})`,
        },
        '2': {
          pos: ahRoof.pos,
          rot: ahRoof.rot,
          size: [Math.max(5.2, ahW * 0.80), Math.max(1.8, ahD * 0.36)],
          title: 'Acropolis',
          subtitle: 'Terraces',
          indexCode: '08',
          tone: 'light-on-dark',
          surfaceLabel: `Terracotta gable roof slope (${acropHouse.id})`,
        },
        '3': {
          pos: ahPaving.pos,
          rot: ahPaving.rot,
          size: [Math.max(4.8, ahW * 0.68), 1.4],
          title: 'Acropolis Terraces',
          indexCode: '08',
          tone: 'dark-on-light',
          surfaceLabel: `Stone terrace plinth apron (${acropHouse.id})`,
        },
        '4': {
          pos: ahFrieze.pos,
          rot: ahFrieze.rot,
          size: [Math.max(5.0, ahW * 0.82), 0.56],
          title: 'Acropolis & Terraces',
          subtitle: 'Hellenistic',
          indexCode: '08',
          tone: 'dark-on-light',
          surfaceLabel: `Upper eave plaster band (${acropHouse.id})`,
        },
        '5': {
          pos: ahMin.pos,
          rot: ahMin.rot,
          size: [Math.max(5.2, ahW * 0.76), 1.45],
          title: 'Acropolis',
          subtitle: 'Residential terraces',
          indexCode: '08',
          tone: 'light-on-dark',
          surfaceLabel: `Downhill stone retaining plinth (${acropHouse.id})`,
        },
      },
    },

    // 09 — House of the Mosaics (Villa I)
    {
      id: 'ch09-mosaics-house',
      number: '09',
      displayName: 'House of the Mosaics (Villa I)',
      era: '1st c. BCE – 3rd c. CE',
      eyeCam: villaCam(10.0, 5.2, 31.0, -0.8, 2.8, 15.0),
      aerialCam: villaCam(16.0, 22.0, 32.0, -1.0, 2.6, 4.0),
      refCam: villaCam(18.0, 15.0, 32.0, -1.0, 5.0, 8.0),
      options: {
        '1': {
          ...villaDecal(-0.78, 2.75, MOSAICS_HOUSE_METRICS.southZLocal + 0.34, [0, 0, 0]),
          size: [11.5, 1.85],
          title: 'House of Mosaics',
          subtitle: 'Villa I · 1st–3rd c. CE',
          indexCode: '09',
          tone: 'dark-on-light',
          surfaceLabel: 'South exterior lime-plaster facade wall',
        },
        '2': {
          // Broad north terracotta roof slopes gently southward into courtyard (+Z local)
          ...villaDecalQ(-0.78, 3.98 + 0.73 + 0.24, -3.9, 0, Math.atan2(1.18, 14.2)),
          size: [15.5, 3.6],
          title: 'Villa I',
          subtitle: 'House of Mosaics',
          indexCode: '09',
          tone: 'light-on-dark',
          surfaceLabel: 'Broad north terracotta sloped roof deck',
        },
        '3': {
          ...villaFlat(0.0, 0.28, 12.2, 0),
          size: [7.8, 1.9],
          title: 'Villa I',
          subtitle: 'Peristyle Courtyard',
          indexCode: '09',
          tone: 'dark-on-light',
          surfaceLabel: 'Peristyle marble courtyard floor south of impluvium',
        },
        '4': {
          ...villaDecal(-0.78, 3.68, MOSAICS_HOUSE_METRICS.southZLocal + 0.34, [0, 0, 0]),
          size: [14.0, 0.56],
          title: 'House of the Mosaics',
          subtitle: 'Villa I',
          indexCode: '09',
          tone: 'dark-on-light',
          surfaceLabel: 'South upper wall cornice/eave band',
        },
        '5': {
          ...villaDecal(-0.78, -0.95, MOSAICS_HOUSE_METRICS.southZLocal + 0.56, [0, 0, 0]),
          size: [12.5, 1.8],
          title: 'Villa I',
          subtitle: 'House of the Mosaics',
          indexCode: '09',
          tone: 'light-on-dark',
          surfaceLabel: 'Downhill ashlar terrace retaining wall (south)',
        },
      },
    },

    // 10 — Sanctuary of Demeter and Kore
    {
      id: 'ch10-demeter',
      number: '10',
      displayName: 'Sanctuary of Demeter and Kore',
      era: '4th c. BCE – 3rd c. CE',
      eyeCam: [173.5, demY + 3.6, 598.5, 165.0, demY + 1.8, 576.0],
      aerialCam: [184.0, demY + 21.0, 598.0, 165.0, demY + 1.6, 575.0],
      refCam: [182.0, demY + 13.0, 600.0, 165.0, demY + 4.8, 576.0],
      options: {
        '1': {
          pos: [165 + 5.0, demY + 1.24, 576 + 6.94],
          rot: [0, 0, 0],
          size: [5.6, 0.98],
          title: 'Demeter & Kore',
          subtitle: 'Sanctuary',
          indexCode: '10',
          tone: 'dark-on-light',
          surfaceLabel: 'South-east temenos enclosure wall exterior',
        },
        '2': {
          pos: [165, demY + 3.78, 576 - 2.4],
          rot: flatRot(0),
          size: [5.2, 2.2],
          title: 'Demeter',
          subtitle: 'Kore',
          indexCode: '10',
          tone: 'dark-on-light',
          surfaceLabel: 'Open-front votive naiskos flat stone cap',
        },
        '3': {
          pos: [165, demY + 0.70, 576 + 4.6],
          rot: flatRot(0),
          size: [8.8, 2.2],
          title: 'Demeter & Kore',
          subtitle: 'Southern Headland Sanctuary',
          indexCode: '10',
          tone: 'dark-on-light',
          surfaceLabel: 'Stepped sanctuary courtyard limestone paving',
        },
        '4': {
          pos: [165, demY + 3.58, 576 + 0.09],
          rot: [0, 0, 0],
          size: [5.4, 0.30],
          title: 'Demeter & Kore',
          subtitle: '4th c. BCE',
          indexCode: '10',
          tone: 'dark-on-light',
          surfaceLabel: 'Votive naiskos front limestone architrave',
        },
        '5': {
          pos: [165, demY - 0.32, 576 + 7.56],
          rot: [0, 0, 0],
          size: [11.0, 1.5],
          title: 'Demeter & Kore',
          subtitle: 'Headland sanctuary · 4th c. BCE',
          indexCode: '10',
          tone: 'dark-on-light',
          surfaceLabel: 'South limestone retaining plinth wall',
        },
      },
    },

    // 11 — Western Harbour & Byzantine Tower
    {
      id: 'ch11-west-harbour',
      number: '11',
      displayName: 'Western Harbour & Byzantine Tower',
      era: 'Hellenistic – Byzantine',
      eyeCam: [42.0, moleTopY + 5.8, 608.0, 34.0, moleTopY + 4.0, 580.0],
      aerialCam: [56.0, moleTopY + 26.0, 616.0, 38.0, moleTopY + 2.8, 580.0],
      refCam: [52.0, moleTopY + 17.0, 614.0, 26.0, 10.2, 579.0],
      options: {
        '1': {
          pos: [31.5, moleTopY + 3.25, 580 + 3.44],
          rot: [0, 0, 0],
          size: [5.4, 1.6],
          title: 'West Harbour',
          subtitle: 'East Mole Tower',
          indexCode: '11',
          tone: 'dark-on-light',
          surfaceLabel: 'East Mole Tower south exterior ashlar wall',
        },
        '2': {
          pos: [52.0, moleTopY + 0.14, 580],
          rot: flatRot(0),
          size: [18.0, 3.6],
          title: 'Western Harbour',
          subtitle: '54 m Sea Gate',
          indexCode: '11',
          tone: 'light-on-dark',
          surfaceLabel: 'East Mole top stone causeway deck (unroofed mole)',
        },
        '3': {
          pos: [43.0, moleTopY + 0.14, 580],
          rot: flatRot(0),
          size: [11.0, 2.8],
          title: 'West Harbour',
          subtitle: 'Twin Breakwaters',
          indexCode: '11',
          tone: 'light-on-dark',
          surfaceLabel: 'East Mole stone paving apron',
        },
        '4': {
          pos: [31.5, moleTopY + 7.36, 580 + 3.84],
          rot: [0, 0, 0],
          size: [6.4, 0.36],
          title: 'Western Harbour',
          subtitle: 'Molehead',
          indexCode: '11',
          tone: 'dark-on-light',
          surfaceLabel: 'East Mole Tower upper cornice stone band',
        },
        '5': {
          pos: [31.5, moleTopY - 0.78, 580 + 3.98],
          rot: [0, 0, 0],
          size: [6.4, 1.35],
          title: 'West Harbour',
          subtitle: 'Fortified molehead',
          indexCode: '11',
          tone: 'light-on-dark',
          surfaceLabel: 'Flared molehead pier platform south face',
        },
      },
    },

    // 12 — Bakdakhin Tomb (Horologhion)
    {
      id: 'ch12-bakdakhin',
      number: '12',
      displayName: 'Bakdakhin Tomb (Horologhion)',
      era: '2nd–3rd c. CE',
      eyeCam: [bk.anchorX + 10.2, bkY + 4.4, bk.anchorZ + 10.2, bk.anchorX, bkY + 3.8, bk.anchorZ],
      aerialCam: [bk.anchorX + 11.5, bkY + 15.5, bk.anchorZ + 12.5, bk.anchorX, bkY + 4.6, bk.anchorZ],
      refCam: [bk.anchorX + 18.0, bkY + 13.0, bk.anchorZ + 20.0, bk.anchorX, bkY + 8.5, bk.anchorZ],
      options: {
        '1': {
          pos: [bk.anchorX + bk.lowerExtW * 0.5 + 0.06, bkY + 2.3, bk.anchorZ],
          rot: [0, Math.PI / 2, 0],
          size: [4.2, 1.35],
          title: 'Bakdakhin',
          subtitle: 'Tomb · 2nd–3rd c. CE',
          indexCode: '12',
          tone: 'dark-on-light',
          surfaceLabel: 'Lower east schist-masonry exterior wall',
        },
        '2': {
          pos: [bk.anchorX, bkY + 8.74, bk.anchorZ],
          rot: flatRot(Math.PI / 4),
          size: [3.6, 1.6],
          title: 'Bakdakhin',
          subtitle: 'Tomb',
          indexCode: '12',
          tone: 'light-on-dark',
          surfaceLabel: 'Flat dark top roof cap enclosing sail vault',
        },
        '3': {
          pos: [bk.anchorX, bkDoorApronY + 0.14, bk.anchorZ + 4.8],
          rot: flatRot(Math.PI / 4),
          size: [5.2, 1.8],
          title: 'Bakdakhin Tomb',
          subtitle: 'Horologhion',
          indexCode: '12',
          tone: 'light-on-dark',
          surfaceLabel: 'South limestone bedrock threshold apron',
        },
        '4': {
          pos: [bk.anchorX + bk.lowerExtW * 0.5 + 0.08, bkY + 3.92, bk.anchorZ],
          rot: [0, Math.PI / 2, 0],
          size: [4.6, 0.44],
          title: 'Bakdakhin Tomb',
          subtitle: '2nd–3rd c. CE',
          indexCode: '12',
          tone: 'dark-on-light',
          surfaceLabel: 'East upper masonry stringcourse/cornice band',
        },
        '5': {
          pos: [bk.anchorX + bk.lowerExtW * 0.5 + 0.06, bkY + 2.25, bk.anchorZ],
          rot: [0, Math.PI / 2, 0],
          size: [3.9, 1.45],
          title: 'Bakdakhin',
          subtitle: 'Horologhion · Saat Kulesi',
          indexCode: '12',
          tone: 'dark-on-light',
          surfaceLabel: 'Lower east dressed schist wall face',
        },
      },
    },
  ];
}

interface FlightDecalPayload {
  pos: [number, number, number];
  rot: [number, number, number];
  size: [number, number];
  title: string;
  subtitle?: string;
  indexCode?: string;
  style: '1' | '2' | '3' | '4' | '5';
  tone: 'dark-on-light' | 'light-on-dark';
  opacity?: number;
  fontWeight?: string;
  strokeBoost?: number;
  fillScale?: number;
  erosionStrength?: number;
}

/**
 * Isolated URL-gated preview renderer for architectural surface-decal landmark label mockups.
 * Returns `null` with zero allocations whenever `?labelMockup=` and `?flightMockup=1` are absent.
 */
export function LabelDecalMockupPreview() {
  const initial = useMemo(getInitialMockupParams, []);
  const flightEnabled = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('flightMockup') === '1',
    []
  );
  const [state, setState] = useState(initial);
  const [flightDecal, setFlightDecal] = useState<FlightDecalPayload | null>(null);

  useEffect(() => {
    if (initial.mode === null && !flightEnabled) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ mode: LabelMockupMode; landmarkId: string }>).detail;
      if (!detail) return;
      setState({ mode: detail.mode, landmarkId: detail.landmarkId });
    };
    const flightHandler = (ev: Event) => {
      const detail = (ev as CustomEvent<FlightDecalPayload | null>).detail;
      setFlightDecal(detail ?? null);
    };
    window.addEventListener('iasos:mockup-state', handler);
    if (flightEnabled) window.addEventListener('iasos:flight-decal', flightHandler);
    return () => {
      window.removeEventListener('iasos:mockup-state', handler);
      if (flightEnabled) window.removeEventListener('iasos:flight-decal', flightHandler);
    };
  }, [initial.mode, flightEnabled]);

  const specs = useMemo(
    () => (initial.mode === null ? [] : buildAllLandmarkDecalSpecs()),
    [initial.mode]
  );

  // Expose specs to capture script when mockup mode is active
  useEffect(() => {
    if (initial.mode === null) return;
    (window as unknown as { __IASOS_MOCKUP_SPECS__?: LandmarkDecalSpec[] }).__IASOS_MOCKUP_SPECS__ = specs;
    return () => {
      delete (window as unknown as { __IASOS_MOCKUP_SPECS__?: LandmarkDecalSpec[] }).__IASOS_MOCKUP_SPECS__;
    };
  }, [initial.mode, specs]);

  const activeLandmark = specs.find((s) => s.id === state.landmarkId) ?? specs[0];
  const activeMode = flightDecal ? flightDecal.style : state.mode;
  const placement: DecalPlacement | null = flightDecal
    ? {
        pos: flightDecal.pos,
        rot: flightDecal.rot,
        size: flightDecal.size,
        title: flightDecal.title,
        subtitle: flightDecal.subtitle,
        indexCode: flightDecal.indexCode ?? '01',
        tone: flightDecal.tone,
        surfaceLabel: 'Flight-path target surface',
        fontWeight: flightDecal.fontWeight,
        strokeBoost: flightDecal.strokeBoost,
        fillScale: flightDecal.fillScale,
        erosionStrength: flightDecal.erosionStrength,
      }
    : activeLandmark && state.mode && state.mode !== 'ref'
      ? activeLandmark.options[state.mode]
      : null;

  const texture = useMemo(() => {
    if (!placement || !activeMode || activeMode === 'ref') return null;
    return buildDecalTexture(activeMode, placement);
  }, [activeMode, placement]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  if ((initial.mode === null && !flightEnabled) || !placement || !texture || !activeMode || activeMode === 'ref') {
    return null;
  }

  const opacity =
    flightDecal?.opacity ??
    (activeMode === '1'
      ? 0.72
      : activeMode === '2'
        ? 0.68
        : activeMode === '3'
          ? 0.70
          : activeMode === '4'
            ? 0.76
            : 0.70);

  return (
    <mesh
      name={flightDecal ? `flight-decal-mockup-${activeMode}` : `label-decal-mockup-${activeLandmark?.id}-opt${activeMode}`}
      position={placement.pos}
      rotation={placement.rot}
      renderOrder={12}
      raycast={() => {}}
      userData={{ noSmallCull: true }}
    >
      <planeGeometry args={placement.size} />
      <meshStandardMaterial
        map={texture}
        transparent
        opacity={opacity}
        roughness={0.93}
        metalness={0.02}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-4}
        polygonOffsetUnits={-4}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
