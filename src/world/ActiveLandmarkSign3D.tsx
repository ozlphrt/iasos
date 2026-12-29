import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import { HISTORIAN_TOUR_CHAPTERS } from '../navigation/droneFlightPath.ts';
import { FEATURE_BY_ID } from '../data/siteData.ts';
import { sampleTerrainHeight } from './terrain.ts';

export interface ActiveLandmarkSignData {
  key: string;
  title: string;
  era: string;
  subtitle: string;
  x: number;
  roofY: number;
  z: number;
}

interface ChapterAnchor {
  x: number;
  roofY: number;
  z: number;
  subtitle: string;
}

/**
 * World-space roof/apex anchors for all 12 narrated historian chapters so the minimal
 * floating label hovers cleanly above each active monument.
 */
export const CHAPTER_SIGN_ANCHORS: Record<string, ChapterAnchor> = {
  'ch01-peninsula': {
    x: 148,
    roofY: 56,
    z: 284,
    subtitle: '4,000+ years · Caria, Aegean Coast',
  },
  'ch02-mausoleum': {
    x: -112,
    roofY: 13.5,
    z: -261,
    subtitle: 'Temple-tomb & arcaded temenos court',
  },
  'ch03-agora': {
    x: 34,
    roofY: 12.5,
    z: -18,
    subtitle: '62 × 82 m Corinthian civic plaza',
  },
  'ch04-bouleuterion': {
    x: -4,
    roofY: 12.0,
    z: 36,
    subtitle: 'Laser-surveyed council assembly hall',
  },
  'ch05-south-agora': {
    x: 14,
    roofY: 11.5,
    z: 66,
    subtitle: 'Hecatomnid sanctuary & porticoes',
  },
  'ch06-theatre': {
    x: 201,
    roofY: 41.5,
    z: 150,
    subtitle: 'Cavea carved into acropolis slope',
  },
  'ch07-east-gate': {
    x: 278,
    roofY: 15.0,
    z: 20,
    subtitle: 'Fortifications & Zeus Megistos',
  },
  'ch08-east-harbour': {
    x: 356,
    roofY: 7.5,
    z: 26,
    subtitle: 'Commercial bay · marble & olive oil',
  },
  'ch09-acropolis-housing': {
    x: 156,
    roofY: 56.5,
    z: 286,
    subtitle: 'Terraced homes & medieval Kastron',
  },
  'ch10-mosaics-house': {
    x: 207,
    roofY: 29.5,
    z: 518,
    subtitle: 'Peristyle Villa I & floor mosaics',
  },
  'ch11-west-harbour': {
    x: 26,
    roofY: 11.0,
    z: 579,
    subtitle: 'Twin breakwaters & Byzantine tower',
  },
  'ch12-finale': {
    x: 34,
    roofY: 36.0,
    z: 120,
    subtitle: 'Drone · Walk inside · Listen',
  },
};

/**
 * Pure resolver returning the currently narrated monument's 3D sign descriptor,
 * or `null` when neither the guided tour nor a single-building narration is playing.
 */
