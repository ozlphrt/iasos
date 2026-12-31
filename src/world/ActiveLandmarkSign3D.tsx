import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import { HISTORIAN_TOUR_CHAPTERS } from '../navigation/droneFlightPath.ts';
import { FEATURE_BY_ID } from '../data/siteData.ts';
import { createBeveledBoxGeometry } from './architecturalGeometries.ts';
import { markShadowMapDirty } from './SceneLighting.tsx';
import { sampleTerrainHeight } from './terrain.ts';
import { ArchitecturalLandmarkDecals } from './ArchitecturalLandmarkDecals.tsx';

export interface OccluderEntry {
  obj: THREE.Mesh;
  box: THREE.Box3;
}

export const OCCLUSION_ANCHOR_CLEARANCE_M = 1.2;

const _occHitPt = new THREE.Vector3();
const _occDir = new THREE.Vector3();
const OCCLUDER_SKIP_NAMES = new Set([
  'foliage-instanced',
  'sky-dome',
  'godrays-sun-emitter',
  'terrain-peninsula-glo30',
  'terrain-distant-glo30',
  'aegean-sea',
  'feature-phase-late',
]);

/**
 * Samples terrain height along `origin -> target` to detect hills/ridges blocking line of sight
 * without raycasting the dense peninsula terrain mesh.
 */
export function isRayBlockedByTerrain(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  sampleHeight: (x: number, z: number) => number,
  steps = 12
): boolean {
  const n = Math.max(2, steps);
  for (let i = 0; i < n; i++) {
    const t = 0.08 + (i / (n - 1)) * 0.84;
    const px = origin.x + (target.x - origin.x) * t;
    const py = origin.y + (target.y - origin.y) * t;
    const pz = origin.z + (target.z - origin.z) * t;
    if (sampleHeight(px, pz) > py + 0.35) {
      return true;
    }
  }
  return false;
}

/**
 * Broadphase world-Box3 + narrowphase mesh raycast check returning `true` when any solid
 * architecture or terrain lies strictly between `origin` and `target` (minus anchor clearance).
 */
export function isRayBlockedByOccluders(
  raycaster: THREE.Raycaster,
  origin: THREE.Vector3,
  target: THREE.Vector3,
  occluders: readonly OccluderEntry[],
  sampleHeight?: (x: number, z: number) => number
): boolean {
  _occDir.copy(target).sub(origin);
  const dist = _occDir.length();
  if (dist <= OCCLUSION_ANCHOR_CLEARANCE_M + 0.25) return false;
  if (sampleHeight && isRayBlockedByTerrain(origin, target, sampleHeight)) return true;

  _occDir.multiplyScalar(1 / dist);
  raycaster.set(origin, _occDir);
  raycaster.near = 0.15;
  raycaster.far = dist - OCCLUSION_ANCHOR_CLEARANCE_M;
  const maxDistSq = raycaster.far * raycaster.far;

  for (let i = 0; i < occluders.length; i++) {
    const entry = occluders[i];
    if (!entry.obj.visible) continue;
    if (!entry.box.containsPoint(origin)) {
      if (!raycaster.ray.intersectBox(entry.box, _occHitPt)) continue;
      if (_occHitPt.distanceToSquared(origin) > maxDistSq) continue;
    }
    const hits = raycaster.intersectObject(entry.obj, false);
    if (hits.length > 0 && hits[0].distance >= raycaster.near && hits[0].distance <= raycaster.far) {
      return true;
    }
  }
  return false;
}

function isMaterialOpaqueOccluder(mat: THREE.Material | undefined): boolean {
  if (!mat) return false;
  if ('wireframe' in mat && (mat as THREE.MeshStandardMaterial).wireframe) return false;
  if (mat.depthWrite === false) return false;
  if (mat.transparent && mat.opacity < 0.85) return false;
  return true;
}

/**
 * Collects opaque architectural meshes (walls, pillars, arches, roofs, houses) with world-space
 * bounding boxes for fast landmark-label occlusion tests.
 */
