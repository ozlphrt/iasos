import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  analyzeFlightKinematics,
  BUILDING_FLYOVER_TARGETS,
  buildTimedHistorianFlight,
  findChapterForFeature,
  getChapterIndexAtTime,
  getChapterIndexForWaypoint,
  getSpokenChapterIndexAtTime,
  getTourTimeForWaypoint,
  HISTORIAN_ALL_CHAPTERS,
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_FLIGHT,
  HISTORIAN_TOUR_TOTAL_SEC,
} from '../src/navigation/droneFlightPath.ts';
import {
  CHAPTER_SIGN_ANCHORS,
  computeConnectorOpacityFactor,
  computeLabelDurationFactor,
  computeLabelReadability,
  computeViewportClampedLabelNdc,
  isRayBlockedByOccluders,
  isRayBlockedByTerrain,
  LABEL_MAX_DISPLAY_SEC,
  LABEL_READABLE_MAX_DIST_M,
  OCCLUSION_ANCHOR_CLEARANCE_M,
  resolveActiveLandmarkSign,
  VIEWPORT_SAFE_BOTTOM,
  VIEWPORT_SAFE_TOP,
  VIEWPORT_SAFE_X,
} from '../src/world/ActiveLandmarkSign3D.tsx';
import { historianAudio } from '../src/audio/historianAudio.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';
import { buildSceneColliders } from '../src/navigation/collisionEngine.ts';
import { sampleTerrainHeight } from '../src/world/terrain.ts';
import { worldToCivicLocal } from '../src/world/civicTransform.ts';

