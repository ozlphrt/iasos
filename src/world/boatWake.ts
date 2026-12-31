import * as THREE from 'three';
import type { LightingPreset } from '../state/useIasosStore.ts';
import { SEA_LEVEL_Y } from './terrain.ts';

export const WAKE_SEGMENTS = 28;
export const WAKE_FADE_NEAR_M = 240;
export const WAKE_FADE_FAR_M = 480;

export interface BoatWakeConfig {
  hullLength: number;
  hullBeam: number;
  cruiseSpeed: number;
  /** Relative hull displacement (0.3..1.2); drives wake length, spread, crest amplitude & foam. */
  displacementFactor?: number;
}

export interface BoatWakeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: { value: number };
  uSpeedNorm: { value: number };
  uWakeOpacity: { value: number };
  uDisplacement: { value: number };
  uDistFade: { value: number };
  uBowRatio: { value: number };
  uFoamColor: { value: THREE.Color };
  uTroughColor: { value: THREE.Color };
}

export function getWakeFoamColor(preset: LightingPreset, target = new THREE.Color()): THREE.Color {
  switch (preset) {
    case 'daylight':
      return target.set('#e4f0f5');
    case 'sunrise':
      return target.set('#e8cfb9');
    case 'late_afternoon':
      return target.set('#dfcbb6');
    case 'full_moon':
      return target.set('#5e738c');
  }
}

export function getWakeTroughColor(preset: LightingPreset, target = new THREE.Color()): THREE.Color {
  switch (preset) {
    case 'daylight':
      return target.set('#144156');
    case 'sunrise':
      return target.set('#162c3f');
    case 'late_afternoon':
      return target.set('#15293a');
    case 'full_moon':
      return target.set('#070d16');
  }
}

