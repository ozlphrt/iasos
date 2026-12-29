import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_KEYFRAMES,
  computeFrameStats,
  evaluateBudgetCompliance,
} from '../src/navigation/benchmarkStats.ts';
import { buildSceneColliders } from '../src/navigation/collisionEngine.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';

describe('M5/M6 release gates (UX-01/02/04, PERF-01/02, BUILD-02)', () => {
  it('UX-01/02/04: toggles selection, layer, overlay, lighting, shoreline, and quality without moving player', () => {
    const store = useIasosStore.getState();
    const initialPose = { ...store.playerPose };

    store.selectFeature('bouleuterion');
    expect(useIasosStore.getState().selectedFeatureId).toBe('bouleuterion');
    store.selectFeature(null);

    store.setEvidenceOverlay('confidence');
    expect(useIasosStore.getState().evidenceOverlay).toBe('confidence');
    store.setEvidenceOverlay('strict');
    expect(useIasosStore.getState().evidenceOverlay).toBe('strict');
    store.setEvidenceOverlay('off');

    store.setLightingPreset('late_afternoon');
    expect(useIasosStore.getState().lightingPreset).toBe('late_afternoon');
    store.setLightingPreset('daylight');

    store.setShorelineMode('uncertainty_band');
    expect(useIasosStore.getState().shorelineMode).toBe('uncertainty_band');
    store.setShorelineMode('minus_0_5m');
    expect(useIasosStore.getState().shorelineMode).toBe('minus_0_5m');
    store.setShorelineMode('modern_approx');

    store.setQualityPreset('low');
    expect(useIasosStore.getState().qualityPreset).toBe('low');
    store.setQualityPreset('balanced');

    // Player pose must remain completely untouched across UX/quality switches
    expect(useIasosStore.getState().playerPose).toEqual(initialPose);
  });

  it('PERF-01-MATH: computes median, p95, avg FPS, and budget compliance accurately', () => {
    expect(BENCHMARK_KEYFRAMES.length).toBeGreaterThanOrEqual(5);
    expect(computeFrameStats([])).toEqual({ medianMs: 0, p95Ms: 0, avgFps: 0 });

    const samples = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
    const stats = computeFrameStats(samples);
    expect(stats.medianMs).toBe(50);
    expect(stats.p95Ms).toBe(95);
    expect(stats.avgFps).toBe(Math.round(1000 / 50.5));

    const pass = evaluateBudgetCompliance(14.2, 21.0, 120, 180_000);
    expect(pass.withinDesktopBudget).toBe(true);
    expect(pass.withinMobileBudget).toBe(true);

    const over = evaluateBudgetCompliance(28.0, 42.0, 220, 400_000);
    expect(over.withinDesktopBudget).toBe(false);
    expect(over.withinMobileBudget).toBe(false);
  });

  it('PERF-02: rapid 50x layer toggles produce deterministic colliders with zero accumulation', () => {
    const baseRoman = buildSceneColliders('roman_150ce').length;
    const baseEvidence = buildSceneColliders('evidence_now').length;
    for (let i = 0; i < 50; i++) {
      expect(buildSceneColliders('roman_150ce').length).toBe(baseRoman);
      expect(buildSceneColliders('evidence_now').length).toBe(baseEvidence);
    }
  });

  it('BUILD-02: vite.config.ts defines subpath-safe relative base', () => {
    const cfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf-8');
    expect(cfg).toContain("base: process.env.VITE_BASE_PATH ?? './'");
  });
});