describe('Female historian multi-era audio guide & synchronized flight path', () => {
  it('ships 12 ordered Grand Tour chapters plus on-demand Bakdakhin narration with non-empty audio files', () => {
    expect(HISTORIAN_TOUR_CHAPTERS.length).toBe(12);
    expect(HISTORIAN_ALL_CHAPTERS.length).toBe(13);
    expect(HISTORIAN_TOUR_TOTAL_SEC).toBeGreaterThan(180);

    const audioDir = path.resolve(process.cwd(), 'public', 'audio', 'tour');
    let prevEnd = -1;
    for (let i = 0; i < HISTORIAN_TOUR_CHAPTERS.length; i++) {
      const ch = HISTORIAN_TOUR_CHAPTERS[i];
      expect(ch.index).toBe(i);
      expect(ch.title.length).toBeGreaterThan(3);
      expect(ch.era.length).toBeGreaterThan(3);
      expect(ch.narrationText.length).toBeGreaterThan(40);
      expect(ch.durationSec).toBeGreaterThan(5);
      expect(ch.startSec).toBeGreaterThan(prevEnd);
      expect(ch.endSec).toBeGreaterThan(ch.startSec);
      expect(ch.waypointStart).toBeGreaterThanOrEqual(0);
      expect(ch.waypointEnd).toBeGreaterThan(ch.waypointStart);
      expect(ch.waypointEnd).toBeLessThan(HISTORIAN_TOUR_FLIGHT.length);
      prevEnd = ch.endSec;

      const audioPath = path.join(audioDir, ch.audioFile);
      expect(fs.existsSync(audioPath), `Missing audio asset ${ch.audioFile}`).toBe(true);
      expect(fs.statSync(audioPath).size).toBeGreaterThan(10000);
    }
    const bakdakhin = HISTORIAN_ALL_CHAPTERS.find((c) => c.id === 'ch12-bakdakhin');
    expect(bakdakhin).toBeDefined();
    expect(bakdakhin!.tourIncluded).toBe(false);
    expect(fs.existsSync(path.join(audioDir, bakdakhin!.audioFile))).toBe(true);
  });

  it('includes multi-era Byzantine/modern history and ends with interactive Drone/Walk/Listen prompt', () => {
    const allText = HISTORIAN_TOUR_CHAPTERS.map((c) => c.narrationText).join(' ').toLowerCase();
    expect(allText).toContain('byzantine');
    expect(allText).toContain('kastron');
    expect(allText).toContain('balik pazari');
    expect(allText).toContain('eighteen eighty-seven');
    expect(allText).toContain('demeter');
    expect(allText).toContain('kore');

    const finale = HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].narrationText.toLowerCase();
    expect(finale).toContain('drone mode');
    expect(finale).toContain('artifacts');
    expect(finale).toContain('walk inside');
    expect(finale).toContain('listen');
  });

  it('maps key monuments across eras to their matching narration chapter in finalized 35-WP arrival order', () => {
    expect(HISTORIAN_TOUR_CHAPTERS[0].id).toBe('ch01-mausoleum');
    expect(HISTORIAN_TOUR_CHAPTERS[2].id).toBe('ch04-south-agora');
    expect(HISTORIAN_TOUR_CHAPTERS[3].id).toBe('ch03-bouleuterion');
    expect(HISTORIAN_TOUR_CHAPTERS[4].id).toBe('ch06-east-gate');
    expect(HISTORIAN_TOUR_CHAPTERS[5].id).toBe('ch07-east-harbour');
    expect(HISTORIAN_TOUR_CHAPTERS[6].id).toBe('ch05-theatre');
    expect(HISTORIAN_TOUR_CHAPTERS[11].id).toBe('ch13-finale');
    expect(findChapterForFeature('mausoleum-fish-market')?.id).toBe('ch01-mausoleum');
    expect(findChapterForFeature('agora')?.id).toBe('ch02-agora');
    expect(findChapterForFeature('tripartite-building')?.id).toBe('ch02-agora');
    expect(findChapterForFeature('bouleuterion')?.id).toBe('ch03-bouleuterion');
    expect(findChapterForFeature('south-agora')?.id).toBe('ch04-south-agora');
    expect(findChapterForFeature('theatre')?.id).toBe('ch05-theatre');
    expect(findChapterForFeature('east-gate')?.id).toBe('ch06-east-gate');
    expect(findChapterForFeature('harbour-east')?.id).toBe('ch07-east-harbour');
    expect(findChapterForFeature('acropolis-ridge')?.id).toBe('ch08-acropolis-housing');
    expect(findChapterForFeature('mosaics-house')?.id).toBe('ch09-mosaics-house');
    expect(findChapterForFeature('demeter-kore')?.id).toBe('ch10-demeter');
    expect(findChapterForFeature('harbour-west')?.id).toBe('ch11-west-harbour');
    expect(findChapterForFeature('phase-late')?.id).toBe('ch11-west-harbour');
    expect(findChapterForFeature('baldachin-tomb')?.id).toBe('ch12-bakdakhin');
    expect(getChapterIndexForWaypoint(14)).toBe(2);
    expect(getChapterIndexForWaypoint(16)).toBe(3);
    expect(getChapterIndexForWaypoint(23)).toBe(6);
    expect(getTourTimeForWaypoint(16)).toBeCloseTo(HISTORIAN_TOUR_CHAPTERS[3].startSec, 2);

    const chAgora = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch02-agora')!;
    const chTheatre = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch05-theatre')!;
    expect(chAgora.durationSec, `Agora hero chapter too short (${chAgora.durationSec}s)`).toBeGreaterThanOrEqual(52);
    expect(chTheatre.durationSec, `Theatre hero chapter too short (${chTheatre.durationSec}s)`).toBeGreaterThanOrEqual(44);

    // Ensure smoothed Bouleuterion doorway/orchestra pass & Balik Pazari glide are present
    const boulEntry = HISTORIAN_TOUR_FLIGHT.find((w) => w.label === 'Bouleuterion Orchestra Entry');
    const boulRim = HISTORIAN_TOUR_FLIGHT.find((w) => w.label === 'Bouleuterion Tiers Crane-Up');
    const balikPortal = HISTORIAN_TOUR_FLIGHT.find((w) => w.label === 'Balik Pazari East Portal');
    expect(boulEntry).toBeDefined();
    expect(boulRim).toBeDefined();
    expect(balikPortal).toBeDefined();
    expect(boulRim!.position.y).toBeGreaterThan(12.0);
    expect(Math.abs(balikPortal!.position.z - -261)).toBeLessThan(1.2);
  });

  it('synchronizes undulating camera flight with exact narration duration', () => {
    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS);
    expect(flight).not.toBeNull();
    expect(flight!.durationSec).toBeCloseTo(HISTORIAN_TOUR_TOTAL_SEC, 2);

    const elevations = HISTORIAN_TOUR_FLIGHT.map((w) => w.position.y);
    expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThanOrEqual(40);

    for (const u of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const s = flight!.sample(u);
      expect(Number.isFinite(s.position.x)).toBe(true);
      expect(Number.isFinite(s.position.y)).toBe(true);
      expect(Number.isFinite(s.position.z)).toBe(true);
      expect(Number.isFinite(s.target.x)).toBe(true);
      expect(Number.isFinite(s.target.y)).toBe(true);
      expect(Number.isFinite(s.target.z)).toBe(true);
      expect(Number.isFinite(s.yawDeg)).toBe(true);
      expect(Number.isFinite(s.pitchDeg)).toBe(true);
    }

    const ch2 = HISTORIAN_TOUR_CHAPTERS[1];
    expect(getChapterIndexAtTime(ch2.startSec + 0.5)).toBe(1);
    expect(getChapterIndexAtTime(HISTORIAN_TOUR_TOTAL_SEC + 10)).toBe(11);
  });

  it('advances monotonically from Balik Pazari Aqueduct Approach to Iasos Peninsula Finale with smooth easing', () => {
    const first = HISTORIAN_TOUR_FLIGHT[0];
    const last = HISTORIAN_TOUR_FLIGHT[HISTORIAN_TOUR_FLIGHT.length - 1];
    expect(first.label).toBe('Balik Pazari Aqueduct Approach');
    expect(last.label).toBe('Iasos Peninsula Finale');

    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const startSample = flight.sample(0);
    const endSample = flight.sample(1);
    expect(startSample.position.x).toBeCloseTo(first.position.x, 2);
    expect(startSample.position.y).toBeCloseTo(first.position.y, 2);
    expect(startSample.position.z).toBeCloseTo(first.position.z, 2);
    expect(startSample.target.x).toBeCloseTo(first.target.x, 2);
    expect(startSample.target.y).toBeCloseTo(first.target.y, 2);
    expect(startSample.target.z).toBeCloseTo(first.target.z, 2);
    expect(endSample.position.x).toBeCloseTo(last.position.x, 2);
    expect(endSample.position.y).toBeCloseTo(last.position.y, 2);
    expect(endSample.position.z).toBeCloseTo(last.position.z, 2);
    expect(endSample.target.x).toBeCloseTo(last.target.x, 2);
    expect(endSample.target.y).toBeCloseTo(last.target.y, 2);
    expect(endSample.target.z).toBeCloseTo(last.target.z, 2);

    let prevS = -1;
    for (let i = 0; i <= 100; i++) {
      const s = flight.sample(i / 100);
      expect(s.s).toBeGreaterThan(prevS);
      prevS = s.s;
    }

    // Gentle C2 quintic ease-in at start (aqueduct approach) and ease-out at end
    const distBetween = (uA: number, uB: number) => {
      const a = flight.sample(uA).position;
      const b = flight.sample(uB).position;
      return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    };
    expect(distBetween(0, 0.005)).toBeLessThan(distBetween(0.015, 0.02) * 0.35);
    expect(distBetween(0.995, 1)).toBeLessThan(distBetween(0.955, 0.96) * 0.35);
  });

  it('resolves animated 3D landmark signs for all 12 chapters and individual buildings', () => {
    expect(resolveActiveLandmarkSign(false, 0, null)).toBeNull();

    for (let i = 0; i < HISTORIAN_TOUR_CHAPTERS.length; i++) {
      const sign = resolveActiveLandmarkSign(true, i, null);
      expect(sign).not.toBeNull();
      expect(sign!.title.length).toBeGreaterThan(3);
      expect(sign!.era.length).toBeGreaterThan(3);
      expect(sign!.subtitle.length).toBeGreaterThan(3);
      expect(Number.isFinite(sign!.x)).toBe(true);
      expect(Number.isFinite(sign!.roofY)).toBe(true);
      expect(Number.isFinite(sign!.z)).toBe(true);
    }

    for (const id of [
      'agora',
      'bouleuterion',
      'mosaics-house',
      'demeter-kore',
      'theatre',
      'mausoleum-fish-market',
    ]) {
      const sign = resolveActiveLandmarkSign(false, 0, id);
      expect(sign, `Missing 3D sign for ${id}`).not.toBeNull();
      expect(sign!.key).toBe(`feat:${id}`);
      expect(Number.isFinite(sign!.x)).toBe(true);
      expect(Number.isFinite(sign!.roofY)).toBe(true);
      expect(Number.isFinite(sign!.z)).toBe(true);
    }
  });

  it('gates 3D labels by readable range, clamps inside viewport, and fades over-extended connectors', () => {
    // Readable-distance & frustum gating
    expect(computeLabelReadability(60, 60, 0, 0, 0.5)).toBeCloseTo(1, 4);
    const midFade = computeLabelReadability(170, 170, 0, 0, 0.5);
    expect(midFade).toBeGreaterThan(0);
    expect(midFade).toBeLessThan(1);
    expect(computeLabelReadability(LABEL_READABLE_MAX_DIST_M + 35, 230, 0, 0, 0.5)).toBe(0);
    expect(computeLabelReadability(40, -10, 0, 0, 0.5)).toBe(0);
    expect(computeLabelReadability(40, 40, 0, 0, 1.05)).toBe(0);
    expect(computeLabelReadability(60, 60, 1.6, 0, 0.5)).toBe(0);

    // Viewport clamping keeps full plaque strictly inside safe margins
    const halfW = 0.24;
    const halfH = 0.08;
    for (const [ax, ay] of [
      [1.1, 0.95],
      [-1.1, -0.95],
      [0, 1.0],
    ] as const) {
      const clamped = computeViewportClampedLabelNdc(ax, ay, halfW, halfH);
      expect(clamped.x - halfW).toBeGreaterThanOrEqual(-VIEWPORT_SAFE_X - 1e-6);
      expect(clamped.x + halfW).toBeLessThanOrEqual(VIEWPORT_SAFE_X + 1e-6);
      expect(clamped.y - halfH).toBeGreaterThanOrEqual(VIEWPORT_SAFE_BOTTOM - 1e-6);
      expect(clamped.y + halfH).toBeLessThanOrEqual(VIEWPORT_SAFE_TOP + 1e-6);
      expect(clamped.wasClamped).toBe(true);
    }

    const centered = computeViewportClampedLabelNdc(0, 0, halfW, halfH);
    expect(centered.wasClamped).toBe(false);
    expect(centered.y).toBeGreaterThan(halfH);

    // Short connector stays visible; stretched connector fades smoothly to zero
    expect(computeConnectorOpacityFactor(2.0, 4.0)).toBe(1);
    const partialConn = computeConnectorOpacityFactor(5.5, 4.0);
    expect(partialConn).toBeGreaterThan(0);
    expect(partialConn).toBeLessThan(1);
    expect(computeConnectorOpacityFactor(7.5, 4.0)).toBe(0);

    // 10-second maximum label duration with smooth fade-out over the final 0.5 s
    expect(LABEL_MAX_DISPLAY_SEC).toBe(10);
    expect(computeLabelDurationFactor(0)).toBe(1);
    expect(computeLabelDurationFactor(9.0)).toBe(1);
    const fading = computeLabelDurationFactor(9.75);
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(1);
    expect(computeLabelDurationFactor(10)).toBe(0);
    expect(computeLabelDurationFactor(15)).toBe(0);
  });

  it('occludes landmark labels behind foreground walls, pillars, and terrain crests', () => {
    const raycaster = new THREE.Raycaster();
    const origin = new THREE.Vector3(0, 5, 20);
    const target = new THREE.Vector3(0, 5, 0);

    const makeBoxEntry = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz);
      const mat = new THREE.MeshBasicMaterial();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.updateMatrixWorld(true);
      geo.computeBoundingBox();
      const box = geo.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
      return { obj: mesh, box };
    };

    // 1. Foreground wall/pillar between camera and anchor blocks label
    const fgWall = makeBoxEntry(0, 5, 10, 4, 8, 1);
    expect(isRayBlockedByOccluders(raycaster, origin, target, [fgWall])).toBe(true);

    // 2. Wall behind the landmark anchor does NOT block label
    const bgWall = makeBoxEntry(0, 5, -5, 4, 8, 1);
    expect(isRayBlockedByOccluders(raycaster, origin, target, [bgWall])).toBe(false);

    // 3. Roof/cornice within anchor clearance buffer does NOT self-occlude
    const roofAtAnchor = makeBoxEntry(0, 5, 0.5, 4, 4, 0.6);
    expect(OCCLUSION_ANCHOR_CLEARANCE_M).toBeGreaterThanOrEqual(1.0);
    expect(isRayBlockedByOccluders(raycaster, origin, target, [roofAtAnchor])).toBe(false);

    // 4. Terrain crest rising above the ray blocks line of sight; flat ground below does not
    const hillHeight = (x: number, z: number) => (z > 6 && z < 14 && Math.abs(x) < 5 ? 8 : 0);
    const flatHeight = () => 0;
    expect(isRayBlockedByTerrain(origin, target, hillHeight)).toBe(true);
    expect(isRayBlockedByTerrain(origin, target, flatHeight)).toBe(false);
    expect(isRayBlockedByOccluders(raycaster, origin, target, [], hillHeight)).toBe(true);
    expect(isRayBlockedByOccluders(raycaster, origin, target, [], flatHeight)).toBe(false);
  });

  it('keeps chapter waypoint ranges ordered with silent transits and aligns every chapter voiceover to its monument', () => {
    expect(HISTORIAN_TOUR_CHAPTERS[0].waypointStart).toBe(0);
    for (let i = 1; i < HISTORIAN_TOUR_CHAPTERS.length; i++) {
      expect(HISTORIAN_TOUR_CHAPTERS[i].waypointStart).toBeGreaterThanOrEqual(
        HISTORIAN_TOUR_CHAPTERS[i - 1].waypointEnd
      );
    }
    expect(HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].waypointEnd).toBe(
      HISTORIAN_TOUR_FLIGHT.length - 1
    );

    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const maxIdx = HISTORIAN_TOUR_FLIGHT.length - 1;

    for (let i = 0; i < 11; i++) {
      const ch = HISTORIAN_TOUR_CHAPTERS[i];
      const anchor = CHAPTER_SIGN_ANCHORS[ch.id];
      expect(anchor, `Missing sign anchor for ${ch.id}`).toBeDefined();

      // Exact zero-drift boundary sync at ch.startSec (supports fractional waypointStart knots)
      const expectedStart = flight.positionCurve.getPoint(ch.waypointStart / maxIdx);
      const actualStart = flight.sample(ch.startSec / HISTORIAN_TOUR_TOTAL_SEC).position;
      const startDriftXZ = Math.hypot(actualStart.x - expectedStart.x, actualStart.z - expectedStart.z);
      expect(
        startDriftXZ,
        `${ch.id} boundary drifts ${startDriftXZ.toFixed(2)} m from WP ${ch.waypointStart + 1}`
      ).toBeLessThanOrEqual(0.2);

      const s1 = flight.sample((ch.startSec + 1.0) / HISTORIAN_TOUR_TOTAL_SEC);
      expect(Number.isFinite(s1.position.x)).toBe(true);
      expect(Number.isFinite(s1.target.x)).toBe(true);
    }
  });

  it('keeps camera transitions smooth across every chapter boundary without downward dives', () => {
    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const distPos = (tA: number, tB: number) => {
      const a = flight.sample(tA / HISTORIAN_TOUR_TOTAL_SEC).position;
      const b = flight.sample(tB / HISTORIAN_TOUR_TOTAL_SEC).position;
      return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    };

    for (let i = 0; i < HISTORIAN_TOUR_CHAPTERS.length - 1; i++) {
      const ch = HISTORIAN_TOUR_CHAPTERS[i];
      const nextCh = HISTORIAN_TOUR_CHAPTERS[i + 1];
      // Verify C1 smoothness across both exit of chapter and entry of next chapter
      const exitBefore = distPos(ch.endSec - 0.15, ch.endSec) / 0.15;
      const exitAfter = distPos(ch.endSec, ch.endSec + 0.15) / 0.15;
      const entryBefore = distPos(nextCh.startSec - 0.15, nextCh.startSec) / 0.15;
      const entryAfter = distPos(nextCh.startSec, nextCh.startSec + 0.15) / 0.15;
      const rates = [exitBefore, exitAfter, entryBefore, entryAfter];
      expect(Math.min(...rates), `Camera stalls at boundary ${ch.id} -> ${nextCh.id}`).toBeGreaterThan(0.05);
      expect(
        Math.max(exitBefore, exitAfter) / Math.min(exitBefore, exitAfter),
        `Abrupt speed jump leaving ${ch.id}`
      ).toBeLessThan(1.8);
      expect(
        Math.max(entryBefore, entryAfter) / Math.min(entryBefore, entryAfter),
        `Abrupt speed jump entering ${nextCh.id}`
      ).toBeLessThan(1.8);
    }

    for (let i = 0; i <= 250; i++) {
      const s = flight.sample(i / 250);
      expect(s.pitchDeg, `Steep downward pitch (${s.pitchDeg.toFixed(1)}°) at u=${i / 250}`).toBeGreaterThan(-44);
    }

    const chSouthAgora = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch04-south-agora')!;
    const chTheatre = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch05-theatre')!;
    for (let t = chSouthAgora.startSec; t <= chTheatre.endSec; t += 0.5) {
      const s = flight.sample(t / HISTORIAN_TOUR_TOTAL_SEC);
      expect(s.pitchDeg, `Theatre approach dives down (${s.pitchDeg.toFixed(1)}°) at t=${t.toFixed(1)}s`).toBeGreaterThan(-32);
    }
  });

  it('pauses, resumes, syncs landmark chapters, and stops cleanly on waypoint skip without overlap', () => {
    historianAudio.stopAll();
    expect(historianAudio.isTourPaused()).toBe(false);

    historianAudio.startTour(2, true);
    const ch = HISTORIAN_TOUR_CHAPTERS[2];
    historianAudio.syncTourPlayback(ch.startSec + 1.0, true);
    expect(historianAudio.getActiveChapterIndex()).toBe(2);
    expect(historianAudio.getTourElapsedSec()).toBeGreaterThanOrEqual(ch.startSec);

    historianAudio.pauseTour();
    expect(historianAudio.isTourPaused()).toBe(true);
    const pausedAt = historianAudio.getTourElapsedSec();
    expect(pausedAt).toBeCloseTo(ch.startSec + 1.0, 1);

    historianAudio.resumeTour(true);
    expect(historianAudio.isTourPaused()).toBe(false);
    expect(historianAudio.getTourElapsedSec()).toBeGreaterThanOrEqual(ch.startSec);

    // Waypoint jump stops active playback and aligns chapter immediately
    historianAudio.stopForWaypointJump(6);
    expect(historianAudio.isTourPaused()).toBe(true);
    expect(historianAudio.getActiveChapterIndex()).toBe(6);
    expect(historianAudio.getTourElapsedSec()).toBeCloseTo(HISTORIAN_TOUR_CHAPTERS[6].startSec, 2);

    historianAudio.stopAll();
    expect(historianAudio.isTourPaused()).toBe(false);
  });

  it('keeps camera yaw rate smooth across the entire flight path and building flyovers', () => {
    const wrapDiff = (a: number, b: number) => ((b - a + 540) % 360) - 180;
    for (let i = 1; i < HISTORIAN_TOUR_FLIGHT.length; i++) {
      const prev = HISTORIAN_TOUR_FLIGHT[i - 1];
      const cur = HISTORIAN_TOUR_FLIGHT[i];
      const dist = Math.hypot(
        cur.position.x - prev.position.x,
        cur.position.y - prev.position.y,
        cur.position.z - prev.position.z
      );
      const dy = Math.abs(wrapDiff(prev.yawDeg, cur.yawDeg));
      const yawRate = dy / Math.max(1e-3, dist);
      expect(
        yawRate,
        `Abrupt yaw rate (${yawRate.toFixed(2)}°/m) between WP ${prev.id} (${prev.label}) and WP ${cur.id} (${cur.label})`
      ).toBeLessThanOrEqual(5.5);
    }

    for (const b of BUILDING_FLYOVER_TARGETS) {
      const aYaw = Math.atan2(b.approach.x - b.target.x, b.approach.z - b.target.z) * (180 / Math.PI);
      const fYaw = Math.atan2(b.finish.x - b.target.x, b.finish.z - b.target.z) * (180 / Math.PI);
      const dy = Math.abs(wrapDiff(aYaw, fYaw));
      expect(dy, `Building flyover ${b.id} orbits too wide (${dy.toFixed(1)}°)`).toBeLessThanOrEqual(45);
    }
  });

  it('never clips terrain or solid box colliders and threads Balik Pazari East Portal & Bouleuterion doorway cleanly', () => {
    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const colliders = buildSceneColliders('roman_150ce');

    for (let t = 0; t <= HISTORIAN_TOUR_TOTAL_SEC; t += 0.25) {
      const p = flight.sample(t / HISTORIAN_TOUR_TOTAL_SEC).position;
      const gY = Math.max(0, sampleTerrainHeight(p.x, p.z));
      expect(
        p.y,
        `Camera clips terrain at t=${t.toFixed(2)}s (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) gY=${gY.toFixed(1)}`
      ).toBeGreaterThanOrEqual(gY + 0.35);

      for (const c of colliders) {
        if (c.kind !== 'box' || !c.blocksMovement) continue;
        const inside =
          p.x >= c.minX &&
          p.x <= c.maxX &&
          p.y >= c.minY &&
          p.y <= c.maxY &&
          p.z >= c.minZ &&
          p.z <= c.maxZ;
        expect(
          inside,
          `Camera clips solid box collider ${c.id} at t=${t.toFixed(2)}s (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`
        ).toBe(false);
      }

      // Non-stationary check outside opening/closing 5s ease-in/out
      if (t >= 5 && t <= HISTORIAN_TOUR_TOTAL_SEC - 5.25) {
        const pNext = flight.sample((t + 0.25) / HISTORIAN_TOUR_TOTAL_SEC).position;
        const speed = Math.hypot(pNext.x - p.x, pNext.y - p.y, pNext.z - p.z) / 0.25;
        expect(
          speed,
          `Camera nearly stationary (${speed.toFixed(2)} m/s) at t=${t.toFixed(2)}s`
        ).toBeGreaterThanOrEqual(0.8);
      }
    }

    // Verify smoothed Bouleuterion NE doorway pass clears floor and rim smoothly
    const boulEntry = HISTORIAN_TOUR_FLIGHT.find((w) => w.label === 'Bouleuterion Orchestra Entry')!;
    const boulRim = HISTORIAN_TOUR_FLIGHT.find((w) => w.label === 'Bouleuterion Tiers Crane-Up')!;
    expect(boulEntry.position.y).toBeGreaterThanOrEqual(5.5);
    expect(boulRim.position.y).toBeGreaterThanOrEqual(12.0);
    const locEntry = worldToCivicLocal(boulEntry.position.x, boulEntry.position.z);
    expect(Math.abs(locEntry.x - -6.0)).toBeLessThan(2.0);
  });

  it('slows Balik Pazari interior glide, respects silent transits, and stays near each narrated landmark', () => {
    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;

    // 1) Balik Pazari interior (WP 3 East Portal -> WP 8 SW Corner) paced gently over ~30 s
    const pPortal = HISTORIAN_TOUR_FLIGHT[3].position;
    const pCorner = HISTORIAN_TOUR_FLIGHT[8].position;
    let tEnter = -1;
    let tExit = -1;
    for (let t = 0; t <= 60; t += 0.25) {
      const p = flight.sample(t / HISTORIAN_TOUR_TOTAL_SEC).position;
      if (tEnter < 0 && Math.hypot(p.x - pPortal.x, p.z - pPortal.z) < 6) tEnter = t;
      if (tEnter >= 0 && tExit < 0 && Math.hypot(p.x - pCorner.x, p.z - pCorner.z) < 8) tExit = t;
    }
    expect(tEnter).toBeGreaterThanOrEqual(8);
    expect(tExit - tEnter).toBeGreaterThanOrEqual(25);

    // 2) Silent scenic transits return -1 so narration never triggers early
    expect(getSpokenChapterIndexAtTime(64)).toBe(-1); // Isthmus transit
    expect(getSpokenChapterIndexAtTime(214)).toBe(-1); // Civic East Avenue transit
    expect(getSpokenChapterIndexAtTime(HISTORIAN_TOUR_CHAPTERS[1].startSec + 2)).toBe(1);
    expect(getSpokenChapterIndexAtTime(HISTORIAN_TOUR_CHAPTERS[6].startSec + 2)).toBe(6);

    // 3) Proximity alignment at chapter midpoints
    const checks: Array<[string, string, number]> = [
      ['ch01-mausoleum', 'mausoleum-fish-market', 45],
      ['ch02-agora', 'agora', 85],
      ['ch04-south-agora', 'south-agora', 55],
      ['ch03-bouleuterion', 'bouleuterion', 40],
      ['ch06-east-gate', 'east-gate', 95],
      ['ch07-east-harbour', 'harbour-east', 110],
      ['ch05-theatre', 'theatre', 75],
      ['ch09-mosaics-house', 'mosaics-house', 65],
      ['ch10-demeter', 'demeter-kore', 65],
    ];
    for (const [chId, featId, maxDist] of checks) {
      const ch = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === chId)!;
      const b = BUILDING_FLYOVER_TARGETS.find((t) => t.id === featId)!;
      const tMid = (ch.startSec + ch.endSec) * 0.5;
      const p = flight.sample(tMid / HISTORIAN_TOUR_TOTAL_SEC).position;
      const d = Math.hypot(p.x - b.target.x, p.z - b.target.z);
      expect(d, `${chId} midpoint (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) too far from ${featId} (${d.toFixed(1)} m)`).toBeLessThan(maxDist);
    }
  });

  it('starts narration automatically on Tour launch and unlocks on a single gesture after NotAllowedError', async () => {
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const ctrl = historianAudio as unknown as { audio: unknown; loadedSrc: string; userUnlocked: boolean };
    const playCalls: string[] = [];
    let rejectWithNotAllowed = false;

    class FakeAudio {
      src = '';
      preload = 'metadata';
      muted = false;
      currentTime = 0;
      ended = false;
      duration = 60;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      removeAttribute(attr: string) {
        if (attr === 'src') this.src = '';
      }
      pause() {}
      play() {
        playCalls.push(this.src);
        if (rejectWithNotAllowed) {
          return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
        }
        return Promise.resolve();
      }
    }

    try {
      (globalThis as { Audio?: unknown }).Audio = FakeAudio;
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      ctrl.userUnlocked = false;
      useIasosStore.getState().setHistorianMuted(false);
      historianAudio.stopAll();

      // Case 1: browser permits autoplay -> starts immediately with zero mute toggle
      historianAudio.syncTourPlayback(0.25, true);
      await Promise.resolve();
      expect(playCalls.length).toBe(1);
      expect(playCalls[0]).toContain('ch01-mausoleum.mp3');
      expect(useIasosStore.getState().historianAudioBlocked).toBe(false);

      // Case 2: browser rejects with NotAllowedError -> marks blocked, avoids spamming play(), unlocks on single gesture
      playCalls.length = 0;
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      ctrl.userUnlocked = false;
      historianAudio.stopAll();
      rejectWithNotAllowed = true;

      historianAudio.syncTourPlayback(0.25, true);
      await Promise.resolve();
      await Promise.resolve();
      expect(playCalls.length).toBe(1);
      expect(useIasosStore.getState().historianAudioBlocked).toBe(true);

      // Repeated sync frames must NOT spam play() while blocked
      historianAudio.syncTourPlayback(0.5, true);
      await Promise.resolve();
      expect(playCalls.length).toBe(1);

      // Single Audio button click when blocked unlocks playback (must NOT mute!)
      rejectWithNotAllowed = false;
      historianAudio.toggleAudioFromButton();
      await Promise.resolve();
      expect(playCalls.length).toBe(2);
      expect(playCalls[1]).toContain('ch01-mausoleum.mp3');
      expect(useIasosStore.getState().historianAudioBlocked).toBe(false);
      expect(useIasosStore.getState().historianMuted).toBe(false);

      // Subsequent click once playing mutes normally
      historianAudio.toggleAudioFromButton();
      expect(useIasosStore.getState().historianMuted).toBe(true);
    } finally {
      historianAudio.stopAll();
      useIasosStore.getState().setHistorianMuted(false);
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });

  it('resyncs timeline drift, applies speedScale, and cuts stale clips during silent transits', async () => {
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const ctrl = historianAudio as unknown as {
      audio: FakeDriftAudio | null;
      loadedSrc: string;
      userUnlocked: boolean;
      lastResyncAt: number;
    };
    let pausedCount = 0;

    class FakeDriftAudio {
      src = '';
      preload = 'metadata';
      muted = false;
      paused = true;
      currentTime = 0;
      playbackRate = 1;
      readyState = 4;
      ended = false;
      duration = 60;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      removeAttribute(attr: string) {
        if (attr === 'src') this.src = '';
      }
      pause() {
        this.paused = true;
        pausedCount += 1;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
    }

    try {
      (globalThis as { Audio?: unknown }).Audio = FakeDriftAudio;
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      ctrl.userUnlocked = true;
      ctrl.lastResyncAt = 0;
      useIasosStore.getState().setHistorianMuted(false);
      historianAudio.stopAll();

      // Start chapter 0 at t=1.0s
      historianAudio.syncTourPlayback(1.0, true, 1.0);
      await Promise.resolve();
      const el = ctrl.audio!;
      expect(el.paused).toBe(false);

      // Simulate audio buffering stall (currentTime lags tour clock by 2.5s) + speedScale 1.1
      el.currentTime = 1.5;
      historianAudio.syncTourPlayback(4.0, true, 1.1);
      expect(el.currentTime).toBeCloseTo(4.0, 2);
      expect(el.playbackRate).toBeCloseTo(1.1, 2);

      // Advance into silent Isthmus transit (t=64s > ch01.endSec + 0.35): stale clip must stop cleanly
      pausedCount = 0;
      historianAudio.syncTourPlayback(64.0, true);
      expect(el.paused).toBe(true);
      expect(pausedCount).toBeGreaterThanOrEqual(1);
    } finally {
      historianAudio.stopAll();
      useIasosStore.getState().setHistorianMuted(false);
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });

  it('meets R1 Grand Tour kinematics bounds across all 12 chapters and Balık Pazarı interior', () => {
    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const kin = analyzeFlightKinematics(flight, 0.2);

    expect(kin.peakSpeedMps).toBeLessThanOrEqual(19.5);
    expect(kin.peakAccelMps2).toBeLessThanOrEqual(4.0);
    expect(kin.peakYawRateDegPerSec).toBeLessThanOrEqual(38);

    const balikInterior = kin.samples.filter((s) => s.t >= 16 && s.t <= 40);
    const balikInteriorPeak = Math.max(...balikInterior.map((s) => s.speedMps));
    expect(balikInteriorPeak).toBeLessThanOrEqual(5.5);

    const pPortal = HISTORIAN_TOUR_FLIGHT[3].position;
    const pCorner = HISTORIAN_TOUR_FLIGHT[8].position;
    let tEnter = -1;
    let tExit = -1;
    for (let t = 0; t <= 60; t += 0.25) {
      const p = flight.sample(t / HISTORIAN_TOUR_TOTAL_SEC).position;
      if (tEnter < 0 && Math.hypot(p.x - pPortal.x, p.z - pPortal.z) < 6) tEnter = t;
      if (tEnter >= 0 && tExit < 0 && Math.hypot(p.x - pCorner.x, p.z - pCorner.z) < 8) tExit = t;
    }
    expect(tEnter).toBeGreaterThanOrEqual(8);
    expect(tExit - tEnter).toBeGreaterThanOrEqual(25);
  });

  it('defaults narration ON, recovers via unlockFromUserGesture without restarting, and preserves persisted mute (R2)', async () => {
    const prevAudio = (globalThis as { Audio?: unknown }).Audio;
    const ctrl = historianAudio as unknown as { audio: FakePolicyAudio | null; loadedSrc: string; userUnlocked: boolean };
    const playCalls: Array<{ src: string; currentTime: number }> = [];
    let blockAutoplay = true;

    class FakePolicyAudio {
      src = '';
      preload = 'metadata';
      muted = false;
      paused = true;
      currentTime = 0;
      readyState = 4;
      ended = false;
      duration = 60;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onloadedmetadata: (() => void) | null = null;
      removeAttribute(attr: string) {
        if (attr === 'src') this.src = '';
      }
      pause() {
        this.paused = true;
      }
      play() {
        playCalls.push({ src: this.src, currentTime: this.currentTime });
        if (blockAutoplay) {
          return Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' }));
        }
        this.paused = false;
        return Promise.resolve();
      }
    }

    try {
      (globalThis as { Audio?: unknown }).Audio = FakePolicyAudio;
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      ctrl.userUnlocked = false;
      historianAudio.stopAll();

      // Default unmuted preference is ON
      useIasosStore.getState().setHistorianMuted(false);
      expect(useIasosStore.getState().historianMuted).toBe(false);

      // Fresh load blocked at t=3.5s
      historianAudio.syncTourPlayback(3.5, true);
      await Promise.resolve();
      await Promise.resolve();
      expect(useIasosStore.getState().historianAudioBlocked).toBe(true);

      // User clicks Enable Narration at live progress -> unlocks at live timestamp without restarting tour
      blockAutoplay = false;
      const liveProgress = 3.5 / HISTORIAN_TOUR_TOTAL_SEC;
      useIasosStore.getState().setDroneFlightProgress(liveProgress);
      historianAudio.unlockFromUserGesture();
      await Promise.resolve();
      await Promise.resolve();
      expect(useIasosStore.getState().historianAudioBlocked).toBe(false);
      expect(useIasosStore.getState().historianMuted).toBe(false);
      expect(useIasosStore.getState().droneFlightProgress).toBeCloseTo(liveProgress, 5);
      expect(playCalls.length).toBeGreaterThanOrEqual(2);
      expect(playCalls[playCalls.length - 1].src).toContain('ch01-mausoleum.mp3');

      // Persisted muted preference MUST stay muted when unlockFromUserGesture fires
      const countBeforeMutedGesture = playCalls.length;
      useIasosStore.getState().setHistorianMuted(true);
      ctrl.userUnlocked = false;
      historianAudio.unlockFromUserGesture();
      await Promise.resolve();
      expect(useIasosStore.getState().historianMuted).toBe(true);
      expect(playCalls.length).toBe(countBeforeMutedGesture);
    } finally {
      historianAudio.stopAll();
      useIasosStore.getState().setHistorianMuted(false);
      useIasosStore.getState().setDroneFlightProgress(0);
      ctrl.audio = null;
      ctrl.loadedSrc = '';
      (globalThis as { Audio?: unknown }).Audio = prevAudio;
    }
  });
});
