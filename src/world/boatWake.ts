import * as THREE from 'three';
import type { LightingPreset } from '../state/useIasosStore.ts';
import { SEA_LEVEL_Y } from './terrain.ts';

export const WAKE_SEGMENTS = 22;

export interface BoatWakeConfig {
  hullLength: number;
  hullBeam: number;
  cruiseSpeed: number;
}

export interface BoatWakeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: { value: number };
  uSpeedNorm: { value: number };
  uWakeOpacity: { value: number };
  uBowRatio: { value: number };
  uFoamColor: { value: THREE.Color };
}

export function getWakeFoamColor(preset: LightingPreset, target = new THREE.Color()): THREE.Color {
  switch (preset) {
    case 'daylight':
      return target.set('#eef6f9');
    case 'sunrise':
      return target.set('#f3dcc8');
    case 'late_afternoon':
      return target.set('#ecd8c2');
    case 'full_moon':
      return target.set('#788ea6');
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
  uniform float uBowRatio;
  uniform vec3 uFoamColor;
  varying vec2 vUv;

  void main() {
    float speedFade = smoothstep(0.05, 0.45, uSpeedNorm);
    float opacity = speedFade * uWakeOpacity;
    if (opacity < 0.004) discard;

    float v = clamp(vUv.y, 0.0, 1.0);
    float ax = abs(vUv.x * 2.0 - 1.0);

    // Horseshoe bow wave crest hugging the stem and sweeping smoothly into Kelvin V-arms
    float bowLen = max(0.08, uBowRatio);
    float bowT = v / bowLen;
    float bowCenter = mix(0.06, 0.34, clamp(bowT, 0.0, 1.0));
    float bowCrest = exp(-pow((ax - bowCenter) / 0.11, 2.0)) *
                     smoothstep(0.0, 0.03, v) *
                     (1.0 - smoothstep(bowLen * 0.65, bowLen * 1.45, v));

    // Expanding Kelvin V-wake arms (~19.5° half-angle mapped across widening ribbon UV)
    float armX = mix(0.20, 0.78, pow(v, 0.85));
    float chevron = 0.78 + 0.22 * sin(v * 42.0 - uTime * (3.5 + 3.5 * uSpeedNorm) + ax * 10.0);
    float primaryArm = exp(-pow((ax - armX) / (0.068 + 0.065 * v), 2.0)) *
                       smoothstep(0.04, 0.14, v) * chevron;
    float innerArm = exp(-pow((ax - armX * 0.66) / (0.058 + 0.055 * v), 2.0)) *
                     smoothstep(0.08, 0.22, v) * 0.44 *
                     (0.75 + 0.25 * sin(v * 32.0 - uTime * 3.0 + ax * 6.0));

    // Aerated stern wash trailing behind transom
    float washRipple = 0.68 + 0.32 * sin(v * 36.0 - uTime * 4.8) * cos(ax * 14.0 + uTime * 1.6);
    float sternWash = exp(-ax * ax * 14.0) *
                      smoothstep(0.10, 0.22, v) *
                      exp(-max(0.0, v - 0.16) * 2.6) *
                      0.55 * washRipple;

    float crestPeak = clamp(bowCrest * 1.15 + primaryArm + innerArm * 0.7, 0.0, 1.0);
    float edgeFade = 1.0 - smoothstep(0.84, 1.0, ax);
    float tailFade = (1.0 - smoothstep(0.58, 1.0, v)) * smoothstep(0.0, 0.025, v);
    float rawAlpha = clamp(bowCrest * 0.92 + primaryArm * 0.82 + innerArm + sternWash, 0.0, 0.88);
    float alpha = rawAlpha * edgeFade * tailFade * opacity;
    if (alpha < 0.004) discard;

    vec3 col = mix(uFoamColor * 0.78, uFoamColor * 1.08, crestPeak);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createBoatWakeMaterial(initialPreset: LightingPreset = 'late_afternoon'): THREE.ShaderMaterial {
  const uniforms: BoatWakeUniforms = {
    uTime: { value: 0 },
    uSpeedNorm: { value: 0 },
    uWakeOpacity: { value: 0 },
    uBowRatio: { value: 0.16 },
    uFoamColor: { value: getWakeFoamColor(initialPreset) },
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
 * Zero-allocation world-space wake ribbon tracking a vessel's curved path history.
 * Station 0 stays locked to the bow; station 1 stays mid-hull; stations 2..N trail
 * smoothly along the historical path so wakes curve naturally through turns.
 */
export class VesselWakeRibbon {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly config: BoatWakeConfig;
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
    this.wakeLength = Math.max(14.0, Math.min(46.0, config.hullLength * 2.65));
    this.stepLen = Math.max(0.7, Math.min(3.5, this.wakeLength / (WAKE_SEGMENTS - 1)));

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
    this.material.uniforms.uBowRatio.value = Math.max(
      0.10,
      Math.min(0.24, (config.hullLength * 0.45) / this.wakeLength)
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
    this.wakeOpacity = cruiseSpeed > 0.08 ? 0.85 : 0;
    this.travelAccum = 0;
    this.initialized = true;

    const bowOffset = this.config.hullLength * 0.52;
    for (let i = 0; i < WAKE_SEGMENTS; i++) {
      const distBack = i * this.stepLen - bowOffset;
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

  /** Advance wake history & shader uniforms without any per-frame heap allocations. */
  update(
    x: number,
    z: number,
    headingY: number,
    dt: number,
    timeSec: number,
    lightingPreset: LightingPreset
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

      // Always keep bow locked strictly to the hull stem and station 1 tracking midship
      this.spineX[0] = bowX;
      this.spineZ[0] = bowZ;
      this.spineSpeed[0] = this.smoothedSpeed;
      this.spineX[1] = x;
      this.spineZ[1] = z;
      this.spineSpeed[1] = this.smoothedSpeed;

      const targetOpacity = this.smoothedSpeed < 0.06 ? 0 : 0.88;
      this.wakeOpacity += (targetOpacity - this.wakeOpacity) * (1 - Math.exp(-dt * 2.8));
      if (this.smoothedSpeed < 0.06 && this.wakeOpacity < 0.01) {
        this.wakeOpacity = 0;
      }
    }

    const speedNorm =
      this.config.cruiseSpeed > 0.001
        ? Math.max(0, Math.min(1.5, this.smoothedSpeed / this.config.cruiseSpeed))
        : 0;
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uSpeedNorm.value = speedNorm;
    this.material.uniforms.uWakeOpacity.value = this.wakeOpacity;
    getWakeFoamColor(lightingPreset, this.material.uniforms.uFoamColor.value as THREE.Color);

    this.isVisible = this.wakeOpacity >= 0.005 && speedNorm >= 0.04;
    if (this.isVisible || dt === 0) {
      this.rebuildVertices(this.lastHeading);
    }
  }

  private rebuildVertices(fallbackHeadingY: number): void {
    const speedNorm = Math.max(0, Math.min(1.35, this.speedNorm || 0));
    const y = SEA_LEVEL_Y + 0.048;
    const beam = this.config.hullBeam;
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
        // Right-hand perpendicular to travel direction (+Z bow -> +X right)
        nx = dz / len;
        nz = -dx / len;
        prevNx = nx;
        prevNz = nz;
      } else {
        nx = prevNx;
        nz = prevNz;
      }

      const halfW =
        beam * 0.58 + beam * (0.32 + 2.35 * v * (0.55 + 0.45 * speedNorm));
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
