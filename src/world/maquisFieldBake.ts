import * as THREE from 'three';
import { GLSL_LAYERED_NOISE, GLSL_SEEDED_TWO_SCALE_NOISE } from './seededNoise.ts';
import { GLSL_MB_BASE_FIELD } from './mediterraneanBushTexture.ts';
import { TERRAIN_MAX_X, TERRAIN_MAX_Z, TERRAIN_MIN_X, TERRAIN_MIN_Z } from './terrain.ts';

/**
 * One-time GPU bake of the low-frequency Mediterranean maquis density (macro belt + meso clumps)
 * over the whole near-terrain rectangle. The terrain fragment shader then replaces ~20 value-noise
 * evaluations per pixel (x2 for the sun-side shadow tap) with two texture taps; only the cheap
 * micro ruffle stays analytic. Rebaked only when the noise seed changes.
 *
 * Texture: RGBA8, R = base density in [0, 1], bilinear + mipmapped (also pre-filters the field for
 * distant views). 2048² covers ~0.47 x 0.56 m/texel; 1024² on Low.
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
${GLSL_SEEDED_TWO_SCALE_NOISE}
${GLSL_LAYERED_NOISE}
${GLSL_MB_BASE_FIELD}
void main() {
  vec2 wp = uRect.xy + vUv * uRect.zw;
  float b = mbBaseAnalytic(wp, uSeed);
  gl_FragColor = vec4(b, b, b, 1.0);
}
`;

export function createMaquisFieldBaker(gl: THREE.WebGLRenderer, size: number): MaquisFieldBaker {
  const sizeX = TERRAIN_MAX_X - TERRAIN_MIN_X;
  const sizeZ = TERRAIN_MAX_Z - TERRAIN_MIN_Z;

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
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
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