export function collectOccluderEntries(root: THREE.Object3D): OccluderEntry[] {
  const out: OccluderEntry[] = [];
  const walk = (node: THREE.Object3D) => {
    if (!node.visible || OCCLUDER_SKIP_NAMES.has(node.name)) return;
    const mesh = node as THREE.Mesh & { isInstancedMesh?: boolean; boundingBox?: THREE.Box3 | null };
    if (mesh.isMesh && mesh.geometry) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (mats.some(isMaterialOpaqueOccluder)) {
        mesh.updateWorldMatrix(true, false);
        let localBox: THREE.Box3 | null = null;
        if (mesh.isInstancedMesh) {
          const im = mesh as THREE.InstancedMesh;
          if (!im.boundingBox) im.computeBoundingBox();
          localBox = im.boundingBox;
        } else {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          localBox = mesh.geometry.boundingBox;
        }
        if (localBox && !localBox.isEmpty()) {
          const box = localBox.clone().applyMatrix4(mesh.matrixWorld);
          if (
            Number.isFinite(box.min.x) &&
            Number.isFinite(box.min.y) &&
            Number.isFinite(box.min.z) &&
            Number.isFinite(box.max.x) &&
            Number.isFinite(box.max.y) &&
            Number.isFinite(box.max.z)
          ) {
            out.push({ obj: mesh, box });
          }
        }
      }
    }
    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i]);
    }
  };
  walk(root);
  return out;
}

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
export const LABEL_MAX_DISPLAY_SEC = 10;
export const LABEL_DURATION_FADE_SEC = 0.5;
export const VIEWPORT_SAFE_X = 0.94;
export const VIEWPORT_SAFE_TOP = 0.82;
export const VIEWPORT_SAFE_BOTTOM = -0.84;

