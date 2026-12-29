import { useEffect, useMemo, useRef, useState } from 'react';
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

export const LABEL_MIN_DIST_M = 6;
export const LABEL_READABLE_FADE_START_M = 145;
export const LABEL_READABLE_MAX_DIST_M = 195;
export const VIEWPORT_SAFE_X = 0.94;
export const VIEWPORT_SAFE_TOP = 0.82;
export const VIEWPORT_SAFE_BOTTOM = -0.84;

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes [0..1] readability visibility from camera distance, front-plane depth,
 * and anchor NDC coordinates so labels only display when close enough to read and in view.
 */
export function computeLabelReadability(
  dist: number,
  forwardDist: number,
  anchorNdcX: number,
  anchorNdcY: number,
  anchorNdcZ: number
): number {
  if (
    forwardDist <= 2.5 ||
    anchorNdcZ >= 1.0 ||
    dist >= LABEL_READABLE_MAX_DIST_M ||
    dist <= 3.0
  ) {
    return 0;
  }
  const nearFade = smoothstep(3.0, LABEL_MIN_DIST_M, dist);
  const farFade = 1 - smoothstep(LABEL_READABLE_FADE_START_M, LABEL_READABLE_MAX_DIST_M, dist);
  const edgeExcess = Math.max(Math.abs(anchorNdcX) - 1.06, Math.abs(anchorNdcY) - 1.04, 0);
  const frustumFade = 1 - smoothstep(0, 0.24, edgeExcess);
  return nearFade * farFade * frustumFade;
}

/**
 * Places a label just outside the monument anchor and clamps it strictly within the safe
 * viewport NDC box (keeping margins clear of HUD bars and screen edges).
 */
export function computeViewportClampedLabelNdc(
  anchorNdcX: number,
  anchorNdcY: number,
  ndcHalfW: number,
  ndcHalfH: number
): { x: number; y: number; wasClamped: boolean } {
  const outX = Math.max(-0.045, Math.min(0.045, anchorNdcX * 0.12));
  const idealX = anchorNdcX + outX;
  const idealY = anchorNdcY + 0.048 + ndcHalfH;

  const minX = -VIEWPORT_SAFE_X + ndcHalfW;
  const maxX = VIEWPORT_SAFE_X - ndcHalfW;
  const minY = VIEWPORT_SAFE_BOTTOM + ndcHalfH;
  const maxY = VIEWPORT_SAFE_TOP - ndcHalfH;

  const x = minX <= maxX ? Math.max(minX, Math.min(maxX, idealX)) : 0;
  const y =
    minY <= maxY
      ? Math.max(minY, Math.min(maxY, idealY))
      : (VIEWPORT_SAFE_TOP + VIEWPORT_SAFE_BOTTOM) * 0.5;

  return {
    x,
    y,
    wasClamped: Math.abs(x - idealX) > 1e-4 || Math.abs(y - idealY) > 1e-4,
  };
}

/**
 * Smoothly fades out the hairline connector if viewport clamping pulls a label further
 * than `maxShortLen` away from its anchor so long tethers never stretch across the screen.
 */
export function computeConnectorOpacityFactor(segLen: number, maxShortLen: number): number {
  if (segLen <= 0.01 || maxShortLen <= 0) return 0;
  if (segLen <= maxShortLen) return 1;
  return 1 - smoothstep(maxShortLen, maxShortLen * 1.75, segLen);
}

/**
 * World-space roof/apex anchors for all 12 narrated historian chapters so the minimal
 * floating label hovers cleanly outside each active monument.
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
 * ZERO waveform clutter, ZERO subtitle noise). Dynamically widens the pill to fit
 * long monument titles cleanly without ellipsis truncation.
 */
function createPlaqueTexture(data: ActiveLandmarkSignData): { texture: THREE.CanvasTexture; aspect: number } {
  const H = 240;
  const padX = 24;
  const padY = 20;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d')!;
  mctx.font = '700 70px system-ui, -apple-system, Segoe UI, sans-serif';
  const titleW = mctx.measureText(data.title).width;
  mctx.font = '600 36px system-ui, -apple-system, Segoe UI, sans-serif';
  const eraW = mctx.measureText(data.era).width;

  const rawW = Math.max(960, Math.min(1680, Math.ceil(Math.max(titleW, eraW) + 168)));
  const W = Math.ceil(rawW / 8) * 8;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, W, H);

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

  let titleSize = 70;
  ctx.font = `700 ${titleSize}px system-ui, -apple-system, Segoe UI, sans-serif`;
  while (titleSize > 44 && ctx.measureText(data.title).width > maxTextW) {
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
  return { texture: tex, aspect: W / H };
}

