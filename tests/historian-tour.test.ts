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
});
