import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_FLYOVER_TARGETS,
  buildTimedHistorianFlight,
  findChapterForFeature,
  getChapterIndexAtTime,
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_FLIGHT,
  HISTORIAN_TOUR_TOTAL_SEC,
} from '../src/navigation/droneFlightPath.ts';
import {
  CHAPTER_SIGN_ANCHORS,
  computeConnectorOpacityFactor,
  computeLabelReadability,
  computeViewportClampedLabelNdc,
  LABEL_READABLE_MAX_DIST_M,
  resolveActiveLandmarkSign,
  VIEWPORT_SAFE_BOTTOM,
  VIEWPORT_SAFE_TOP,
  VIEWPORT_SAFE_X,
} from '../src/world/ActiveLandmarkSign3D.tsx';
import { historianAudio } from '../src/audio/historianAudio.ts';

describe('Female historian multi-era audio guide & synchronized flight path', () => {
  it('ships 13 valid ordered chapters with non-empty audio files on disk', () => {
    expect(HISTORIAN_TOUR_CHAPTERS.length).toBe(13);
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

  it('maps key monuments across eras to their matching narration chapter', () => {
    expect(HISTORIAN_TOUR_CHAPTERS[0].id).toBe('ch01-bakdakhin');
    expect(HISTORIAN_TOUR_CHAPTERS[1].id).toBe('ch02-mausoleum');
    expect(findChapterForFeature('agora')?.id).toBe('ch03-agora');
    expect(findChapterForFeature('tripartite-building')?.id).toBe('ch03-agora');
    expect(findChapterForFeature('bouleuterion')?.id).toBe('ch04-bouleuterion');
    expect(findChapterForFeature('theatre')?.id).toBe('ch06-theatre');
    expect(findChapterForFeature('mosaics-house')?.id).toBe('ch10-mosaics-house');
    expect(findChapterForFeature('demeter-kore')?.id).toBe('ch11-demeter');
    expect(findChapterForFeature('harbour-west')?.id).toBe('ch12-west-harbour');
    expect(findChapterForFeature('phase-late')?.id).toBe('ch12-west-harbour');
    expect(findChapterForFeature('harbour-east')?.id).toBe('ch08-east-harbour');
    expect(findChapterForFeature('mausoleum-fish-market')?.id).toBe('ch02-mausoleum');
    expect(findChapterForFeature('baldachin-tomb')?.id).toBe('ch01-bakdakhin');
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
    expect(getChapterIndexAtTime(HISTORIAN_TOUR_TOTAL_SEC + 10)).toBe(12);
  });

  it('closes the loop at the exact start pose with zero back-and-forth reversals', () => {
    const first = HISTORIAN_TOUR_FLIGHT[0];
    const last = HISTORIAN_TOUR_FLIGHT[HISTORIAN_TOUR_FLIGHT.length - 1];
    expect(last.position).toEqual(first.position);
    expect(last.target).toEqual(first.target);

    for (let i = 1; i < HISTORIAN_TOUR_FLIGHT.length - 1; i++) {
      const a = HISTORIAN_TOUR_FLIGHT[i - 1].position;
      const b = HISTORIAN_TOUR_FLIGHT[i].position;
      const c = HISTORIAN_TOUR_FLIGHT[i + 1].position;
      const dxPrev = b.x - a.x;
      const dzPrev = b.z - a.z;
      const dxNext = c.x - b.x;
      const dzNext = c.z - b.z;
      const dot = dxPrev * dxNext + dzPrev * dzNext;
      expect(dot, `Waypoint ${i} (${HISTORIAN_TOUR_FLIGHT[i].label}) reverses direction (dot=${dot.toFixed(1)})`).toBeGreaterThan(0);
    }

    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    let prevDist = 0;
    const startSample = flight.sample(0);
    const endSample = flight.sample(1);
    expect(endSample.position.x).toBeCloseTo(startSample.position.x, 2);
    expect(endSample.position.y).toBeCloseTo(startSample.position.y, 2);
    expect(endSample.position.z).toBeCloseTo(startSample.position.z, 2);
    expect(endSample.target.x).toBeCloseTo(startSample.target.x, 2);
    expect(endSample.target.y).toBeCloseTo(startSample.target.y, 2);
    expect(endSample.target.z).toBeCloseTo(startSample.target.z, 2);

    let prevS = -1;
    for (let i = 0; i <= 100; i++) {
      const s = flight.sample(i / 100);
      expect(s.s).toBeGreaterThan(prevS);
      prevS = s.s;
      prevDist += 1;
    }
    expect(prevDist).toBe(101);

    // Gentle C2 quintic ease-in at start and ease-out at end
    const distBetween = (uA: number, uB: number) => {
      const a = flight.sample(uA).position;
      const b = flight.sample(uB).position;
      return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    };
    expect(distBetween(0, 0.005)).toBeLessThan(distBetween(0.04, 0.045) * 0.35);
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
  });

  it('keeps chapter waypoint ranges contiguous and starts Council Hall & South Agora near their monuments', () => {
    expect(HISTORIAN_TOUR_CHAPTERS[0].waypointStart).toBe(0);
    for (let i = 1; i < HISTORIAN_TOUR_CHAPTERS.length; i++) {
      expect(HISTORIAN_TOUR_CHAPTERS[i].waypointStart).toBe(
        HISTORIAN_TOUR_CHAPTERS[i - 1].waypointEnd
      );
    }
    expect(HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].waypointEnd).toBe(
      HISTORIAN_TOUR_FLIGHT.length - 1
    );

    const flight = buildTimedHistorianFlight(HISTORIAN_TOUR_FLIGHT, HISTORIAN_TOUR_CHAPTERS)!;
    const chBak = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch01-bakdakhin')!;
    const bakAnchor = CHAPTER_SIGN_ANCHORS['ch01-bakdakhin'];
    let minBakDist = Infinity;
    for (let s = chBak.startSec; s <= chBak.endSec; s += 1) {
      const p = flight.sample(s / HISTORIAN_TOUR_TOTAL_SEC).position;
      const d = Math.hypot(p.x - bakAnchor.x, p.y - bakAnchor.roofY, p.z - bakAnchor.z);
      if (d < minBakDist) minBakDist = d;
    }
    expect(minBakDist, `Bakdakhin chapter never gets close (${minBakDist.toFixed(1)} m)`).toBeLessThan(40);

    const chDem = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch11-demeter')!;
    const demAnchor = CHAPTER_SIGN_ANCHORS['ch11-demeter'];
    let minDemDist = Infinity;
    for (let s = chDem.startSec; s <= chDem.endSec; s += 1) {
      const p = flight.sample(s / HISTORIAN_TOUR_TOTAL_SEC).position;
      const d = Math.hypot(p.x - demAnchor.x, p.y - demAnchor.roofY, p.z - demAnchor.z);
      if (d < minDemDist) minDemDist = d;
    }
    expect(minDemDist, `Demeter chapter never gets close (${minDemDist.toFixed(1)} m)`).toBeLessThan(45);

    const ch4 = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch04-bouleuterion')!;
    const ch4Anchor = CHAPTER_SIGN_ANCHORS['ch04-bouleuterion'];
    const ch4StartPos = flight.sample(ch4.startSec / HISTORIAN_TOUR_TOTAL_SEC).position;
    const ch4Dist = Math.hypot(
      ch4StartPos.x - ch4Anchor.x,
      ch4StartPos.y - ch4Anchor.roofY,
      ch4StartPos.z - ch4Anchor.z
    );
    expect(ch4Dist, `Bouleuterion chapter starts too far away (${ch4Dist.toFixed(1)} m)`).toBeLessThan(55);

    const ch5 = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch05-south-agora')!;
    const ch5Anchor = CHAPTER_SIGN_ANCHORS['ch05-south-agora'];
    const ch5StartPos = flight.sample(ch5.startSec / HISTORIAN_TOUR_TOTAL_SEC).position;
    const ch5Dist = Math.hypot(
      ch5StartPos.x - ch5Anchor.x,
      ch5StartPos.y - ch5Anchor.roofY,
      ch5StartPos.z - ch5Anchor.z
    );
    expect(ch5Dist, `South Agora chapter starts too far away (${ch5Dist.toFixed(1)} m)`).toBeLessThan(45);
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
      const mid = (ch.endSec + nextCh.startSec) * 0.5;
      const steps = [
        distPos(ch.endSec - 0.15, ch.endSec),
        distPos(ch.endSec, mid),
        distPos(mid, nextCh.startSec),
        distPos(nextCh.startSec, nextCh.startSec + 0.15),
      ];
      const normRates = [
        steps[0] / 0.15,
        steps[1] / Math.max(0.01, mid - ch.endSec),
        steps[2] / Math.max(0.01, nextCh.startSec - mid),
        steps[3] / 0.15,
      ];
      const minRate = Math.min(...normRates);
      const maxRate = Math.max(...normRates);
      expect(minRate, `Camera stalls at boundary ${ch.id} -> ${nextCh.id}`).toBeGreaterThan(0.05);
      expect(maxRate / minRate, `Abrupt speed jump at boundary ${ch.id} -> ${nextCh.id}`).toBeLessThan(3.0);
    }

    for (let i = 0; i <= 250; i++) {
      const s = flight.sample(i / 250);
      expect(s.pitchDeg, `Steep downward pitch (${s.pitchDeg.toFixed(1)}°) at u=${i / 250}`).toBeGreaterThan(-44);
    }

    const chSouth = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch05-south-agora')!;
    const chTheatre = HISTORIAN_TOUR_CHAPTERS.find((c) => c.id === 'ch06-theatre')!;
    for (let t = chSouth.startSec; t <= chTheatre.endSec; t += 0.5) {
      const s = flight.sample(t / HISTORIAN_TOUR_TOTAL_SEC);
      expect(s.pitchDeg, `Theatre approach dives down (${s.pitchDeg.toFixed(1)}°) at t=${t.toFixed(1)}s`).toBeGreaterThan(-32);
    }
  });

  it('pauses and resumes historian tour without resetting elapsed time or chapter', () => {
    historianAudio.stopAll();
    expect(historianAudio.isTourPaused()).toBe(false);

    historianAudio.startTour(2);
    const ch = HISTORIAN_TOUR_CHAPTERS[2];
    const beforePause = historianAudio.getTourElapsedSec();
    expect(beforePause).toBeGreaterThanOrEqual(ch.startSec);

    historianAudio.pauseTour();
    expect(historianAudio.isTourPaused()).toBe(true);
    const pausedAt = historianAudio.getTourElapsedSec();
    expect(pausedAt).toBeCloseTo(beforePause, 1);

    historianAudio.resumeTour();
    expect(historianAudio.isTourPaused()).toBe(false);
    expect(historianAudio.getTourElapsedSec()).toBeGreaterThanOrEqual(ch.startSec);

    historianAudio.stopAll();
    expect(historianAudio.isTourPaused()).toBe(false);
  });

  it('keeps camera yaw changes balanced and minimal (<= 45°) across tour and building flyovers', () => {
    const wrapDiff = (a: number, b: number) => ((b - a + 540) % 360) - 180;
    for (let i = 1; i < HISTORIAN_TOUR_FLIGHT.length; i++) {
      const prev = HISTORIAN_TOUR_FLIGHT[i - 1];
      const cur = HISTORIAN_TOUR_FLIGHT[i];
      const dy = Math.abs(wrapDiff(prev.yawDeg, cur.yawDeg));
      expect(
        dy,
        `Large yaw sweep (${dy.toFixed(1)}°) between WP ${prev.id} (${prev.label}) and WP ${cur.id} (${cur.label})`
      ).toBeLessThanOrEqual(45);
    }

    for (const b of BUILDING_FLYOVER_TARGETS) {
      const aYaw = Math.atan2(b.approach.x - b.target.x, b.approach.z - b.target.z) * (180 / Math.PI);
      const fYaw = Math.atan2(b.finish.x - b.target.x, b.finish.z - b.target.z) * (180 / Math.PI);
      const dy = Math.abs(wrapDiff(aYaw, fYaw));
      expect(dy, `Building flyover ${b.id} orbits too wide (${dy.toFixed(1)}°)`).toBeLessThanOrEqual(45);
    }
  });
});