/**
 * Viewport-clamped, readable-range 3D monument label with a short exterior hairline pin
 * and subtle C1 ease-in / ease-out transitions across range, frustum, and chapters.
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

  const [displayedSign, setDisplayedSign] = useState<ActiveLandmarkSignData | null>(signData);
  const targetSignRef = useRef<ActiveLandmarkSignData | null>(signData);
  const displayedSignRef = useRef<ActiveLandmarkSignData | null>(displayedSign);
  const animAlphaRef = useRef(0);
  const pendingSwapKeyRef = useRef<string | null>(null);

  targetSignRef.current = signData;
  displayedSignRef.current = displayedSign;

  useEffect(() => {
    if (displayedSign === null && signData !== null) {
      animAlphaRef.current = 0;
      pendingSwapKeyRef.current = null;
      setDisplayedSign(signData);
    }
  }, [displayedSign, signData]);

  const groupRef = useRef<THREE.Group>(null);
  const spriteRef = useRef<THREE.Sprite>(null);
  const stemRef = useRef<THREE.Mesh>(null);
  const dotRef = useRef<THREE.Mesh>(null);

  const plaque = useMemo(() => {
    if (!displayedSign || typeof document === 'undefined') return null;
    return createPlaqueTexture(displayedSign);
  }, [displayedSign]);
  const plaqueAspectRef = useRef(1024 / 240);
  plaqueAspectRef.current = plaque?.aspect ?? 1024 / 240;

  useEffect(() => {
    return () => {
      plaque?.texture.dispose();
    };
  }, [plaque]);

  const stemMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#e8d7b0',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
      }),
    []
  );

  const dotMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#e8bf70',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
      }),
    []
  );

  useEffect(() => {
    return () => {
      stemMat.dispose();
      dotMat.dispose();
    };
  }, [stemMat, dotMat]);

  const scratch = useMemo(
    () => ({
      vAnchor: new THREE.Vector3(),
      vToAnchor: new THREE.Vector3(),
      vCamFwd: new THREE.Vector3(),
      vCamRight: new THREE.Vector3(),
      vCamUp: new THREE.Vector3(),
      vNdc: new THREE.Vector3(),
      vLabelWorld: new THREE.Vector3(),
      vEdgeWorld: new THREE.Vector3(),
      vStemDir: new THREE.Vector3(),
      vStemMid: new THREE.Vector3(),
      vUpAxis: new THREE.Vector3(0, 1, 0),
      qStem: new THREE.Quaternion(),
    }),
    []
  );

  useFrame(({ camera, clock }, delta) => {
    const group = groupRef.current;
    const displayed = displayedSignRef.current;
    if (!group || !displayed) return;

    const dt = Math.min(delta, 0.1);
    const t = clock.elapsedTime;
    const target = targetSignRef.current;
    const isSwitchingOut = !target || target.key !== displayed.key;

    const {
      vAnchor,
      vToAnchor,
      vCamFwd,
      vCamRight,
      vCamUp,
      vNdc,
      vLabelWorld,
      vEdgeWorld,
      vStemDir,
      vStemMid,
      vUpAxis,
      qStem,
    } = scratch;

    vAnchor.set(displayed.x, displayed.roofY + 0.15, displayed.z);
    vCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    vCamUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    camera.getWorldDirection(vCamFwd).normalize();

    vToAnchor.copy(vAnchor).sub(camera.position);
    const dist = vToAnchor.length();
    const forwardDist = vToAnchor.dot(vCamFwd);

    vNdc.copy(vAnchor).project(camera);
    const readability = isSwitchingOut
      ? 0
      : computeLabelReadability(dist, forwardDist, vNdc.x, vNdc.y, vNdc.z);

    if (readability > animAlphaRef.current) {
      animAlphaRef.current = Math.min(readability, animAlphaRef.current + dt / 0.48);
    } else {
      animAlphaRef.current = Math.max(
        readability,
        animAlphaRef.current - dt / (isSwitchingOut ? 0.34 : 0.40)
      );
    }

    if (isSwitchingOut && animAlphaRef.current <= 0.005) {
      const nextKey = target?.key ?? '__none__';
      if (pendingSwapKeyRef.current !== nextKey) {
        pendingSwapKeyRef.current = nextKey;
        animAlphaRef.current = 0;
        setDisplayedSign(target);
      }
      group.visible = false;
      return;
    }

    if (!isSwitchingOut) {
      pendingSwapKeyRef.current = null;
    }

    const a = animAlphaRef.current;
    const ease = a * a * (3 - 2 * a);

    if (ease <= 0.002 || forwardDist <= 2.5) {
      group.visible = false;
      return;
    }

    group.visible = true;

    const depth = Math.max(3, forwardDist);
    const persp = camera as THREE.PerspectiveCamera;
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 62);
    const aspect = persp.aspect || 1.6;
    const viewHalfH = depth * Math.tan(fovRad * 0.5);
    const viewHalfW = viewHalfH * aspect;

    // Screen-relative crisp plaque sizing across readable distance band
    const distT = THREE.MathUtils.clamp((dist - 25) / 145, 0, 1);
    const ndcH = THREE.MathUtils.lerp(0.148, 0.104, distT);
    const plaqueAspect = plaqueAspectRef.current;
    let ndcHalfH = ndcH * 0.5;
    let ndcHalfW = (ndcHalfH * plaqueAspect) / aspect;
    if (ndcHalfW > 0.44) {
      const s = 0.44 / ndcHalfW;
      ndcHalfW *= s;
      ndcHalfH *= s;
    }

    const scaleAnim = reducedMotion ? 1 : 0.94 + 0.06 * ease;
    const effHalfW = ndcHalfW * scaleAnim;
    const effHalfH = ndcHalfH * scaleAnim;
    const plaqueW = effHalfW * 2 * viewHalfW;
    const plaqueH = effHalfH * 2 * viewHalfH;

    const clamped = computeViewportClampedLabelNdc(vNdc.x, vNdc.y, effHalfW, effHalfH);
    const settleY = reducedMotion ? 0 : (1 - ease) * -0.022;
    const hoverY = reducedMotion ? 0 : Math.sin(t * 1.4) * 0.0035 * ease;
    const finalNdcX = clamped.x;
    const finalNdcY = THREE.MathUtils.clamp(
      clamped.y + settleY + hoverY,
      VIEWPORT_SAFE_BOTTOM + effHalfH,
      VIEWPORT_SAFE_TOP - effHalfH
    );

    vLabelWorld
      .copy(camera.position)
      .addScaledVector(vCamFwd, depth)
      .addScaledVector(vCamRight, finalNdcX * viewHalfW)
      .addScaledVector(vCamUp, finalNdcY * viewHalfH);

    if (spriteRef.current) {
      spriteRef.current.position.copy(vLabelWorld);
      spriteRef.current.scale.set(plaqueW, plaqueH, 1);
      const sm = spriteRef.current.material as THREE.SpriteMaterial;
      sm.opacity = ease;
    }

    // Short exterior connector anchored strictly to the outside border of the plaque
    vStemDir.copy(vAnchor).sub(vLabelWorld);
    const relX = vStemDir.dot(vCamRight);
    const relY = vStemDir.dot(vCamUp);
    const boxHalfW = plaqueW * 0.45;
    const boxHalfH = plaqueH * 0.41;
    const tx = Math.abs(relX) > 1e-4 ? boxHalfW / Math.abs(relX) : Infinity;
    const ty = Math.abs(relY) > 1e-4 ? boxHalfH / Math.abs(relY) : Infinity;
    const tEdge = Math.min(tx, ty);

    if (tEdge >= 1.0) {
      stemMat.opacity = 0;
      dotMat.opacity = 0;
      if (stemRef.current) stemRef.current.visible = false;
      if (dotRef.current) dotRef.current.visible = false;
      return;
    }

    vEdgeWorld
      .copy(vLabelWorld)
      .addScaledVector(vCamRight, relX * tEdge)
      .addScaledVector(vCamUp, relY * tEdge);
    vStemDir.copy(vEdgeWorld).sub(vAnchor);
    const segLen = vStemDir.length();
    const maxShortLen = viewHalfH * 0.11;
    const connFade = computeConnectorOpacityFactor(segLen, maxShortLen);

    stemMat.opacity = 0.52 * ease * connFade;
    dotMat.opacity = 0.88 * ease * connFade;

    if (stemRef.current) {
      if (stemMat.opacity > 0.01 && segLen > 0.02) {
        vStemDir.divideScalar(segLen);
        vStemMid.copy(vAnchor).add(vEdgeWorld).multiplyScalar(0.5);
        qStem.setFromUnitVectors(vUpAxis, vStemDir);
        const stemRadius = Math.max(0.035, viewHalfH * 0.0022);
        stemRef.current.position.copy(vStemMid);
        stemRef.current.quaternion.copy(qStem);
        stemRef.current.scale.set(stemRadius, segLen, stemRadius);
        stemRef.current.visible = true;
      } else {
        stemRef.current.visible = false;
      }
    }

    if (dotRef.current) {
      if (dotMat.opacity > 0.01) {
        dotRef.current.position.copy(vAnchor);
        dotRef.current.scale.setScalar(Math.max(0.12, viewHalfH * 0.0055) * ease);
        dotRef.current.visible = true;
      } else {
        dotRef.current.visible = false;
      }
    }
  });

  if (!displayedSign || !plaque) return null;

  return (
    <group ref={groupRef} name="active-landmark-sign-3d">
      <mesh
        ref={stemRef}
        material={stemMat}
        renderOrder={9}
        frustumCulled={false}
      >
        <cylinderGeometry args={[1, 1, 1, 8]} />
      </mesh>

      <mesh
        ref={dotRef}
        material={dotMat}
        renderOrder={10}
        frustumCulled={false}
      >
        <sphereGeometry args={[1, 12, 10]} />
      </mesh>

      <sprite ref={spriteRef} renderOrder={11} frustumCulled={false}>
        <spriteMaterial
          map={plaque.texture}
          transparent
          opacity={0}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}
