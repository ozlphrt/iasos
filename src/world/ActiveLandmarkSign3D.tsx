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

interface LandmarkOverlayFrame {
  visible: boolean;
  key: string;
  title: string;
  era: string;
  labelX: number;
  labelY: number;
  opacity: number;
  scale: number;
  connVisible: boolean;
  connOpacity: number;
  anchorX: number;
  anchorY: number;
  edgeX: number;
  edgeY: number;
}

export const LABEL_MIN_DIST_M = 6;
export const LABEL_READABLE_FADE_START_M = 145;
export const LABEL_READABLE_MAX_DIST_M = 195;
export const LABEL_MAX_DISPLAY_SEC = 10;
export const LABEL_DURATION_FADE_SEC = 0.5;
export const VIEWPORT_SAFE_X = 0.94;
export const VIEWPORT_SAFE_TOP = 0.82;
export const VIEWPORT_SAFE_BOTTOM = -0.84;

let overlayListener: ((frame: LandmarkOverlayFrame) => void) | null = null;
let overlayMeasure: (() => { width: number; height: number }) | null = null;
let overlayTextSetter: ((title: string, era: string) => void) | null = null;

function emitHidden() {
  overlayListener?.({
    visible: false,
    key: '',
    title: '',
    era: '',
    labelX: 0,
    labelY: 0,
    opacity: 0,
    scale: 1,
    connVisible: false,
    connOpacity: 0,
    anchorX: 0,
    anchorY: 0,
    edgeX: 0,
    edgeY: 0,
  });
}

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
 * Caps how long a single landmark label stays on screen: full opacity up to
 * `maxDisplaySec - LABEL_DURATION_FADE_SEC`, smooth fade-out across the final
 * half-second, and strictly 0 at or beyond `maxDisplaySec`.
 */
