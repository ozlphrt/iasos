import { describe, expect, it } from 'vitest';
import {
  PLAYER_PARAMS,
  stepKinematicCapsule,
  type PlayerState,
} from '../src/navigation/collisionEngine.ts';

function simulateWalk(fps: number, durationSec: number, sprint: boolean): number {
  const frameDt = 1 / fps;
  const fixedDt = PLAYER_PARAMS.fixedDt;
  const maxAcc = PLAYER_PARAMS.maxAccumulator;
  const flatSurface = () => 5.0;

  let state: PlayerState = {
    x: 0,
    y: 5.0,
    z: 0,
    yawDeg: 0,
    pitchDeg: 0,
    grounded: true,
    blockedReason: null,
  };

  let acc = 0;
  let elapsed = 0;
  while (elapsed + 1e-9 < durationSec) {
    const dt = Math.min(frameDt, durationSec - elapsed);
    elapsed += dt;
    acc = Math.min(maxAcc, acc + dt);
    while (acc >= fixedDt) {
      state = stepKinematicCapsule(
        state,
        { forward: 1, right: 0, sprint, sprintEnabled: true },
        fixedDt,
        [],
        flatSurface
      );
      acc -= fixedDt;
    }
  }
  return Math.hypot(state.x, state.z);
}

describe('Walk speed frame-rate independence', () => {
  const durationSec = 5.0;
  const rates = [15, 30, 60, 120];

  it('matches expected walk displacement within ±1.5% across 15, 30, 60, and 120 fps', () => {
    const expected = durationSec * PLAYER_PARAMS.walkSpeed;
    const distances = rates.map((fps) => ({ fps, dist: simulateWalk(fps, durationSec, false) }));
    for (const { dist } of distances) {
      expect(dist).toBeGreaterThanOrEqual(expected * 0.985);
      expect(dist).toBeLessThanOrEqual(expected * 1.015);
    }
    const min = Math.min(...distances.map((d) => d.dist));
    const max = Math.max(...distances.map((d) => d.dist));
    expect(max - min).toBeLessThan(expected * 0.015);
  });

  it('matches expected sprint displacement within ±1.5% across 15, 30, 60, and 120 fps', () => {
    const expected = durationSec * PLAYER_PARAMS.sprintSpeed;
    const distances = rates.map((fps) => ({ fps, dist: simulateWalk(fps, durationSec, true) }));
    for (const { dist } of distances) {
      expect(dist).toBeGreaterThanOrEqual(expected * 0.985);
      expect(dist).toBeLessThanOrEqual(expected * 1.015);
    }
  });
});
