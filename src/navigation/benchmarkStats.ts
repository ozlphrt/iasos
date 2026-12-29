export interface BenchmarkResult {
  durationSec: number;
  preset: 'low' | 'balanced' | 'high';
  sampleCount: number;
  medianMs: number;
  p95Ms: number;
  avgFps: number;
  maxDrawCalls: number;
  maxTriangles: number;
  withinDesktopBudget: boolean;
  withinMobileBudget: boolean;
  completedAt: string;
}

export interface BenchmarkKeyframe {
  label: string;
  pos: [number, number, number];
  lookAt: [number, number, number];
}

/** Deterministic reference camera trail covering Agora, Bouleuterion, South Agora, Theatre & Western Harbour (PERF-01). */
export const BENCHMARK_KEYFRAMES: BenchmarkKeyframe[] = [
  { label: 'Agora North Entry', pos: [18, 6.2, -88], lookAt: [18, 6.0, 15] },
  { label: 'Shaded Colonnade', pos: [-16.6, 6.2, -26], lookAt: [24, 6.4, -20] },
  { label: 'Bouleuterion Interior', pos: [-1.5, 6.3, 33.8], lookAt: [0, 6.8, 42] },
  { label: 'South Agora Complex', pos: [15, 6.6, 65], lookAt: [15, 7.0, 82] },
  { label: 'Theatre Overlook', pos: [222, 34.0, 135], lookAt: [195, 32.0, 155] },
  { label: 'Western Harbour Quay', pos: [-52, 5.2, 110], lookAt: [-110, 2.0, 210] },
];

export function computeFrameStats(samplesMs: number[]): {
  medianMs: number;
  p95Ms: number;
  avgFps: number;
} {
  if (samplesMs.length === 0) {
    return { medianMs: 0, p95Ms: 0, avgFps: 0 };
  }
  const sorted = [...samplesMs].filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (sorted.length === 0) {
    return { medianMs: 0, p95Ms: 0, avgFps: 0 };
  }
  const midIdx = Math.floor((sorted.length - 1) * 0.5);
  const p95Idx = Math.floor((sorted.length - 1) * 0.95);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avgMs = sum / sorted.length;

  return {
    medianMs: Number(sorted[midIdx].toFixed(2)),
    p95Ms: Number(sorted[p95Idx].toFixed(2)),
    avgFps: avgMs > 0 ? Math.round(1000 / avgMs) : 0,
  };
}

/** Provisional budget checks from docs/IASOS_IMPLEMENTATION_PLAN.md §6. */
export function evaluateBudgetCompliance(
  medianMs: number,
  p95Ms: number,
  maxDrawCalls: number,
  maxTriangles: number
): { withinDesktopBudget: boolean; withinMobileBudget: boolean } {
  return {
    withinDesktopBudget:
      medianMs <= 16.7 && p95Ms <= 25.0 && maxDrawCalls <= 300 && maxTriangles <= 900_000,
    withinMobileBudget:
      medianMs <= 33.3 && p95Ms <= 50.0 && maxDrawCalls <= 150 && maxTriangles <= 300_000,
  };
}