export function computeLabelDurationFactor(
  visibleSec: number,
  maxDisplaySec = LABEL_MAX_DISPLAY_SEC
): number {
  if (visibleSec <= 0) return 1;
  if (visibleSec >= maxDisplaySec) return 0;
  const fadeStart = Math.max(0, maxDisplaySec - LABEL_DURATION_FADE_SEC);
  if (visibleSec <= fadeStart) return 1;
  return 1 - smoothstep(fadeStart, maxDisplaySec, visibleSec);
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
  'ch01-mausoleum': {
    x: -112,
    roofY: 13.5,
    z: -261,
    subtitle: 'Temple-tomb & arcaded temenos court',
  },
  'ch02-agora': {
    x: 41.9,
    roofY: 12.5,
    z: -10.6,
    subtitle: '62 × 82 m Corinthian civic plaza',
  },
  'ch03-bouleuterion': {
    x: -3.8,
    roofY: 11.5,
    z: 34.8,
    subtitle: 'Open-sky marble council amphitheater',
  },
  'ch04-south-agora': {
    x: 6.2,
    roofY: 12.0,
    z: 72.6,
    subtitle: 'Hecatomnid sanctuary & porticoes',
  },
  'ch05-east-gate': {
    x: 278,
    roofY: 15.0,
    z: 20,
    subtitle: 'Fortifications & Zeus Megistos',
  },
  'ch06-east-harbour': {
    x: 376,
    roofY: 7.5,
    z: 30,
    subtitle: 'Commercial bay · marble & olive oil',
  },
  'ch07-theatre': {
    x: 201,
    roofY: 41.5,
    z: 150,
    subtitle: '25-row stone cavea & stage',
  },
  'ch08-acropolis-housing': {
    x: 156,
    roofY: 56.5,
    z: 286,
    subtitle: 'Terraced homes & medieval Kastron',
  },
  'ch09-mosaics-house': {
    x: 204,
    roofY: 28.5,
    z: 525,
    subtitle: 'Peristyle Villa I & floor mosaics',
  },
  'ch10-demeter': {
    x: 165,
    roofY: 17.5,
    z: 576,
    subtitle: 'Southern headland sanctuary · terracotta votives',
  },
  'ch11-west-harbour': {
    x: 26,
    roofY: 11.0,
    z: 579,
    subtitle: 'Twin breakwaters & Byzantine tower',
  },
  'ch12-bakdakhin': {
    x: 307.3,
    roofY: 17.5,
    z: -825.1,
    subtitle: '2nd–3rd c. CE · Two-storey vaulted tomb',
  },
  'ch13-finale': {
    x: -112,
    roofY: 14.5,
    z: -261,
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

/**
 * Headless R3F tracker projecting the active monument's world anchor into CSS pixel space
 * and pushing zero-rerender updates to <ActiveLandmarkOverlay /> outside <Canvas>, keeping
 * labels razor-sharp and completely unaffected by Depth of Field, Bloom, Grain, or Vignette.
 */
export function ActiveLandmarkSign3D() {
  const historianTourActive = useIasosStore((s) => s.historianTourActive);
  const historianChapterIndex = useIasosStore((s) => s.historianChapterIndex);
  const historianFeatureAudioId = useIasosStore((s) => s.historianFeatureAudioId);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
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
  const visibleSecRef = useRef(0);
  const visibleKeyRef = useRef<string | null>(null);
  const prevProgressRef = useRef(0);

  targetSignRef.current = signData;
  displayedSignRef.current = displayedSign;

  useEffect(() => {
    if (displayedSign === null && signData !== null) {
      animAlphaRef.current = 0;
      pendingSwapKeyRef.current = null;
      visibleSecRef.current = 0;
      visibleKeyRef.current = null;
      setDisplayedSign(signData);
    }
  }, [displayedSign, signData]);

  useEffect(() => {
    if (displayedSign) {
      overlayTextSetter?.(displayedSign.title, displayedSign.era);
    } else {
      emitHidden();
    }
  }, [displayedSign]);

  useEffect(() => {
    return () => {
      emitHidden();
    };
  }, []);

  const scratch = useMemo(
    () => ({
      vAnchor: new THREE.Vector3(),
      vToAnchor: new THREE.Vector3(),
      vCamFwd: new THREE.Vector3(),
      vNdc: new THREE.Vector3(),
    }),
    []
  );

  useFrame(({ camera, size, clock }, delta) => {
    const displayed = displayedSignRef.current;
    if (!displayed || size.width <= 0 || size.height <= 0) {
      visibleSecRef.current = 0;
      visibleKeyRef.current = null;
      emitHidden();
      return;
    }

    const dt = Math.min(delta, 0.1);
    const t = clock.elapsedTime;
    const target = targetSignRef.current;
    const isSwitchingOut = !target || target.key !== displayed.key;

    const curProgress = useIasosStore.getState().droneFlightProgress;
    if (
      historianTourActive &&
      !historianFeatureAudioId &&
      prevProgressRef.current > 0.01 &&
      curProgress < 0.005
    ) {
      visibleSecRef.current = 0;
    }
    prevProgressRef.current = curProgress;

    if (visibleKeyRef.current !== displayed.key) {
      visibleKeyRef.current = displayed.key;
      visibleSecRef.current = 0;
    }

    const { vAnchor, vToAnchor, vCamFwd, vNdc } = scratch;

    vAnchor.set(displayed.x, displayed.roofY + 0.15, displayed.z);
    camera.getWorldDirection(vCamFwd).normalize();
    vToAnchor.copy(vAnchor).sub(camera.position);
    const dist = vToAnchor.length();
    const forwardDist = vToAnchor.dot(vCamFwd);

    vNdc.copy(vAnchor).project(camera);
    const baseReadability = isSwitchingOut
      ? 0
      : computeLabelReadability(dist, forwardDist, vNdc.x, vNdc.y, vNdc.z);

    const isPaused =
      !historianFeatureAudioId && historianTourActive && droneFlightStatus === 'paused';
    if (!isSwitchingOut && !isPaused && (baseReadability > 0.05 || visibleSecRef.current > 0)) {
      visibleSecRef.current = Math.min(LABEL_MAX_DISPLAY_SEC + 1, visibleSecRef.current + dt);
    }

    const durationFactor = computeLabelDurationFactor(visibleSecRef.current);
    const readability = baseReadability * durationFactor;

    if (readability > animAlphaRef.current) {
      animAlphaRef.current = Math.min(readability, animAlphaRef.current + dt / 0.48);
    } else {
      animAlphaRef.current = Math.max(
        readability,
        animAlphaRef.current - dt / (isSwitchingOut ? 0.34 : 0.40)
      );
    }

    if (!isSwitchingOut) {
      animAlphaRef.current = Math.min(animAlphaRef.current, durationFactor);
    }

    if (isSwitchingOut && animAlphaRef.current <= 0.005) {
      const nextKey = target?.key ?? '__none__';
      if (pendingSwapKeyRef.current !== nextKey) {
        pendingSwapKeyRef.current = nextKey;
        animAlphaRef.current = 0;
        visibleSecRef.current = 0;
        visibleKeyRef.current = null;
        setDisplayedSign(target);
      }
      emitHidden();
      return;
    }

    if (!isSwitchingOut) {
      pendingSwapKeyRef.current = null;
    }

    const a = animAlphaRef.current;
    const ease = a * a * (3 - 2 * a);

    if (ease <= 0.002 || forwardDist <= 2.5) {
      emitHidden();
      return;
    }

    const measured = overlayMeasure?.() ?? { width: 320, height: 58 };
    const pillW = Math.max(120, measured.width);
    const pillH = Math.max(40, measured.height);
    const ndcHalfW = Math.min(0.45, pillW / size.width);
    const ndcHalfH = Math.min(0.25, pillH / size.height);
    const scaleAnim = reducedMotion ? 1 : 0.94 + 0.06 * ease;
    const effHalfW = ndcHalfW * scaleAnim;
    const effHalfH = ndcHalfH * scaleAnim;

    const clamped = computeViewportClampedLabelNdc(vNdc.x, vNdc.y, effHalfW, effHalfH);
    const settleY = reducedMotion ? 0 : (1 - ease) * -0.022;
    const hoverY = reducedMotion ? 0 : Math.sin(t * 1.4) * 0.0035 * ease;
    const finalNdcX = clamped.x;
    const finalNdcY = THREE.MathUtils.clamp(
      clamped.y + settleY + hoverY,
      VIEWPORT_SAFE_BOTTOM + effHalfH,
      VIEWPORT_SAFE_TOP - effHalfH
    );

    const anchorX = (vNdc.x * 0.5 + 0.5) * size.width;
    const anchorY = (-vNdc.y * 0.5 + 0.5) * size.height;
    const labelX = (finalNdcX * 0.5 + 0.5) * size.width;
    const labelY = (-finalNdcY * 0.5 + 0.5) * size.height;

    // Short exterior connector anchored strictly to the outside border of the DOM pill
    const relX = anchorX - labelX;
    const relY = anchorY - labelY;
    const halfW = pillW * 0.5 * scaleAnim;
    const halfH = pillH * 0.5 * scaleAnim;
    const tx = Math.abs(relX) > 0.5 ? halfW / Math.abs(relX) : Infinity;
    const ty = Math.abs(relY) > 0.5 ? halfH / Math.abs(relY) : Infinity;
    const tEdge = Math.min(tx, ty);

    let connVisible = false;
    let connOpacity = 0;
    let edgeX = labelX;
    let edgeY = labelY;
    if (tEdge < 1.0) {
      edgeX = labelX + relX * tEdge;
      edgeY = labelY + relY * tEdge;
      const segPx = Math.hypot(edgeX - anchorX, edgeY - anchorY);
      const maxShortPx = Math.max(48, size.height * 0.065);
      connOpacity = ease * computeConnectorOpacityFactor(segPx, maxShortPx);
      connVisible = connOpacity > 0.01 && segPx > 3;
    }

    overlayListener?.({
      visible: true,
      key: displayed.key,
      title: displayed.title,
      era: displayed.era,
      labelX,
      labelY,
      opacity: ease,
      scale: scaleAnim,
      connVisible,
      connOpacity,
      anchorX,
      anchorY,
      edgeX,
      edgeY,
    });
  });

  return null;
}

/**
 * Razor-sharp screen-space DOM/SVG overlay rendered outside <Canvas> so landmark labels
 * are never blurred or degraded by Depth of Field, Bloom, Film Grain, or Vignette.
 */
export function ActiveLandmarkOverlay() {
  const showMap = useIasosStore((s) => s.showMap);
  const showSettings = useIasosStore((s) => s.showSettings);
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const suppressedRef = useRef(false);
  suppressedRef.current = showMap || showSettings || selectedFeatureId !== null;

  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const eraRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<SVGLineElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const sizeCacheRef = useRef({ width: 320, height: 58, key: '' });

  useEffect(() => {
    overlayTextSetter = (title: string, era: string) => {
      if (titleRef.current) titleRef.current.textContent = title;
      if (eraRef.current) eraRef.current.textContent = era;
      if (cardRef.current) {
        const w = cardRef.current.offsetWidth;
        const h = cardRef.current.offsetHeight;
        if (w > 0 && h > 0) {
          sizeCacheRef.current = { width: w, height: h, key: `${title}|${era}` };
        }
      }
    };

    overlayMeasure = () => {
      if (cardRef.current) {
        const w = cardRef.current.offsetWidth;
        const h = cardRef.current.offsetHeight;
        if (w > 0 && h > 0) {
          sizeCacheRef.current.width = w;
          sizeCacheRef.current.height = h;
        }
      }
      return { width: sizeCacheRef.current.width, height: sizeCacheRef.current.height };
    };

    overlayListener = (frame: LandmarkOverlayFrame) => {
      const root = rootRef.current;
      const card = cardRef.current;
      const line = lineRef.current;
      const dot = dotRef.current;
      if (!root || !card || !line || !dot) return;

      if (!frame.visible || suppressedRef.current) {
        root.style.display = 'none';
        return;
      }

      root.style.display = 'block';
      const tk = `${frame.title}|${frame.era}`;
      if (sizeCacheRef.current.key !== tk) {
        if (titleRef.current) titleRef.current.textContent = frame.title;
        if (eraRef.current) eraRef.current.textContent = frame.era;
        sizeCacheRef.current.key = tk;
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        if (w > 0 && h > 0) {
          sizeCacheRef.current.width = w;
          sizeCacheRef.current.height = h;
        }
      }

      card.style.opacity = frame.opacity.toFixed(3);
      card.style.transform = `translate3d(${frame.labelX.toFixed(1)}px, ${frame.labelY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${frame.scale.toFixed(4)})`;

      if (frame.connVisible) {
        const cop = frame.connOpacity.toFixed(3);
        line.setAttribute('x1', frame.anchorX.toFixed(1));
        line.setAttribute('y1', frame.anchorY.toFixed(1));
        line.setAttribute('x2', frame.edgeX.toFixed(1));
        line.setAttribute('y2', frame.edgeY.toFixed(1));
        line.style.opacity = cop;
        line.style.display = 'inline';

        dot.setAttribute('cx', frame.anchorX.toFixed(1));
        dot.setAttribute('cy', frame.anchorY.toFixed(1));
        dot.style.opacity = cop;
        dot.style.display = 'inline';
      } else {
        line.style.display = 'none';
        dot.style.display = 'none';
      }
    };

    return () => {
      overlayListener = null;
      overlayMeasure = null;
      overlayTextSetter = null;
    };
  }, []);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      style={{
        display: 'none',
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 12,
        overflow: 'hidden',
      }}
    >
      <svg
        width="100%"
        height="100%"
        style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
      >
        <line
          ref={lineRef}
          stroke="#e8d7b0"
          strokeWidth={1.5}
          strokeLinecap="round"
          style={{ display: 'none' }}
        />
        <circle
          ref={dotRef}
          r={3.5}
          fill="#e8bf70"
          style={{ display: 'none' }}
        />
      </svg>

      <div
        ref={cardRef}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          background: 'rgba(14, 19, 27, 0.88)',
          border: '1px solid rgba(232, 194, 122, 0.72)',
          borderRadius: 10,
          padding: '8px 18px',
          backdropFilter: 'blur(6px)',
          boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)',
          textAlign: 'center',
          whiteSpace: 'nowrap',
          maxWidth: 'min(88vw, 560px)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
          willChange: 'transform, opacity',
        }}
      >
        <div
          ref={titleRef}
          style={{
            color: '#faf7f0',
            fontSize: 16,
            fontWeight: 700,
            lineHeight: 1.2,
            letterSpacing: '0.01em',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        />
        <div
          ref={eraRef}
          style={{
            color: '#e8bf70',
            fontSize: 11.5,
            fontWeight: 600,
            lineHeight: 1.25,
            marginTop: 2,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        />
      </div>
    </div>
  );
}
