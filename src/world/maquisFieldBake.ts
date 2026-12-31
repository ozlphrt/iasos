import * as THREE from 'three';
import { GLSL_LAYERED_NOISE, GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';
import { GLSL_MB_BASE_FIELD } from './mediterraneanBushTexture.ts';
import { buildTerrainTopoClearanceTexture } from './terrainDistribution.ts';
import { TERRAIN_MAX_X, TERRAIN_MAX_Z, TERRAIN_MIN_X, TERRAIN_MIN_Z } from './terrain.ts';

/**
 * One-time GPU bake packing ALL FOUR deterministic terrain distribution masks into the single
 * existing mipmapped world-space texture (`uMbField`) — zero extra runtime sampler!
 *
 * Channels (RGBA8, NoColorSpace, NoBlending, mipmapped):
 *   R = scrubBase      — organic multi-scale phrygana/maquis density (gated by siteClear)
 *   G = screeMask      — limestone scree/cobbles (slope, convex ribs, gullies, path shoulders)
 *   B = gravelEarth    — exposed dusty calcareous earth & 2–5 cm fine gravel vs dry grass
 *   A = siteClear      — 0.0 inside streets/plazas/monuments/buildings/harbours, 1.0 open hills
 *
 * 1024² covers ~0.95 m/texel on Balanced; 2048² on High; 512² on Low.
 * Re-baked ONLY when the procedural noise seed changes.
 */
export interface MaquisFieldBaker {
  texture: THREE.Texture;
  /** vec4(minX, minZ, 1/sizeX, 1/sizeZ) for `uv = (worldXZ - rect.xy) * rect.zw`. */
  rect: THREE.Vector4;
  /** Seed of the most recent bake. */
  seed: number;
  bake: (seed: number) => void;
  dispose: () => void;
}

const BAKE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BAKE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec4 uRect; // minX, minZ, sizeX, sizeZ
uniform float uSeed;
uniform sampler2D uTopoClear;
${GLSL_SEEDED_TWO_SCALE_NOISE}
${GLSL_LAYERED_NOISE}
${GLSL_MB_BASE_FIELD}

void main() {
  vec2 wp = uRect.xy + vUv * uRect.zw;
  vec4 tc = texture2D(uTopoClear, vUv);
  float siteClear = tc.r;
  float slope = tc.g * 0.5;          // decoded back to [0..0.5]
  float erosion = tc.b;              // <0.5 convex bedrock rib, >0.5 concave scree gully
  float shoulder = tc.a;             // rocky limestone margin along hillside paths

  // Base organic maquis/phrygana density (matches GLSL_MB_BASE_FIELD for shadow offset compatibility)
  float mbRaw = mbBaseAnalytic(wp, uSeed);

  // Domain-warped multiscale geological patch fields (non-periodic, zero camo bands or circles)
  vec2 warp = vec2(
    lnFbm(wp * 0.018 + vec2(7.3, -4.1), uSeed + 131.0, 2, 0.52) - 0.5,
    lnFbm(wp * 0.018 + vec2(-5.7, 9.4), uSeed + 173.0, 2, 0.52) - 0.5
  ) * 18.0;
  vec2 wpW = wp + warp;
  float meso = lnFbm(wpW * 0.045 + vec2(3.1, 6.7), uSeed + 601.0, 3, 0.54);
  float ridge = lnRidged(wpW * 0.025 + vec2(-4.2, 8.1), uSeed + 811.0, 2, 0.5);
  float finePatch = lnFbm(wp * 0.13 + vec2(11.7, -9.3), uSeed + 997.0, 2, 0.5);

  // Irregular organic fallow/cultivated clearings on gentle coastal flats so terrain never reads uniformly green
  float clearNoise = lnFbm(lnDomainWarp(wp * 0.0085, uSeed + 1217.0, 0.22), uSeed + 1217.0, 2, 0.5);
  float flatPlain = 1.0 - smoothstep(0.05, 0.14, slope);
  float clearing = smoothstep(0.62, 0.84, clearNoise) * flatPlain;

  // Gully bonus encourages scrub along sheltered concave moisture draws; convex bedrock ribs shed scrub
  float gullyBonus = smoothstep(0.49, 0.64, erosion) * 0.14;
  float ribPenalty = (1.0 - smoothstep(0.36, 0.49, erosion)) * 0.14;
  float scrubBase = clamp(mbRaw + gullyBonus - ribPenalty - clearing * 0.22, 0.0, 1.0) * smoothstep(0.02, 0.25, siteClear);

  // Irregular limestone scree accumulation: slopes + convex ribs + concave talus washes + lowland rubble + wall footings/shoulders
  float slopeScree = smoothstep(0.025, 0.16, slope) * 0.88;
  float convexRib = (1.0 - smoothstep(0.36, 0.52, erosion)) * 0.42;
  float concaveWash = smoothstep(0.50, 0.65, erosion) * 0.56 * smoothstep(0.015, 0.14, slope + 0.02);
  float patchBreak = smoothstep(0.22, 0.74, meso * 0.50 + ridge * 0.34 + finePatch * 0.16);
  float hillScree = (slopeScree + convexRib + concaveWash) * (0.44 + 0.78 * patchBreak) + 0.22 * patchBreak;
  float shoulderScree = shoulder * (0.78 + 0.22 * finePatch);
  float screeMask = clamp(max(hillScree, shoulderScree) * (0.28 + 0.72 * siteClear), 0.0, 1.0);

  // Exposed dusty calcareous earth & 2–5 cm fine gravel vs dry Mediterranean grass
  float dryBias = 1.0 - smoothstep(0.38, 0.70, scrubBase);
  float gravelEarth = clamp(
    smoothstep(0.22, 0.76, dryBias * 0.45 + meso * 0.30 + finePatch * 0.25 + shoulder * 0.38),
    0.0,
    1.0
  );

  gl_FragColor = vec4(scrubBase, screeMask, gravelEarth, siteClear);
}
`;

export function createMaquisFieldBaker(gl: THREE.WebGLRenderer, size: number): MaquisFieldBaker {
  const sizeX = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const sizeZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;
  const topoTex = buildTerrainTopoClearanceTexture(384);

  const rt = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    generateMipmaps: true,
    depthBuffer: false,
    stencilBuffer: false,
  });
  rt.texture.colorSpace = THREE.NoColorSpace;

  const material = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERTEX,
    fragmentShader: BAKE_FRAGMENT,
    uniforms: {
      uRect: { value: new THREE.Vector4(TERRAIN_MIN_X, TERRAIN_MIN_Z, sizeX, sizeZ) },
      uSeed: { value: 0 },
      uTopoClear: { value: topoTex },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    transparent: false,
    blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const baker: MaquisFieldBaker = {
    texture: rt.texture,
    rect: new THREE.Vector4(TERRAIN_MIN_X, TERRAIN_MIN_Z, 1 / sizeX, 1 / sizeZ),
    seed: Number.NaN,
    bake(seed: number) {
      material.uniforms.uSeed.value = seed;
      const prevTarget = gl.getRenderTarget();
      gl.setRenderTarget(rt);
      gl.render(scene, camera);
      gl.setRenderTarget(prevTarget);
      baker.seed = seed;
    },
    dispose() {
      rt.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
  return baker;
}
