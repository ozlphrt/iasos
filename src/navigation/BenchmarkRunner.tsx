import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore } from '../state/useIasosStore.ts';
import {
  BENCHMARK_KEYFRAMES,
  computeFrameStats,
  evaluateBudgetCompliance,
} from './benchmarkStats.ts';

/**
 * Deterministic camera sweep profiler implementing PERF-01.
 * Records frame time (ms), draw calls, and visible triangles across the
 * Agora, Bouleuterion, South Agora, Theatre, and Western Harbour trail.
 */
export function BenchmarkRunner() {
  const running = useIasosStore((s) => s.benchmark.running);
  const targetSec = useIasosStore((s) => s.benchmark.targetSec);
  const preset = useIasosStore((s) => s.qualityPreset);
  const { camera, gl } = useThree();

  const stateRef = useRef({
    elapsed: 0,
    lastPct: -1,
    samplesMs: [] as number[],
    maxDrawCalls: 0,
    maxTriangles: 0,
  });

  const posA = useRef(new THREE.Vector3());
  const posB = useRef(new THREE.Vector3());
  const lookA = useRef(new THREE.Vector3());
  const lookB = useRef(new THREE.Vector3());
  const lookTarget = useRef(new THREE.Vector3());

  useEffect(() => {
    if (running) {
      stateRef.current = {
        elapsed: 0,
        lastPct: -1,
        samplesMs: [],
        maxDrawCalls: 0,
        maxTriangles: 0,
      };
    }
  }, [running]);

  useFrame((_state, delta) => {
    if (!running) return;
    const st = stateRef.current;
    st.elapsed += delta;
    st.samplesMs.push(delta * 1000);
    st.maxDrawCalls = Math.max(st.maxDrawCalls, gl.info.render.calls);
    st.maxTriangles = Math.max(st.maxTriangles, gl.info.render.triangles);

    const tNorm = Math.min(1, st.elapsed / Math.max(1, targetSec));
    const segCount = BENCHMARK_KEYFRAMES.length - 1;
    const segFloat = tNorm * segCount;
    const idx = Math.min(segCount - 1, Math.floor(segFloat));
    const frac = segFloat - idx;

    const kfA = BENCHMARK_KEYFRAMES[idx];
    const kfB = BENCHMARK_KEYFRAMES[idx + 1];
    posA.current.set(...kfA.pos);
    posB.current.set(...kfB.pos);
    lookA.current.set(...kfA.lookAt);
    lookB.current.set(...kfB.lookAt);

    camera.position.lerpVectors(posA.current, posB.current, frac);
    lookTarget.current.lerpVectors(lookA.current, lookB.current, frac);
    camera.lookAt(lookTarget.current);

    const pct = Math.round(tNorm * 100);
    if (pct !== st.lastPct) {
      st.lastPct = pct;
      useIasosStore.getState().updateBenchmarkProgress(pct);
    }

    if (st.elapsed >= targetSec) {
      const { medianMs, p95Ms, avgFps } = computeFrameStats(st.samplesMs);
      const compliance = evaluateBudgetCompliance(
        medianMs,
        p95Ms,
        st.maxDrawCalls,
        st.maxTriangles
      );
      useIasosStore.getState().finishBenchmark({
        durationSec: targetSec,
        preset,
        sampleCount: st.samplesMs.length,
        medianMs,
        p95Ms,
        avgFps,
        maxDrawCalls: st.maxDrawCalls,
        maxTriangles: st.maxTriangles,
        withinDesktopBudget: compliance.withinDesktopBudget,
        withinMobileBudget: compliance.withinMobileBudget,
        completedAt: new Date().toISOString(),
      });
    }
  });

  return null;
}
