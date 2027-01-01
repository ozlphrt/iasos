export const TOUCH_JOYSTICK_MAX_RADIUS_PX = 44;
export const TOUCH_JOYSTICK_DEADZONE = 0.08;
export const VIRTUAL_LOOK_YAW_DEG_PER_SEC = 105;
export const VIRTUAL_LOOK_PITCH_DEG_PER_SEC = 75;

export interface JoystickAxes {
  /** Normalized horizontal deflection in [-1, 1] (+x = right). */
  x: number;
  /** Normalized vertical deflection in [-1, 1] (+y = up). */
  y: number;
}

/**
 * Converts a pointer drag offset relative to the touch pad origin into smooth,
 * circularly clamped joystick axes with a small center deadzone and gentle
 * quadratic precision curve so small drags turn slowly and full drags turn quickly.
 */
export function computeJoystickAxes(
  dx: number,
  dy: number,
  maxRadiusPx = TOUCH_JOYSTICK_MAX_RADIUS_PX,
  deadzone = TOUCH_JOYSTICK_DEADZONE
): JoystickAxes {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || maxRadiusPx <= 0) {
    return { x: 0, y: 0 };
  }
  const dist = Math.hypot(dx, dy);
  const deadPx = maxRadiusPx * Math.max(0, Math.min(0.9, deadzone));
  if (!Number.isFinite(dist) || dist <= deadPx) {
    return { x: 0, y: 0 };
  }
  const norm = Math.min(1, (dist - deadPx) / (maxRadiusPx - deadPx));
  const mag = norm * (0.45 + 0.55 * norm);
  return {
    x: dx === 0 ? 0 : (dx / dist) * mag,
    y: dy === 0 ? 0 : (-dy / dist) * mag,
  };
}

/**
 * Integrates continuous camera rotation from a held virtual look joystick.
 * While held off-center, yaw/pitch keep rotating at a speed proportional to drag magnitude.
 */
export function stepVirtualLookAngles(
  yawDeg: number,
  pitchDeg: number,
  vLook: { yaw: number; pitch: number },
  dt: number,
  baseYawDegPerSec = VIRTUAL_LOOK_YAW_DEG_PER_SEC,
  basePitchDegPerSec = VIRTUAL_LOOK_PITCH_DEG_PER_SEC,
  sensitivity = 1,
  invertY = false
): { yawDeg: number; pitchDeg: number } {
  if (!Number.isFinite(dt) || dt <= 0) {
    return { yawDeg, pitchDeg };
  }
  const invY = invertY ? -1 : 1;
  const nextYaw =
    ((yawDeg + vLook.yaw * baseYawDegPerSec * sensitivity * dt) % 360 + 360) % 360;
  const nextPitch = Math.max(
    -85,
    Math.min(85, pitchDeg + vLook.pitch * basePitchDegPerSec * sensitivity * invY * dt)
  );
  return { yawDeg: nextYaw, pitchDeg: nextPitch };
}