export function resolveActiveLandmarkSign(
  tourActive: boolean,
  chapterIndex: number,
  featureAudioId: string | null
): ActiveLandmarkSignData | null {
  if (featureAudioId) {
    const feat = FEATURE_BY_ID.get(featureAudioId);
    if (!feat) return null;
    const ch = HISTORIAN_TOUR_CHAPTERS.find((c) => c.featureIds.includes(featureAudioId));
    const chAnchor = ch ? CHAPTER_SIGN_ANCHORS[ch.id] : undefined;
    const useAnchor = chAnchor && ch && ch.featureIds[0] === featureAudioId;
    const x = useAnchor ? chAnchor.x : feat.center.x;
    const z = useAnchor ? chAnchor.z : feat.center.z;
    const groundY = Math.max(0, feat.baseElevationMeters ?? sampleTerrainHeight(x, z));
    const roofY = useAnchor ? chAnchor.roofY : groundY + 8.5;
    return {
      key: `feat:${featureAudioId}`,
      title: feat.label,
      era: feat.phaseInterval.label,
      subtitle: chAnchor?.subtitle ?? feat.district,
      x,
      roofY,
      z,
    };
  }

  if (tourActive) {
    const idx = Math.max(0, Math.min(HISTORIAN_TOUR_CHAPTERS.length - 1, chapterIndex));
    const ch = HISTORIAN_TOUR_CHAPTERS[idx];
    if (!ch) return null;
    const anchor = CHAPTER_SIGN_ANCHORS[ch.id];
    if (!anchor) return null;
    return {
      key: `ch:${ch.id}`,
      title: ch.title,
      era: ch.era,
      subtitle: anchor.subtitle,
      x: anchor.x,
      roofY: anchor.roofY,
      z: anchor.z,
    };
  }

  return null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 4 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s.trim()}…`;
}

/**
 * Clean, minimal, ultra-legible floating architectural pill label (ZERO glow haze,
 * ZERO waveform clutter, ZERO subtitle noise). Auto-scales large bold title down
 * smoothly from 74px to 56px only when a long monument name requires it.
 */
function createPlaqueTexture(data: ActiveLandmarkSignData): THREE.CanvasTexture {
  const W = 1024;
  const H = 240;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, W, H);

  const padX = 24;
  const padY = 20;
  const cardW = W - padX * 2;
  const cardH = H - padY * 2;

  drawRoundedRect(ctx, padX, padY, cardW, cardH, 32);
  ctx.fillStyle = 'rgba(14, 19, 27, 0.86)';
  ctx.fill();

  ctx.strokeStyle = 'rgba(232, 194, 122, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const maxTextW = cardW - 96;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Auto-fit bold title from 74px down to 56px for crisp readability with zero crowding
  let titleSize = 74;
  ctx.font = `700 ${titleSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
  while (titleSize > 56 && ctx.measureText(data.title).width > maxTextW) {
    titleSize -= 2;
    ctx.font = `700 ${titleSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
  }
  ctx.fillStyle = '#faf7f0';
  ctx.fillText(fitText(ctx, data.title, maxTextW), W / 2, H / 2 - 26);

  ctx.fillStyle = '#e8bf70';
  ctx.font = '600 36px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(fitText(ctx, data.era, maxTextW), W / 2, H / 2 + 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Clean minimal architectural label & subtle matte hairline stem floating above the
 * monument currently narrated by the female historian.
 */
export function ActiveLandmarkSign3D() {
  const historianTourActive = useIasosStore((s) => s.historianTourActive);
  const historianChapterIndex = useIasosStore((s) => s.historianChapterIndex);
  const historianFeatureAudioId = useIasosStore((s) => s.historianFeatureAudioId);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);

  const signData = useMemo(
    () =>
      resolveActiveLandmarkSign(
        historianTourActive,
        historianChapterIndex,
        historianFeatureAudioId
      ),
    [historianTourActive, historianChapterIndex, historianFeatureAudioId]
  );

  const groupRef = useRef<THREE.Group>(null);
  const spriteRef = useRef<THREE.Sprite>(null);
  const stemRef = useRef<THREE.Mesh>(null);
  const dotRef = useRef<THREE.Mesh>(null);
  const fadeProgressRef = useRef(0);
  const lastKeyRef = useRef<string | null>(null);

  const plaqueTex = useMemo(() => {
    if (!signData || typeof document === 'undefined') return null;
    return createPlaqueTexture(signData);
  }, [signData]);

  useEffect(() => {
    return () => {
      plaqueTex?.dispose();
    };
  }, [plaqueTex]);

  const stemMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#e8d7b0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    []
  );

  useEffect(() => {
    return () => {
      stemMat.dispose();
    };
  }, [stemMat]);

  useFrame(({ camera, clock }, delta) => {
    const dt = Math.min(delta, 0.1);
    const t = clock.elapsedTime;
    const key = signData?.key ?? null;
    if (key !== lastKeyRef.current) {
      lastKeyRef.current = key;
      fadeProgressRef.current = 0;
    }

    if (!signData || !groupRef.current) return;

    fadeProgressRef.current = Math.min(1, fadeProgressRef.current + dt / 0.5);
    const ease = 1 - Math.pow(1 - fadeProgressRef.current, 3);
    const bob = reducedMotion ? 0 : Math.sin(t * 1.9) * 0.40;
    const riseOffset = (1 - ease) * 2.0;

    const dist = Math.hypot(
      camera.position.x - signData.x,
      camera.position.y - (signData.roofY + 12),
      camera.position.z - signData.z
    );
    const plaqueW = Math.max(16, Math.min(60, dist * 0.27)) * (0.90 + 0.10 * ease);
    const plaqueH = plaqueW * (240 / 1024);
    const labelCenterY = 12.5 + bob + riseOffset;
    const stemHeight = Math.max(1, labelCenterY - plaqueH * 0.5);

    stemMat.opacity = 0.45 * ease;

    if (stemRef.current) {
      stemRef.current.position.set(0, stemHeight * 0.5, 0);
      stemRef.current.scale.set(1, stemHeight / 10, 1);
    }

    if (dotRef.current) {
      dotRef.current.scale.setScalar(ease);
    }

    if (spriteRef.current) {
      spriteRef.current.position.set(0, labelCenterY, 0);
      spriteRef.current.scale.set(plaqueW, plaqueH, 1);
      const sm = spriteRef.current.material as THREE.SpriteMaterial;
      sm.opacity = ease;
    }
  });

  if (!signData || !plaqueTex) return null;

  return (
    <group
      ref={groupRef}
      name="active-landmark-sign-3d"
      position={[signData.x, signData.roofY, signData.z]}
    >
      {/* Subtle matte hairline architectural stem connecting monument roof to label */}
      <mesh ref={stemRef} position={[0, 5, 0]} material={stemMat} renderOrder={9}>
        <cylinderGeometry args={[0.07, 0.07, 10, 8]} />
      </mesh>

      {/* Small crisp roof anchor sphere */}
      <mesh ref={dotRef} position={[0, 0.2, 0]} renderOrder={10}>
        <sphereGeometry args={[0.42, 12, 10]} />
        <meshBasicMaterial color="#e8bf70" transparent opacity={0.9} depthWrite={false} />
      </mesh>

      {/* Clean high-DPI minimal billboarded label */}
      <sprite ref={spriteRef} renderOrder={11}>
        <spriteMaterial
          map={plaqueTex}
          transparent
          opacity={1}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}