const WAKE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WAKE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpeedNorm;
  uniform float uWakeOpacity;
  uniform float uDisplacement;
  uniform float uDistFade;
  uniform float uBowRatio;
  uniform vec3 uFoamColor;
  uniform vec3 uTroughColor;
  varying vec2 vUv;

  float wHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
      mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float speedFade = smoothstep(0.08, 0.48, uSpeedNorm);
    float vis = speedFade * uWakeOpacity * uDistFade;
    if (vis < 0.004) discard;

    float v = clamp(vUv.y, 0.0, 1.0);
    float ax = abs(vUv.x * 2.0 - 1.0);
    float disp = clamp(uDisplacement, 0.30, 1.25);

    // Low-frequency organic breakup so wake edges never read as geometric white triangles
    float n1 = wNoise(vec2(vUv.x * 9.0 + 1.3, v * 16.0 - uTime * (0.9 + 0.9 * uSpeedNorm)));
    float n2 = wNoise(vec2(vUv.x * 19.0 - 2.7, v * 32.0 - uTime * (1.3 + 1.1 * uSpeedNorm)));
    float breakup = 0.62 + 0.38 * mix(n1, n2, 0.45);

    // Subtle curved bow-wave collar parting cleanly around the stem
    float bowLen = max(0.07, uBowRatio);
    float bowT = clamp(v / bowLen, 0.0, 1.0);
    float bowCenter = mix(0.05, 0.28, pow(bowT, 0.78));
    float bowDist = abs(ax - bowCenter);
    float bowCrest = exp(-pow(bowDist / (0.075 + 0.03 * bowT), 2.0)) *
                     smoothstep(0.0, 0.025, v) *
                     (1.0 - smoothstep(bowLen * 0.55, bowLen * 1.45, v));
    float bowTrough = exp(-pow((ax - (bowCenter + 0.09)) / 0.09, 2.0)) *
                      smoothstep(0.01, 0.04, v) *
                      (1.0 - smoothstep(bowLen * 0.7, bowLen * 1.6, v));

    // Kelvin diverging side wave crests flanked by shaded darker sea troughs (~19.5 deg envelope)
    float armX = mix(0.18, 0.74, pow(v, 0.86));
    float ripplePhase = v * 38.0 - uTime * (2.6 + 2.4 * uSpeedNorm) + ax * 12.0;
    float waveMod = 0.72 + 0.28 * sin(ripplePhase);
    float armWidth = 0.052 + 0.068 * v;
    float crestOuter = exp(-pow((ax - armX) / armWidth, 2.0)) *
                       smoothstep(0.04, 0.14, v) * waveMod;
    float crestInner = exp(-pow((ax - armX * 0.64) / (armWidth * 0.9), 2.0)) *
                       smoothstep(0.09, 0.24, v) * 0.42 *
                       (0.70 + 0.30 * sin(ripplePhase * 0.78 - 1.1));

    // Companion dark wave troughs immediately inside and outside each Kelvin crest
    float troughOuter = exp(-pow((ax - (armX + armWidth * 1.15)) / (armWidth * 1.25), 2.0)) *
                        smoothstep(0.05, 0.18, v);
    float troughInner = exp(-pow((ax - max(0.0, armX - armWidth * 1.25)) / (armWidth * 1.35), 2.0)) *
                        smoothstep(0.08, 0.22, v) * 0.75;

    // Gentle low-contrast aerated stern slick (NOT motorboat whitewater!)
    float slickNoise = 0.55 + 0.45 * n1;
    float sternSlick = exp(-ax * ax * mix(18.0, 7.5, v)) *
                       smoothstep(0.09, 0.20, v) *
                       exp(-max(0.0, v - 0.14) * 2.8) *
                       0.34 * slickNoise;

    float foam = (bowCrest * 0.68 + crestOuter * 0.56 + crestInner * 0.38 + sternSlick) * breakup * (0.58 + 0.48 * disp);
    float trough = (bowTrough * 0.55 + troughOuter * 0.62 + troughInner * 0.48) * (0.65 + 0.35 * n1) * (0.55 + 0.45 * disp);

    // Smooth lateral & longitudinal envelopes — zero hard polygon borders
    float edgeFade = 1.0 - smoothstep(0.74, 0.99, ax);
    float tailFade = (1.0 - smoothstep(0.42, 0.99, v)) * smoothstep(0.0, 0.02, v);

    float totalSignal = foam + trough * 0.65;
    if (totalSignal < 0.008) discard;

    float foamMix = clamp(foam / max(0.02, foam + trough * 0.78), 0.0, 1.0);
    // Keep peak wake alpha subtly bounded <= 0.48 so water always reads cleanly beneath it
    float alpha = clamp(foam * 0.44 + trough * 0.26, 0.0, 0.48) * edgeFade * tailFade * vis;
    if (alpha < 0.004) discard;

    vec3 col = mix(uTroughColor, uFoamColor, foamMix);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createBoatWakeMaterial(initialPreset: LightingPreset = 'late_afternoon'): THREE.ShaderMaterial {
  const uniforms: BoatWakeUniforms = {
    uTime: { value: 0 },
    uSpeedNorm: { value: 0 },
    uWakeOpacity: { value: 0 },
    uDisplacement: { value: 0.75 },
    uDistFade: { value: 1.0 },
    uBowRatio: { value: 0.14 },
    uFoamColor: { value: getWakeFoamColor(initialPreset) },
    uTroughColor: { value: getWakeTroughColor(initialPreset) },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WAKE_VERT,
    fragmentShader: WAKE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/**
 * Zero-allocation world-space wake ribbon tracking a vessel's historical curved path.
 * Station 0 stays locked to the bow; station 1 tracks mid-hull; stations 2..N trail
 * smoothly along prior world positions so wakes curve naturally through turns.
 */
export class VesselWakeRibbon {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly config: BoatWakeConfig;
  readonly displacementFactor: number;
  readonly wakeLength: number;
  readonly stepLen: number;

  private readonly spineX = new Float32Array(WAKE_SEGMENTS);
  private readonly spineZ = new Float32Array(WAKE_SEGMENTS);
  private readonly spineSpeed = new Float32Array(WAKE_SEGMENTS);
  private readonly positions = new Float32Array(WAKE_SEGMENTS * 2 * 3);
  private readonly posAttr: THREE.BufferAttribute;

  private lastX = 0;
  private lastZ = 0;
  private lastHeading = 0;
  private initialized = false;
  private smoothedSpeed = 0;
  private wakeOpacity = 0;
  private travelAccum = 0;
  isVisible = false;

  constructor(config: BoatWakeConfig, initialPreset: LightingPreset = 'late_afternoon') {
    this.config = config;
    const disp = Math.max(0.3, Math.min(1.25, config.displacementFactor ?? 0.75));
    this.displacementFactor = disp;
    this.wakeLength = Math.max(14.0, Math.min(54.0, config.hullLength * (1.95 + 1.15 * disp)));
    this.stepLen = Math.max(0.65, Math.min(3.2, this.wakeLength / (WAKE_SEGMENTS - 1)));

    const uvs = new Float32Array(WAKE_SEGMENTS * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < WAKE_SEGMENTS; i++) {
      const v = i / (WAKE_SEGMENTS - 1);
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;
      if (i < WAKE_SEGMENTS - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);

    this.material = createBoatWakeMaterial(initialPreset);
    this.material.uniforms.uDisplacement.value = disp;
    this.material.uniforms.uBowRatio.value = Math.max(
      0.08,
      Math.min(0.22, (config.hullLength * 0.42) / this.wakeLength)
    );
  }

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();

  /** Pre-seed spine backward along a closed Catmull-Rom curve so frame 1 already shows a curved wake. */
  seedFromCurve(
    curve: THREE.CatmullRomCurve3,
    uNow: number,
    totalCurveLength: number,
    cruiseSpeed: number
  ): void {
    const safeLen = Math.max(1, totalCurveLength);
    curve.getPointAt(uNow % 1, this.tmpPos);
    curve.getTangentAt(uNow % 1, this.tmpTan);
    const heading = Math.atan2(this.tmpTan.x, this.tmpTan.z);
    this.lastX = this.tmpPos.x;
    this.lastZ = this.tmpPos.z;
    this.lastHeading = heading;
    this.smoothedSpeed = cruiseSpeed;
    this.wakeOpacity = cruiseSpeed > 0.08 ? 0.90 : 0;
    this.travelAccum = 0;
    this.initialized = true;

    const bowOffset = this.config.hullLength * 0.52;
    for (let i = 0; i < WAKE_SEGMENTS; i++) {
      // Strictly monotonic ordering: station 0 = bow (-bowOffset), station 1 = midship (0), stations 2..N trail astern
      const distBack = i === 0 ? -bowOffset : (i - 1) * this.stepLen;
      const u = (((uNow - distBack / safeLen) % 1) + 1) % 1;
      curve.getPointAt(u, this.tmpPos);
      this.spineX[i] = this.tmpPos.x;
      this.spineZ[i] = this.tmpPos.z;
      this.spineSpeed[i] = cruiseSpeed;
    }
    this.rebuildVertices(heading);
  }

  get speedNorm(): number {
    return this.material.uniforms.uSpeedNorm.value as number;
  }

  get opacity(): number {
    return this.material.uniforms.uWakeOpacity.value as number;
  }

  get distFade(): number {
    return this.material.uniforms.uDistFade.value as number;
  }

  /** Read historical spine coordinates (used by tests to verify curved turn retention). */
  getSpinePoint(station: number): { x: number; z: number } {
    const i = Math.max(0, Math.min(WAKE_SEGMENTS - 1, station));
    return { x: this.spineX[i], z: this.spineZ[i] };
  }

  /** Advance wake history & shader uniforms without any per-frame heap allocations. */
  update(
    x: number,
    z: number,
    headingY: number,
    dt: number,
    timeSec: number,
    lightingPreset: LightingPreset,
    camX?: number,
    camZ?: number
  ): void {
    const bowOffset = this.config.hullLength * 0.52;
    const sinH = Math.sin(headingY);
    const cosH = Math.cos(headingY);
    const bowX = x + sinH * bowOffset;
    const bowZ = z + cosH * bowOffset;

    if (!this.initialized) {
      this.initialized = true;
      this.lastX = x;
      this.lastZ = z;
      this.lastHeading = headingY;
      for (let i = 0; i < WAKE_SEGMENTS; i++) {
        const back = i * this.stepLen;
        this.spineX[i] = bowX - sinH * back;
        this.spineZ[i] = bowZ - cosH * back;
        this.spineSpeed[i] = 0;
      }
      this.smoothedSpeed = 0;
      this.wakeOpacity = 0;
      this.rebuildVertices(headingY);
    }

    if (dt > 0) {
      const moved = Math.hypot(x - this.lastX, z - this.lastZ);
      const instSpeed = moved / dt;
      const alpha = 1 - Math.exp(-dt * 4.0);
      this.smoothedSpeed += (instSpeed - this.smoothedSpeed) * alpha;
      this.lastX = x;
      this.lastZ = z;
      this.lastHeading = headingY;

      this.travelAccum += moved;
      while (this.travelAccum >= this.stepLen) {
        this.travelAccum -= this.stepLen;
        for (let i = WAKE_SEGMENTS - 1; i >= 2; i--) {
          this.spineX[i] = this.spineX[i - 1];
          this.spineZ[i] = this.spineZ[i - 1];
          this.spineSpeed[i] = this.spineSpeed[i - 1];
        }
        this.spineX[1] = x;
        this.spineZ[1] = z;
        this.spineSpeed[1] = this.smoothedSpeed;
      }

      // Lock bow to hull stem and station 1 to midship; stations 2..N stay on historical path
      this.spineX[0] = bowX;
      this.spineZ[0] = bowZ;
      this.spineSpeed[0] = this.smoothedSpeed;
      this.spineX[1] = x;
      this.spineZ[1] = z;
      this.spineSpeed[1] = this.smoothedSpeed;

      const targetOpacity = this.smoothedSpeed < 0.08 ? 0 : 0.92;
      this.wakeOpacity += (targetOpacity - this.wakeOpacity) * (1 - Math.exp(-dt * 2.8));
      if (this.smoothedSpeed < 0.08 && this.wakeOpacity < 0.01) {
        this.wakeOpacity = 0;
      }
    }

    let distFade = 1.0;
    if (typeof camX === 'number' && typeof camZ === 'number') {
      const dist = Math.hypot(x - camX, z - camZ);
      if (dist > WAKE_FADE_NEAR_M) {
        const t = Math.max(0, Math.min(1, (dist - WAKE_FADE_NEAR_M) / (WAKE_FADE_FAR_M - WAKE_FADE_NEAR_M)));
        distFade = 1.0 - t * t * (3.0 - 2.0 * t);
      }
    }

    const speedNorm =
      this.config.cruiseSpeed > 0.001
        ? Math.max(0, Math.min(1.5, this.smoothedSpeed / this.config.cruiseSpeed))
        : 0;
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uSpeedNorm.value = speedNorm;
    this.material.uniforms.uWakeOpacity.value = this.wakeOpacity;
    this.material.uniforms.uDistFade.value = distFade;
    getWakeFoamColor(lightingPreset, this.material.uniforms.uFoamColor.value as THREE.Color);
    getWakeTroughColor(lightingPreset, this.material.uniforms.uTroughColor.value as THREE.Color);

    this.isVisible = this.wakeOpacity >= 0.005 && speedNorm >= 0.05 && distFade >= 0.01;
    if (this.isVisible || dt === 0) {
      this.rebuildVertices(this.lastHeading);
    }
  }

  private rebuildVertices(fallbackHeadingY: number): void {
    const speedNorm = Math.max(0, Math.min(1.35, this.speedNorm || 0));
    const y = SEA_LEVEL_Y + 0.044;
    const beam = this.config.hullBeam;
    const dispScale = 0.72 + 0.42 * this.displacementFactor;
    let prevNx = Math.cos(fallbackHeadingY);
    let prevNz = -Math.sin(fallbackHeadingY);

    for (let i = 0; i < WAKE_SEGMENTS; i++) {
      const v = i / (WAKE_SEGMENTS - 1);
      let dx: number;
      let dz: number;
      if (i === 0) {
        dx = this.spineX[0] - this.spineX[1];
        dz = this.spineZ[0] - this.spineZ[1];
      } else if (i === WAKE_SEGMENTS - 1) {
        dx = this.spineX[i - 1] - this.spineX[i];
        dz = this.spineZ[i - 1] - this.spineZ[i];
      } else {
        dx = this.spineX[i - 1] - this.spineX[i + 1];
        dz = this.spineZ[i - 1] - this.spineZ[i + 1];
      }
      const len = Math.hypot(dx, dz);
      let nx: number;
      let nz: number;
      if (len > 1e-4) {
        const rawNx = dz / len;
        const rawNz = -dx / len;
        // Blend slightly with previous station normal to prevent kinks on tight turns
        const bx = i === 0 ? rawNx : prevNx * 0.25 + rawNx * 0.75;
        const bz = i === 0 ? rawNz : prevNz * 0.25 + rawNz * 0.75;
        const bl = Math.hypot(bx, bz);
        nx = bl > 1e-4 ? bx / bl : rawNx;
        nz = bl > 1e-4 ? bz / bl : rawNz;
        prevNx = nx;
        prevNz = nz;
      } else {
        nx = prevNx;
        nz = prevNz;
      }

      const halfW =
        beam * 0.56 + beam * dispScale * (0.28 + 2.45 * Math.pow(v, 0.92) * (0.50 + 0.50 * speedNorm));
      const sx = this.spineX[i];
      const sz = this.spineZ[i];
      const idx = i * 6;
      // Left vertex (uv.x = 0)
      this.positions[idx + 0] = sx - nx * halfW;
      this.positions[idx + 1] = y;
      this.positions[idx + 2] = sz - nz * halfW;
      // Right vertex (uv.x = 1)
      this.positions[idx + 3] = sx + nx * halfW;
      this.positions[idx + 4] = y;
      this.positions[idx + 5] = sz + nz * halfW;
    }
    this.posAttr.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
