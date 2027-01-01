import { describe, expect, it } from 'vitest';
import {
  computeJoystickAxes,
  stepVirtualLookAngles,
  TOUCH_JOYSTICK_MAX_RADIUS_PX,
  VIRTUAL_LOOK_PITCH_DEG_PER_SEC,
  VIRTUAL_LOOK_YAW_DEG_PER_SEC,
} from '../src/navigation/touchLookMath.ts';
import { useIasosStore } from '../src/state/useIasosStore.ts';

describe('Mobile touch look joystick controls', () => {
  it('applies deadzone, circular rim clamping, direction signs, and monotonic speed curve', () => {
    expect(computeJoystickAxes(0, 0)).toEqual({ x: 0, y: 0 });
    expect(computeJoystickAxes(2, -1)).toEqual({ x: 0, y: 0 });

    const small = computeJoystickAxes(16, 0);
    const medium = computeJoystickAxes(30, 0);
    const full = computeJoystickAxes(TOUCH_JOYSTICK_MAX_RADIUS_PX, 0);
    const over = computeJoystickAxes(120, 0);

    expect(small.x).toBeGreaterThan(0);
    expect(medium.x).toBeGreaterThan(small.x);
    expect(full.x).toBeCloseTo(1, 5);
    expect(over.x).toBeCloseTo(1, 5);
    expect(small.y).toBe(0);

    // Dragging up on screen (negative dy) produces positive vertical pitch axis
    const up = computeJoystickAxes(0, -TOUCH_JOYSTICK_MAX_RADIUS_PX);
    expect(up.x).toBeCloseTo(0, 5);
    expect(up.y).toBeCloseTo(1, 5);

    // Diagonal beyond max radius stays clamped to unit circle
    const diag = computeJoystickAxes(80, 80);
    expect(Math.hypot(diag.x, diag.y)).toBeCloseTo(1, 5);
    expect(diag.x).toBeGreaterThan(0);
    expect(diag.y).toBeLessThan(0);

    // Invalid inputs return zero safely
    expect(computeJoystickAxes(Number.NaN, 10)).toEqual({ x: 0, y: 0 });
  });

  it('keeps rotating continuously while held, scales speed with drag amount, wraps yaw, and clamps pitch', () => {
    const dt = 0.1;
    const slow = stepVirtualLookAngles(0, 0, { yaw: 0.25, pitch: 0 }, dt);
    const fast = stepVirtualLookAngles(0, 0, { yaw: 1.0, pitch: 0 }, dt);
    expect(slow.yawDeg).toBeGreaterThan(0);
    expect(fast.yawDeg).toBeGreaterThan(slow.yawDeg);
    expect(fast.yawDeg).toBeCloseTo(VIRTUAL_LOOK_YAW_DEG_PER_SEC * dt, 5);

    // Holding across 10 frames continues accumulating rotation
    let yaw = 350;
    let pitch = 0;
    for (let i = 0; i < 10; i++) {
      const next = stepVirtualLookAngles(yaw, pitch, { yaw: 0.5, pitch: 0.5 }, 0.05);
      yaw = next.yawDeg;
      pitch = next.pitchDeg;
    }
    expect(yaw).toBeGreaterThan(0);
    expect(yaw).toBeLessThan(40); // wrapped cleanly past 360
    expect(pitch).toBeCloseTo(0.5 * VIRTUAL_LOOK_PITCH_DEG_PER_SEC * 0.5, 4);

    // Pitch clamps to [-85, 85] and respects invertY
    const inv = stepVirtualLookAngles(0, 0, { yaw: 0, pitch: 1 }, 0.1, VIRTUAL_LOOK_YAW_DEG_PER_SEC, VIRTUAL_LOOK_PITCH_DEG_PER_SEC, 1, true);
    expect(inv.pitchDeg).toBeLessThan(0);
    const top = stepVirtualLookAngles(0, 80, { yaw: 0, pitch: 1 }, 1.0);
    expect(top.pitchDeg).toBe(85);
    const bottom = stepVirtualLookAngles(0, -80, { yaw: 0, pitch: -1 }, 1.0);
    expect(bottom.pitchDeg).toBe(-85);
  });

  it('stores and resets virtualLook cleanly in useIasosStore', () => {
    const store = useIasosStore.getState();
    store.setVirtualLook({ yaw: 0.6, pitch: -0.3 });
    expect(useIasosStore.getState().virtualLook).toEqual({ yaw: 0.6, pitch: -0.3 });
    store.setVirtualLook({ yaw: 0, pitch: 0 });
    expect(useIasosStore.getState().virtualLook).toEqual({ yaw: 0, pitch: 0 });
  });
});