function createPlaqueFaceTexture(title: string, era: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Matte obsidian-basalt face seamlessly matched to the 3D monolith slab
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#141923');
  bg.addColorStop(1, '#10151e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 2048, 512);

  // Bold geometric sans-serif monument title in uppercase
  const upperTitle = title.toUpperCase();
  const maxTextW = 1800;
  let titlePx = 176;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  while (titlePx > 72) {
    ctx.font = `700 ${titlePx}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    if (ctx.measureText(upperTitle).width <= maxTextW) break;
    titlePx -= 4;
  }
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(upperTitle, 1024, 220);

  // Clean warm anodized-gold era subtitle
  let eraPx = 76;
  while (eraPx > 42) {
    ctx.font = `600 ${eraPx}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    if (ctx.measureText(era).width <= maxTextW) break;
    eraPx -= 2;
  }
  ctx.fillStyle = '#e2be76';
  ctx.fillText(era, 1024, 374);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function wrapAngleRad(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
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
  'ch05-theatre': {
    x: 201,
    roofY: 41.5,
    z: 150,
    subtitle: '25-row stone cavea & stage',
  },
  'ch06-east-gate': {
    x: 278,
    roofY: 15.0,
    z: 20,
    subtitle: 'Fortifications & Zeus Megistos',
  },
  'ch07-east-harbour': {
    x: 376,
    roofY: 7.5,
    z: 30,
    subtitle: 'Commercial bay · marble & olive oil',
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
 * Physical 3D floating architectural plaque rendered inside the WebGL scene graph:
 * reflects sunlight & sky environment on its beveled bronze frame, casts real shadows
 * onto monuments below, and is automatically occluded per-pixel by walls, pillars,
 * arches, roofs, and terrain via the hardware depth buffer.
 */
/**
 * Production landmark labels use the approved semi-transparent architectural surface decals
 * (`ArchitecturalLandmarkDecals`). The legacy Floating Obsidian Monolith is retained strictly
 * for `?labelMockup=ref` visual comparison captures.
 */
export function ActiveLandmarkSign3D() {
  const isLegacyRefMode = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('labelMockup') === 'ref',
    []
  );
  if (isLegacyRefMode) return <LegacyFloatingPlaque3D />;
  return <ArchitecturalLandmarkDecals />;
}

function LegacyFloatingPlaque3D() {
  const historianTourActive = useIasosStore((s) => s.historianTourActive);
  const historianChapterIndex = useIasosStore((s) => s.historianChapterIndex);
  const historianFeatureAudioId = useIasosStore((s) => s.historianFeatureAudioId);
  const droneFlightStatus = useIasosStore((s) => s.droneFlightStatus);
  const showMap = useIasosStore((s) => s.showMap);
  const showSettings = useIasosStore((s) => s.showSettings);
  const selectedFeatureId = useIasosStore((s) => s.selectedFeatureId);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);

  // Isolated URL-gated mockup hook: 100% no-op unless `?labelMockup=` or `?flightMockup=1` is present
  const [mockupOverride, setMockupOverride] = useState<{ mode: string | null; landmarkId: string }>(() => {
    if (typeof window === 'undefined') return { mode: null, landmarkId: '' };
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('flightMockup') === '1' ? 'flight' : params.get('labelMockup');
    return { mode, landmarkId: params.get('mockupLandmark') || 'ch01-mausoleum' };
  });
  useEffect(() => {
    if (!mockupOverride.mode) return;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ mode: string | null; landmarkId: string }>).detail;
      if (!detail) return;
      setMockupOverride({ mode: detail.mode, landmarkId: detail.landmarkId });
    };
    window.addEventListener('iasos:mockup-state', handler);
    return () => window.removeEventListener('iasos:mockup-state', handler);
  }, [mockupOverride.mode !== null]);

  const suppressed = showMap || showSettings || selectedFeatureId !== null;
  const suppressedRef = useRef(suppressed);
  suppressedRef.current = suppressed;

  const signData = useMemo(() => {
    if (mockupOverride.mode && mockupOverride.mode !== 'ref') return null;
    if (mockupOverride.mode === 'ref') {
      const chIdx = HISTORIAN_TOUR_CHAPTERS.findIndex((c) => c.id === mockupOverride.landmarkId);
      if (chIdx >= 0) return resolveActiveLandmarkSign(true, chIdx, null);
    }
    return resolveActiveLandmarkSign(
      historianTourActive,
      historianChapterIndex,
      historianFeatureAudioId
    );
  }, [historianTourActive, historianChapterIndex, historianFeatureAudioId, mockupOverride]);

  const [displayedSign, setDisplayedSign] = useState<ActiveLandmarkSignData | null>(signData);
  const groupRef = useRef<THREE.Group>(null);
  const targetSignRef = useRef<ActiveLandmarkSignData | null>(signData);
  const displayedSignRef = useRef<ActiveLandmarkSignData | null>(displayedSign);
  const animAlphaRef = useRef(0);
  const pendingSwapKeyRef = useRef<string | null>(null);
  const visibleSecRef = useRef(0);
  const visibleKeyRef = useRef<string | null>(null);
  const prevProgressRef = useRef(0);
  const yawInitializedRef = useRef(false);
  const prevVisibleRef = useRef(false);
  const lastShadowScaleRef = useRef(1);
  const lastTransparentRef = useRef(false);

  targetSignRef.current = signData;
  displayedSignRef.current = displayedSign;

  const geos = useMemo(
    () => ({
      slabGeo: createBeveledBoxGeometry(15.2, 4.1, 0.56, 0.12, 3),
      faceGeo: new THREE.PlaneGeometry(14.5, 3.68),
      goldBarGeo: new THREE.BoxGeometry(13.5, 0.12, 0.08),
      pinGeo: new THREE.CylinderGeometry(0.065, 0.065, 2.2, 12),
      tipGeo: new THREE.OctahedronGeometry(0.24, 0),
    }),
    []
  );

  const mats = useMemo(
    () => ({
      obsidianMat: new THREE.MeshStandardMaterial({
        color: '#141923',
        metalness: 0.16,
        roughness: 0.58,
        envMapIntensity: 0.78,
      }),
      goldMat: new THREE.MeshStandardMaterial({
        color: '#d6a95c',
        metalness: 0.85,
        roughness: 0.28,
        envMapIntensity: 1.15,
      }),
      faceMat: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.60,
        metalness: 0.06,
        envMapIntensity: 0.60,
        emissive: '#ffffff',
        emissiveIntensity: 0.44,
      }),
    }),
    []
  );

  useEffect(() => {
    return () => {
      geos.slabGeo.dispose();
      geos.faceGeo.dispose();
      geos.goldBarGeo.dispose();
      geos.pinGeo.dispose();
      geos.tipGeo.dispose();
      mats.obsidianMat.dispose();
      mats.goldMat.dispose();
      if (mats.faceMat.map) mats.faceMat.map.dispose();
      mats.faceMat.dispose();
    };
  }, [geos, mats]);

  useEffect(() => {
    if (displayedSign === null && signData !== null) {
      animAlphaRef.current = 0;
      pendingSwapKeyRef.current = null;
      visibleSecRef.current = 0;
      visibleKeyRef.current = null;
      yawInitializedRef.current = false;
      setDisplayedSign(signData);
    }
  }, [displayedSign, signData]);

  useEffect(() => {
    const oldTex = mats.faceMat.map;
    if (displayedSign) {
      const nextTex = createPlaqueFaceTexture(displayedSign.title, displayedSign.era);
      mats.faceMat.map = nextTex;
      mats.faceMat.emissiveMap = nextTex;
      mats.faceMat.needsUpdate = true;
      yawInitializedRef.current = false;
      markShadowMapDirty();
    } else {
      mats.faceMat.map = null;
      mats.faceMat.emissiveMap = null;
      mats.faceMat.needsUpdate = true;
    }
    if (oldTex) oldTex.dispose();
  }, [displayedSign, mats]);

  const scratch = useMemo(
    () => ({
      vAnchor: new THREE.Vector3(),
      vToAnchor: new THREE.Vector3(),
      vCamFwd: new THREE.Vector3(),
      vNdc: new THREE.Vector3(),
    }),
    []
  );

  useFrame(({ camera, clock }, delta) => {
    const group = groupRef.current;
    const displayed = displayedSignRef.current;
    if (!group || !displayed) {
      if (group && group.visible) {
        group.visible = false;
        markShadowMapDirty();
      }
      prevVisibleRef.current = false;
      visibleSecRef.current = 0;
      visibleKeyRef.current = null;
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
      : mockupOverride.mode === 'ref'
        ? 1
        : computeLabelReadability(dist, forwardDist, vNdc.x, vNdc.y, vNdc.z);

    const isPaused =
      !historianFeatureAudioId && historianTourActive && droneFlightStatus === 'paused';
    if (!isSwitchingOut && !isPaused && !suppressedRef.current && (baseReadability > 0.05 || visibleSecRef.current > 0)) {
      visibleSecRef.current = Math.min(LABEL_MAX_DISPLAY_SEC + 1, visibleSecRef.current + dt);
    }

    const durationFactor = mockupOverride.mode === 'ref' ? 1 : computeLabelDurationFactor(visibleSecRef.current);
    const readability = suppressedRef.current ? 0 : baseReadability * durationFactor;

    if (mockupOverride.mode === 'ref' && !isSwitchingOut) {
      animAlphaRef.current = readability;
    } else if (readability > animAlphaRef.current) {
      animAlphaRef.current = Math.min(readability, animAlphaRef.current + dt / 0.35);
    } else {
      animAlphaRef.current = Math.max(
        readability,
        animAlphaRef.current - dt / (isSwitchingOut ? 0.30 : 0.36)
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
        yawInitializedRef.current = false;
        setDisplayedSign(target);
      }
      if (group.visible) {
        group.visible = false;
        markShadowMapDirty();
      }
      prevVisibleRef.current = false;
      return;
    }

    if (!isSwitchingOut) {
      pendingSwapKeyRef.current = null;
    }

    const a = animAlphaRef.current;
    const ease = a * a * (3 - 2 * a);
    const isVisible = ease > 0.01 && !suppressedRef.current && forwardDist > 2.5;

    if (group.visible !== isVisible) {
      group.visible = isVisible;
      markShadowMapDirty();
    }
    prevVisibleRef.current = isVisible;
    if (!isVisible) return;

    // Large minimalist scale from medium/far distance while keeping close arch framing crisp
    const worldScale = THREE.MathUtils.clamp(dist / 36, 0.72, 3.8);
    if (Math.abs(worldScale - lastShadowScaleRef.current) > 0.15) {
      lastShadowScaleRef.current = worldScale;
      markShadowMapDirty();
    }

    const hoverY = reducedMotion ? 0 : Math.sin(t * 1.4) * 0.12;
    const riseY = reducedMotion ? 0 : (1 - ease) * -0.45;
    group.position.set(displayed.x, displayed.roofY + 3.4 * worldScale + hoverY + riseY, displayed.z);

    // Upright architectural sign facing the camera horizontally (never tilted like a billboard sprite)
    const targetYaw = Math.atan2(camera.position.x - displayed.x, camera.position.z - displayed.z);
    if (!yawInitializedRef.current) {
      group.rotation.set(0, targetYaw, 0);
      yawInitializedRef.current = true;
    } else {
      const diff = wrapAngleRad(targetYaw - group.rotation.y);
      group.rotation.set(0, group.rotation.y + diff * Math.min(1, dt * 6), 0);
    }

    const s = worldScale * (0.86 + 0.14 * ease);
    group.scale.setScalar(s);

    // Flip material transparency only on threshold transition to avoid per-frame shader recompiles
    const needTransparent = ease < 0.98;
    if (needTransparent !== lastTransparentRef.current) {
      lastTransparentRef.current = needTransparent;
      mats.obsidianMat.transparent = needTransparent;
      mats.goldMat.transparent = needTransparent;
      mats.faceMat.transparent = needTransparent;
      mats.obsidianMat.needsUpdate = true;
      mats.goldMat.needsUpdate = true;
      mats.faceMat.needsUpdate = true;
    }
    const op = needTransparent ? ease : 1;
    mats.obsidianMat.opacity = op;
    mats.goldMat.opacity = op;
    mats.faceMat.opacity = op;
    const dw = ease > 0.5;
    mats.obsidianMat.depthWrite = dw;
    mats.goldMat.depthWrite = dw;
    mats.faceMat.depthWrite = dw;
  });

  return (
    <group
      ref={groupRef}
      name="active-landmark-plaque-3d"
      visible={false}
      frustumCulled={false}
      userData={{ noSmallCull: true }}
    >
      {/* Floating Obsidian Monolith (#1): thick beveled dark-basalt slab */}
      <mesh
        geometry={geos.slabGeo}
        material={mats.obsidianMat}
        castShadow
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      {/* Recessed brushed-gold top edge inlay bars (front & back) */}
      <mesh
        position={[0, 1.46, 0.28]}
        geometry={geos.goldBarGeo}
        material={mats.goldMat}
        castShadow
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      <mesh
        position={[0, 1.46, -0.28]}
        geometry={geos.goldBarGeo}
        material={mats.goldMat}
        castShadow
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      {/* Front & back matte obsidian text faces */}
      <mesh
        position={[0, 0, 0.286]}
        geometry={geos.faceGeo}
        material={mats.faceMat}
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      <mesh
        position={[0, 0, -0.286]}
        rotation={[0, Math.PI, 0]}
        geometry={geos.faceGeo}
        material={mats.faceMat}
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      {/* Delicate vertical brass anchor pin & diamond octahedron tip */}
      <mesh
        position={[0, -3.15, 0]}
        geometry={geos.pinGeo}
        material={mats.goldMat}
        castShadow
        receiveShadow
        userData={{ noSmallCull: true }}
      />
      <mesh
        position={[0, -4.28, 0]}
        geometry={geos.tipGeo}
        material={mats.goldMat}
        castShadow
        receiveShadow
        userData={{ noSmallCull: true }}
      />
    </group>
  );
}

/** No-op: landmark labels are now true physical 3D plaques inside <Canvas>. */
export function ActiveLandmarkOverlay() {
  return null;
}
