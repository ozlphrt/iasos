import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildTimedHistorianFlight,
  findChapterForFeature,
  getChapterIndexAtTime,
  HISTORIAN_TOUR_CHAPTERS,
  HISTORIAN_TOUR_FLIGHT,
  HISTORIAN_TOUR_TOTAL_SEC,
} from '../src/navigation/droneFlightPath.ts';
import { resolveActiveLandmarkSign } from '../src/world/ActiveLandmarkSign3D.tsx';

describe('Female historian multi-era audio guide & synchronized flight path', () => {
  it('ships 12 valid ordered chapters with non-empty audio files on disk', () => {
    expect(HISTORIAN_TOUR_CHAPTERS.length).toBe(12);
    expect(HISTORIAN_TOUR_TOTAL_SEC).toBeGreaterThan(150);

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

    const finale = HISTORIAN_TOUR_CHAPTERS[HISTORIAN_TOUR_CHAPTERS.length - 1].narrationText.toLowerCase();
    expect(finale).toContain('drone mode');
    expect(finale).toContain('artifacts');
    expect(finale).toContain('walk inside');
    expect(finale).toContain('listen');
  });

  it('maps key monuments across eras to their matching narration chapter', () => {
    expect(findChapterForFeature('agora')?.id).toBe('ch03-agora');
    expect(findChapterForFeature('tripartite-building')?.id).toBe('ch03-agora');
    expect(findChapterForFeature('bouleuterion')?.id).toBe('ch04-bouleuterion');
    expect(findChapterForFeature('theatre')?.id).toBe('ch06-theatre');
    expect(findChapterForFeature('mosaics-house')?.id).toBe('ch10-mosaics-house');
    expect(findChapterForFeature('harbour-west')?.id).toBe('ch11-west-harbour');
    expect(findChapterForFeature('phase-late')?.id).toBe('ch11-west-harbour');
    expect(findChapterForFeature('harbour-east')?.id).toBe('ch08-east-harbour');
    expect(findChapterForFeature('mausoleum-fish-market')?.id).toBe('ch02-mausoleum');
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
});
