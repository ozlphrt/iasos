import * as THREE from 'three';
import type { Confidence } from '../data/schemas.ts';
import { getConfidenceMeta } from '../data/schemas.ts';
import { createSeededRandom } from './coordinates.ts';
import { sampleTerrainHeight } from './terrain.ts';
import {
  bindAtmosphereUniforms,
  buildAtmoFogFragmentChunk,
  GLSL_ATMO_UNIFORMS,
} from './atmosphericFog.ts';
import {
  DEFAULT_NOISE_PARAMS,
  GLSL_LAYERED_NOISE,
  GLSL_SEEDED_TWO_SCALE_NOISE,
} from './seededNoise.ts';
import {
  bakeBrazierCoalNormalMap,
  bakeBronzeGrilleNormalMap,
  bakeOliveBarkNormalKit,
  createDetailNormalLibrary,
  DEFAULT_NORMAL_PARAMS,
  GLSL_RNM_NORMAL_BLENDING,
  heightToNormalCanvasScharr,
} from './normalMapping.ts';
import {
  bakeAgedCedarTimber,
  bakeCarianAshlarLimestone,
  bakeCarianTheatreLimestone,
  bakeCarvedMarbleTrim,
  bakeCastOxidizedBronze,
  bakeClassicalReliefAtlas,
  bakeDomesticLimePlaster,
  bakeFiredTerracottaClay,
  bakeFlutedMarbleColumn,
  bakeProconnesosMarblePaving,
  bakeRomanTegulaImbrexRoof,
  bakeWorkedCarianStone,
  bakeWovenFlaxLinen,
  type MultilayerBakeOpts,
} from './multilayerTextures.ts';

export interface ProceduralTextureParams {
  patternScale: number;
  patternDensity?: number;
  contrast?: number;
  variation: number;
  surfaceDetail?: number;
  weathering?: number;
  seed: number;
}

export const DEFAULT_TEXTURE_PARAMS: Required<ProceduralTextureParams> = {
  patternScale: 2.25,
  patternDensity: 2.25,
  contrast: 2.8,
  variation: 3.45,
  surfaceDetail: 4.85,
  weathering: 2.6,
  seed: 1500,
};

function clampRange(v: number | undefined, lo: number, hi: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeTextureParams(
  params: Partial<ProceduralTextureParams> = DEFAULT_TEXTURE_PARAMS
): Required<ProceduralTextureParams> {
  return {
    patternScale: clampRange(params.patternScale, 0.5, 4.8, DEFAULT_TEXTURE_PARAMS.patternScale),
    patternDensity: clampRange(params.patternDensity, 0.5, 5.4, DEFAULT_TEXTURE_PARAMS.patternDensity),
    contrast: clampRange(params.contrast, 0.5, 4.8, DEFAULT_TEXTURE_PARAMS.contrast),
    variation: clampRange(params.variation, 0.0, 4.5, DEFAULT_TEXTURE_PARAMS.variation),
    surfaceDetail: clampRange(params.surfaceDetail, 0.3, 5.4, DEFAULT_TEXTURE_PARAMS.surfaceDetail),
    weathering: clampRange(params.weathering, 0.0, 4.8, DEFAULT_TEXTURE_PARAMS.weathering),
    seed: typeof params.seed === 'number' && Number.isFinite(params.seed) ? Math.round(params.seed) : DEFAULT_TEXTURE_PARAMS.seed,
  };
}

export function getBakedTextureCacheKey(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): string {
  const p = normalizeTextureParams(params);
  return `${p.seed}|${p.patternScale.toFixed(2)}|${p.patternDensity.toFixed(2)}|${p.contrast.toFixed(2)}|${p.variation.toFixed(2)}|${p.surfaceDetail.toFixed(2)}|${p.weathering.toFixed(2)}`;
}

const staticBakeCache = new Map<string, unknown>();
let bakedTextureRebuildCount = 0;

/**
 * Caches baked static procedural outputs keyed by (seed, patternScale, variation)
 * so unchanged parameters never regenerate results per frame.
 */
export function getOrBakeStaticProceduralSet<T>(
  namespace: string,
  params: ProceduralTextureParams,
  factory: (p: ProceduralTextureParams) => T
): T {
  const key = `${namespace}:${getBakedTextureCacheKey(params)}`;
  if (staticBakeCache.has(key)) {
    return staticBakeCache.get(key) as T;
  }
  bakedTextureRebuildCount += 1;
  const result = factory(params);
  staticBakeCache.set(key, result);
  return result;
}

export function getBakedTextureRebuildCount(): number {
  return bakedTextureRebuildCount;
}

/**
 * Architectural PBR Material Library v4:
 *   - Sharp 1024×1024 procedural albedo, roughness & Sobel-baked normal maps (#6, #7, #8)
 *   - Crisp world-space normal-map sampling via explicit dominant-axis TBN (zero 2×2 dFdx blocks!)
 *   - Unified single-hook shader enhancer combining world-box UVs, #9 triplanar rock,
 *     #12 subsurface scattering (SSS), #15 grazing Fresnel rim, and #19 subtle ground-bounce GI
 *   - Smart #11 Glass: fast Fresnel clearcoat (Low/Balanced, 0 extra passes) + true transmission (High)
 *   - #13 Alpha-masked Roman bronze diamond-lattice grilles & Mediterranean grass/olive tufts
 */

export interface MaterialKit {
  limestoneWall: THREE.MeshStandardMaterial;
  limestoneWallShaded: THREE.MeshStandardMaterial;
  limestoneDark: THREE.MeshStandardMaterial;
  limestoneTrim: THREE.MeshStandardMaterial;
  dressedPaleStone: THREE.MeshStandardMaterial;
  carvedReliefStone: THREE.MeshStandardMaterial;
  agoraMarblePaving: THREE.MeshStandardMaterial;
  agoraCenterEmblema: THREE.MeshStandardMaterial;
  agoraArcMarble: THREE.MeshStandardMaterial;
  agoraMarbleColumn: THREE.MeshStandardMaterial;
  agoraMarbleShaftGray: THREE.MeshStandardMaterial;
  columnMarbleTrim: THREE.MeshStandardMaterial;
  opusSectileVestibule: THREE.MeshStandardMaterial;
  polychromeAccentMarble: THREE.MeshStandardMaterial;
  polychromeArcMarble: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  plasterOchre: THREE.MeshStandardMaterial;
  domesticFacadeWarm: THREE.MeshStandardMaterial;
  domesticFacadeOchre: THREE.MeshStandardMaterial;
  terracottaRoof: THREE.MeshStandardMaterial;
  timberDark: THREE.MeshStandardMaterial;
  timberCeiling: THREE.MeshStandardMaterial;
  darkRecess: THREE.MeshStandardMaterial;
  houseLitRecess: THREE.ShaderMaterial;
  houseLightSpill: THREE.ShaderMaterial;
  bronzeHardware: THREE.MeshStandardMaterial;
  linenCanopy: THREE.MeshPhysicalMaterial;
  stoneRoad: THREE.MeshStandardMaterial;
  interpretivePath: THREE.MeshStandardMaterial;
  mosaicFloor: THREE.MeshStandardMaterial;
  theatreStone: THREE.MeshStandardMaterial;
  theatreSeatStone: THREE.MeshStandardMaterial;
  theatreAshlarStone: THREE.MeshStandardMaterial;
  theatreCurvedWall: THREE.MeshStandardMaterial;
  quayStone: THREE.MeshStandardMaterial;
  foliageCanopy: THREE.MeshStandardMaterial;
  foliageOliveSprite: THREE.MeshStandardMaterial;
  foliageCypress: THREE.MeshStandardMaterial;
  foliageScrub: THREE.MeshStandardMaterial;
  foliageOliveMid: THREE.MeshStandardMaterial;
  foliageCypressMid: THREE.MeshStandardMaterial;
  foliageHillCrown: THREE.MeshStandardMaterial;
  foliageDistantCrown: THREE.MeshStandardMaterial;
  foliageTrunk: THREE.MeshStandardMaterial;
  grassTuft: THREE.MeshStandardMaterial;
  boulderRock: THREE.MeshStandardMaterial;
  ledgeRock: THREE.MeshStandardMaterial;
  /** Vertex-coloured materials for the procedural house / wall / rock generators (per-block tone lives in geometry). */
  masonryLimestone: THREE.MeshStandardMaterial;
  /** Warm sunlit Carian limestone for dressed gate towers, quoins, coping & Isthmus Gate masonry (R6). */
  gateMasonryStone: THREE.MeshStandardMaterial;
  housePlaster: THREE.MeshStandardMaterial;
  houseTimber: THREE.MeshStandardMaterial;
  houseRoof: THREE.MeshStandardMaterial;
  fracturedRock: THREE.MeshStandardMaterial;
  romanGlass: THREE.MeshPhysicalMaterial;
  romanGlassTransmissive: THREE.MeshPhysicalMaterial;
  bronzeGrille: THREE.MeshStandardMaterial;
  brazierEmber: THREE.MeshStandardMaterial;
  oliveDepthMat: THREE.MeshDepthMaterial;
  cypressDepthMat: THREE.MeshDepthMaterial;
  scrubDepthMat: THREE.MeshDepthMaterial;
  grassDepthMat: THREE.MeshDepthMaterial;
  bronzeGrilleDepthMat: THREE.MeshDepthMaterial;
  contactAo: THREE.MeshBasicMaterial;
  evidenceWire: THREE.MeshBasicMaterial;
  confidenceMaterials: Record<'A' | 'B' | 'C' | 'D' | 'null', THREE.MeshStandardMaterial>;
  /** Updates normalScale on all UV-mapped materials without rebuilding shaders. */
  setNormalIntensity: (intensity: number) => void;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(x: number, y: number, per: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % per) + per) % per;
  const x1 = (x0 + 1) % per;
  const y0 = ((iy % per) + per) % per;
  const y1 = (y0 + 1) % per;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTile(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u * freq, v * freq, freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads a CC0 ambientCG 1K PBR set (color, OpenGL normal, roughness) from public/textures.
 * Textures stream in asynchronously; three.js renders them as soon as they arrive.
 */
function loadPbr(
  name: string,
  repeatX: number,
  repeatY: number,
  track: <T extends THREE.Texture>(t: T) => T,
  anisotropy = 8
) {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/${name}`;
  const prep = (tex: THREE.Texture, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = anisotropy;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return track(tex);
  };
  return {
    map: prep(loader.load(`${base}_color.jpg`), true),
    normalMap: prep(loader.load(`${base}_normal.jpg`), false),
    roughnessMap: prep(loader.load(`${base}_rough.jpg`), false),
  };
}

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  return heightToNormalCanvasScharr(heightCanvas, strength);
}

export type MaterialQuality = 'low' | 'balanced' | 'high';

let activeFastShader = false;

interface ArchitecturalEnhanceOpts {
  key: string;
  fastShader?: boolean;
  stoneWear?: boolean;
  worldBox?: {
    tileMeters: number;
    normalMap?: THREE.Texture;
    normalStrength?: number;
    patinaStrength?: number;
    minRoughness?: number;
    normalFadeRange?: [number, number];
    perSlabMacro?: boolean;
    alignToModelXZ?: boolean;
  };
  localWood?: {
    tileMeters: number;
    normalMap?: THREE.Texture;
    normalStrength?: number;
    patinaStrength?: number;
    minRoughness?: number;
    normalFadeRange?: [number, number];
  };
  proceduralAshlar?: {
    useMeshUv?: boolean;
    baseColor: [number, number, number];
    jointColor: [number, number, number];
    courseHeightM?: number;
    blockWidthM?: number;
    stoneNormalStrength?: number;
    normalMap?: THREE.Texture;
    normalFadeRange?: [number, number];
    minRoughness?: number;
  };
  proceduralFlagstone?: {
    rowHeightM?: number;
    slabMinW?: number;
    slabMaxW?: number;
    stoneNormalStrength?: number;
    normalMap?: THREE.Texture;
    normalFadeRange?: [number, number];
    minRoughness?: number;
    maxRoughness?: number;
    wearRoughnessDelta?: number;
    cornerRadiusCap?: number;
    cornerRadiusMax?: number;
    cornerRadiusVar?: number;
    jointWidth?: number;
    jointWidthVar?: number;
    bevelWidth?: number;
    bevelNormalStrength?: number;
    wallMode?: boolean;
    useMeshUv?: boolean;
    baseColor?: [number, number, number];
    jointColor?: [number, number, number];
  };
  proceduralPolychrome?: {
    slabW?: number;
    slabH?: number;
    stoneNormalStrength?: number;
    normalMap?: THREE.Texture;
    normalFadeRange?: [number, number];
    minRoughness?: number;
  };
  proceduralTerracotta?: {
    tileW?: number;
    tileL?: number;
    normalStrength?: number;
    normalMap?: THREE.Texture;
    normalFadeRange?: [number, number];
    minRoughness?: number;
  };
  triplanarRock?: boolean;
  columnDrums?: boolean;
  waterlineWetness?: { seaY: number; splashHeight: number };
  basalDamp?: { strength: number; heightTex?: THREE.Texture };
  woodAniso?: boolean;
  patinaMetal?: boolean;
  sss?: { color: [number, number, number]; strength: number };
  fresnelRim?: { color: [number, number, number]; strength: number; power?: number };
  bakedGI?: { bounceColor: [number, number, number]; strength: number };
  giVolume?: boolean;
  detailNormal?: {
    map: THREE.Texture;
    tileMeters: number;
    strength: number;
    useMeshUv?: boolean;
  };
}

/**
 * Unified single-hook shader enhancer for Three.js 0.187 MeshStandardMaterial.
 * Uses crisp baked world-space normal maps transformed by explicit dominant-axis TBN
 * (razor-sharp stone joints, zero 2×2 dFdx pixel blocks!), plus #9 triplanar rock,
 * #12 subsurface scattering, #15 grazing Fresnel rim, and #19 subtle ground-bounce GI.
 */
function makeNeutralGi3D(): THREE.Data3DTexture {
  const data = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.Data3DTexture(data, 1, 1, 1);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

const FALLBACK_GI_3D = makeNeutralGi3D();

/** Shared GI uniforms updated by SceneLighting / IasosWorld without rebuilding shaders. */
export const giEnabled = { value: 1.0 };
export const giIntensity = { value: 1.0 };
export const giUseVolume = { value: 0.0 };
export const giCivicUpTex: { value: THREE.Data3DTexture } = { value: FALLBACK_GI_3D };
export const giCivicSideTex: { value: THREE.Data3DTexture } = { value: FALLBACK_GI_3D };
export const giVillaUpTex: { value: THREE.Data3DTexture } = { value: FALLBACK_GI_3D };
export const giVillaSideTex: { value: THREE.Data3DTexture } = { value: FALLBACK_GI_3D };
export const giSunBounceCol = { value: new THREE.Color(0.94, 0.62, 0.36) };
export const giSkyBounceCol = { value: new THREE.Color(0.48, 0.46, 0.54) };
export const giSeaBounceCol = { value: new THREE.Color(0.22, 0.48, 0.52) };
export const giBrazierWorldPos = {
  value: [
    new THREE.Vector4(0, -100, 0, 0),
    new THREE.Vector4(0, -100, 0, 0),
    new THREE.Vector4(0, -100, 0, 0),
    new THREE.Vector4(0, -100, 0, 0),
  ],
};
export const giBrazierStrength = { value: 0.0 };
export const houseInteriorGlow = { value: 0.82 };
export const houseInteriorTime = { value: 0.0 };

export function resetGiFallbackTextures(): void {
  giCivicUpTex.value = FALLBACK_GI_3D;
  giCivicSideTex.value = FALLBACK_GI_3D;
  giVillaUpTex.value = FALLBACK_GI_3D;
  giVillaSideTex.value = FALLBACK_GI_3D;
}

const GLSL_GLOBAL_ILLUMINATION = /* glsl */ `
uniform float uGiEnabled;
uniform float uGiIntensity;
uniform float uGiUseVolume;
uniform mediump sampler3D uGiCivicUp;
uniform mediump sampler3D uGiCivicSide;
uniform mediump sampler3D uGiVillaUp;
uniform mediump sampler3D uGiVillaSide;
uniform vec3 uGiSunBounceCol;
uniform vec3 uGiSkyBounceCol;
uniform vec3 uGiSeaBounceCol;
uniform vec4 uGiBrazierPos[4];
uniform float uGiBrazierStrength;

vec3 giWorldToCivicLocal(vec3 wp) {
  float dx = wp.x;
  float dz = wp.z - 28.0;
  // Inverse of CIVIC_ROT_Y = -28.9 deg (cos = 0.87546, sin = -0.48328)
  return vec3(dx * 0.87546 + dz * 0.48328, wp.y, 28.0 - dx * 0.48328 + dz * 0.87546);
}
vec3 giWorldToVillaLocal(vec3 wp) {
  float dx = wp.x - 207.0;
  float dz = wp.z - 517.0;
  // Inverse of VILLA_ROT_Y = -20.0 deg (cos = 0.93969, sin = -0.34202)
  return vec3(dx * 0.93969 + dz * 0.34202, wp.y, -dx * 0.34202 + dz * 0.93969);
}
float giBoxFade(vec3 uvw) {
  vec3 d = min(uvw, 1.0 - uvw);
  return smoothstep(0.0, 0.06, min(d.x, min(d.y, d.z)));
}
`;

/** Shared sun direction and procedural pattern controls updated without rebuilding shaders. */
export const enhSunDir = { value: new THREE.Vector3(-190, 62, 120).normalize() };
export const enhPatternScale = { value: DEFAULT_TEXTURE_PARAMS.patternScale };
export const enhPatternVariation = { value: DEFAULT_TEXTURE_PARAMS.variation };
export const enhNoiseSeed = { value: DEFAULT_NOISE_PARAMS.seed };
export const enhNoiseFreq = { value: DEFAULT_NOISE_PARAMS.frequency };
export const enhNoiseAmp = { value: DEFAULT_NOISE_PARAMS.amplitude };
export const enhNoiseOctaves = { value: DEFAULT_NOISE_PARAMS.octaves };
export const enhNoisePersist = { value: DEFAULT_NOISE_PARAMS.persistence };
export const enhNoiseWarp = { value: DEFAULT_NOISE_PARAMS.domainWarp };
export const enhNoiseVar = { value: DEFAULT_NOISE_PARAMS.variationIntensity };
export const enhContrast = { value: DEFAULT_TEXTURE_PARAMS.contrast };
export const enhSurfaceDetail = { value: DEFAULT_TEXTURE_PARAMS.surfaceDetail };
export const enhWeathering = { value: DEFAULT_TEXTURE_PARAMS.weathering };
export const enhNormalIntensity = { value: DEFAULT_NORMAL_PARAMS.normalIntensity };
export const enhDetailScale = { value: DEFAULT_NORMAL_PARAMS.detailScale };
export const enhDetailBlend = { value: DEFAULT_NORMAL_PARAMS.detailBlend };

function enhanceArchitecturalMaterial<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: ArchitecturalEnhanceOpts
): T {
  const fastShader = opts.fastShader ?? activeFastShader;
  const tileM = opts.localWood?.tileMeters ?? opts.worldBox?.tileMeters ?? 3.2;
  const patinaS = opts.localWood?.patinaStrength ?? opts.worldBox?.patinaStrength ?? 0.22;
  const pAshlar = opts.proceduralAshlar;
  const pFlag = opts.proceduralFlagstone;
  const pPoly = opts.proceduralPolychrome;
  const pRoof = opts.proceduralTerracotta;
  const hasProcSurface = Boolean(pAshlar || pFlag || pPoly || pRoof);
  const stoneWear = hasProcSurface || opts.stoneWear;
  const normalMap = pAshlar?.normalMap ?? pFlag?.normalMap ?? pPoly?.normalMap ?? pRoof?.normalMap ?? opts.localWood?.normalMap ?? opts.worldBox?.normalMap ?? null;
  const normalStrength = pAshlar?.stoneNormalStrength ?? pFlag?.stoneNormalStrength ?? pPoly?.stoneNormalStrength ?? pRoof?.normalStrength ?? opts.localWood?.normalStrength ?? opts.worldBox?.normalStrength ?? 1.1;
  const [nFadeStart, nFadeEnd] = pAshlar?.normalFadeRange ?? pFlag?.normalFadeRange ?? pPoly?.normalFadeRange ?? pRoof?.normalFadeRange ?? opts.localWood?.normalFadeRange ?? opts.worldBox?.normalFadeRange ?? [45, 165];
  const minR = pAshlar?.minRoughness ?? pFlag?.minRoughness ?? pPoly?.minRoughness ?? pRoof?.minRoughness ?? opts.localWood?.minRoughness ?? opts.worldBox?.minRoughness ?? 0.78;
  const useLocalWood = Boolean(opts.localWood) && !hasProcSurface;
  const useWBox = Boolean(opts.worldBox) && !hasProcSurface && !useLocalWood;
  const usePerSlabMacro = Boolean(opts.worldBox?.perSlabMacro);
  const useAlignedWBox = Boolean(useWBox && opts.worldBox?.alignToModelXZ);
  const needAlignedXZ = Boolean(pFlag || pPoly || pRoof || useAlignedWBox || (pAshlar && !pAshlar.useMeshUv));
  const useTri = Boolean(opts.triplanarRock);
  const useColDrums = Boolean(opts.columnDrums);
  const wet = opts.waterlineWetness;
  const damp = opts.basalDamp;
  const useWoodAniso = Boolean(opts.woodAniso);
  const usePatinaMetal = Boolean(opts.patinaMetal);
  const sss = opts.sss;
  const rim = opts.fresnelRim;
  const useGiVolume = Boolean(opts.giVolume);
  const useFirelight = Boolean(
    opts.giVolume ||
    opts.proceduralAshlar ||
    opts.proceduralFlagstone ||
    opts.localWood ||
    opts.worldBox
  );
  const dNorm = fastShader ? undefined : opts.detailNormal;

  mat.onBeforeCompile = (shader) => {
    bindAtmosphereUniforms(shader);
    shader.uniforms.uEnhSunDir = enhSunDir;
    shader.uniforms.uPatternScale = enhPatternScale;
    shader.uniforms.uPatternVariation = enhPatternVariation;
    shader.uniforms.uNoiseSeed = enhNoiseSeed;
    shader.uniforms.uNoiseFreq = enhNoiseFreq;
    shader.uniforms.uNoiseAmp = enhNoiseAmp;
    shader.uniforms.uNoiseOctaves = enhNoiseOctaves;
    shader.uniforms.uNoisePersist = enhNoisePersist;
    shader.uniforms.uNoiseWarp = enhNoiseWarp;
    shader.uniforms.uNoiseVar = enhNoiseVar;
    shader.uniforms.uContrast = enhContrast;
    shader.uniforms.uSurfaceDetail = enhSurfaceDetail;
    shader.uniforms.uWeathering = enhWeathering;
    shader.uniforms.uCrackStrength = { value: 1 };
    shader.uniforms.uNormalIntensity = enhNormalIntensity;
    shader.uniforms.uDetailScale = enhDetailScale;
    shader.uniforms.uDetailBlend = enhDetailBlend;
    shader.uniforms.uTileMeters = { value: tileM };
    shader.uniforms.uPatinaStrength = { value: patinaS };
    shader.uniforms.uMinRoughness = { value: minR };
    shader.uniforms.uNFadeRange = { value: new THREE.Vector2(nFadeStart, nFadeEnd) };
    shader.uniforms.uDampStrength = { value: damp?.strength ?? 0.0 };
    shader.uniforms.uPerSlabMacro = { value: usePerSlabMacro ? 1.0 : 0.0 };
    shader.uniforms.uWoodAniso = { value: useWoodAniso ? 1.0 : 0.0 };
    shader.uniforms.uPatinaMetal = { value: usePatinaMetal ? 1.0 : 0.0 };
    shader.uniforms.uWetParams = {
      value: new THREE.Vector3(wet ? 1.0 : 0.0, wet?.seaY ?? 0.0, wet?.splashHeight ?? 0.0),
    };
    if (damp?.heightTex) {
      shader.uniforms.uGroundHeightTex = { value: damp.heightTex };
      shader.uniforms.uGroundHeightBounds = { value: new THREE.Vector4(-440, 560, -900, 800) };
    }
    shader.uniforms.uSssColor = { value: new THREE.Color(...(sss?.color ?? [1, 1, 1])) };
    shader.uniforms.uSssStrength = { value: sss?.strength ?? 0.0 };
    shader.uniforms.uRimColor = { value: new THREE.Color(...(rim?.color ?? [1, 1, 1])) };
    shader.uniforms.uRimStrength = { value: rim?.strength ?? 0.0 };
    shader.uniforms.uRimPower = { value: rim?.power ?? 3.6 };
    if (pAshlar) {
      shader.uniforms.uAshBaseCol = { value: new THREE.Vector3(...pAshlar.baseColor) };
      shader.uniforms.uAshJointCol = { value: new THREE.Vector3(...pAshlar.jointColor) };
      shader.uniforms.uAshMetrics = { value: new THREE.Vector2(pAshlar.courseHeightM ?? 0.62, pAshlar.blockWidthM ?? 1.28) };
    }
    if (pFlag) {
      const sMin = pFlag.slabMinW ?? 1.55;
      shader.uniforms.uFlagMetrics = { value: new THREE.Vector3(pFlag.rowHeightM ?? 1.05, sMin, (pFlag.slabMaxW ?? 2.45) - sMin) };
      if (pFlag.baseColor) shader.uniforms.uFlagBaseCol = { value: new THREE.Vector3(...pFlag.baseColor) };
      if (pFlag.jointColor) shader.uniforms.uFlagJointCol = { value: new THREE.Vector3(...pFlag.jointColor) };
    }
    if (pPoly) {
      shader.uniforms.uPolyMetrics = { value: new THREE.Vector2(pPoly.slabW ?? 1.65, pPoly.slabH ?? 0.72) };
    }
    if (pRoof) {
      shader.uniforms.uRoofMetrics = { value: new THREE.Vector2(pRoof.tileW ?? 0.25, pRoof.tileL ?? 0.48) };
    }
    shader.uniforms.uGiEnabled = giEnabled;
    shader.uniforms.uGiIntensity = giIntensity;
    shader.uniforms.uGiSunBounceCol = giSunBounceCol;
    shader.uniforms.uGiSkyBounceCol = giSkyBounceCol;
    shader.uniforms.uGiSeaBounceCol = giSeaBounceCol;
    if (useFirelight) {
      shader.uniforms.uGiBrazierPos = giBrazierWorldPos;
      shader.uniforms.uGiBrazierStrength = giBrazierStrength;
    }
    if (useGiVolume) {
      shader.uniforms.uGiUseVolume = giUseVolume;
      shader.uniforms.uGiCivicUp = giCivicUpTex;
      shader.uniforms.uGiCivicSide = giCivicSideTex;
      shader.uniforms.uGiVillaUp = giVillaUpTex;
      shader.uniforms.uGiVillaSide = giVillaSideTex;
    }
    if (normalMap) {
      shader.uniforms.uWorldNormalMap = { value: normalMap };
      shader.uniforms.uWorldNormalStrength = { value: normalStrength };
    }
    if (dNorm) {
      shader.uniforms.uDetailNormalMap = { value: dNorm.map };
      shader.uniforms.uDetailNormalTile = { value: dNorm.tileMeters };
      shader.uniforms.uDetailNormalStrength = { value: dNorm.strength };
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vBoxWPos;
         varying vec3 vBoxWNorm;
         ${pAshlar?.useMeshUv || pFlag?.useMeshUv ? 'varying vec2 vAshlarUv;' : ''}
         ${useLocalWood ? 'varying vec2 vWoodMetricUv;' : ''}
         ${needAlignedXZ ? 'varying vec2 vAlignedXZ;\nvarying vec2 vModelRightXZ;' : ''}
         ${useColDrums ? 'varying float vColSeed;\nvarying float vColLocalV;' : ''}`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 boxWp = vec4( transformed, 1.0 );
         #ifdef USE_INSTANCING
           boxWp = instanceMatrix * boxWp;
         #endif
         boxWp = modelMatrix * boxWp;
         vBoxWPos = boxWp.xyz;
         vec3 boxN = objectNormal;
         #ifdef USE_INSTANCING
           boxN = mat3( instanceMatrix ) * boxN;
         #endif
         vBoxWNorm = normalize( mat3( modelMatrix ) * boxN );
         ${pAshlar?.useMeshUv || pFlag?.useMeshUv ? 'vAshlarUv = uv;' : ''}
         ${useLocalWood ? 'vWoodMetricUv = uv;' : ''}
         ${needAlignedXZ ? `
         vec3 _mRight = vec3(1.0, 0.0, 0.0);
         #ifdef USE_INSTANCING
           _mRight = mat3(instanceMatrix) * _mRight;
         #endif
         _mRight = mat3(modelMatrix) * _mRight;
         _mRight.y = 0.0;
         float _mrLen = length(_mRight);
         _mRight = _mrLen > 1e-4 ? _mRight / _mrLen : vec3(1.0, 0.0, 0.0);
         vec3 _mFwd = vec3(-_mRight.z, 0.0, _mRight.x);
         vAlignedXZ = vec2(dot(boxWp.xz, _mRight.xz), dot(boxWp.xz, _mFwd.xz));
         vModelRightXZ = _mRight.xz;` : ''}
         ${useColDrums ? `
         vec4 colOrig = vec4( 0.0, 0.0, 0.0, 1.0 );
         #ifdef USE_INSTANCING
           colOrig = instanceMatrix * colOrig;
         #endif
         colOrig = modelMatrix * colOrig;
         vColSeed = fract( sin( dot( floor( colOrig.xz * 2.0 + 0.5 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
         vColLocalV = uv.y;` : ''}`
      );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
       varying vec3 vBoxWPos;
       varying vec3 vBoxWNorm;
       ${pAshlar?.useMeshUv || pFlag?.useMeshUv ? 'varying vec2 vAshlarUv;' : ''}
       ${useLocalWood ? 'varying vec2 vWoodMetricUv;' : ''}
       ${needAlignedXZ ? 'varying vec2 vAlignedXZ;\nvarying vec2 vModelRightXZ;' : ''}
       ${useColDrums ? 'varying float vColSeed;\nvarying float vColLocalV;' : ''}
       uniform vec3 uEnhSunDir;
       uniform float uPatternScale;
       uniform float uPatternVariation;
       uniform float uNoiseSeed;
       uniform float uContrast;
       uniform float uSurfaceDetail;
       uniform float uWeathering;
       uniform float uCrackStrength;
       uniform float uNormalIntensity;
       uniform float uDetailScale;
       uniform float uDetailBlend;
       uniform float uTileMeters;
       uniform float uPatinaStrength;
       uniform float uMinRoughness;
       uniform vec2 uNFadeRange;
       uniform float uDampStrength;
       uniform float uPerSlabMacro;
       uniform float uWoodAniso;
       uniform float uPatinaMetal;
       uniform vec3 uWetParams;
       ${damp?.heightTex ? 'uniform sampler2D uGroundHeightTex;\nuniform vec4 uGroundHeightBounds;' : ''}
       uniform vec3 uSssColor;
       uniform float uSssStrength;
       uniform vec3 uRimColor;
       uniform float uRimStrength;
       uniform float uRimPower;
       ${GLSL_ATMO_UNIFORMS}
       ${pAshlar ? 'uniform vec3 uAshBaseCol;\nuniform vec3 uAshJointCol;\nuniform vec2 uAshMetrics;' : ''}
       ${pFlag ? `uniform vec3 uFlagMetrics;${pFlag.baseColor ? '\nuniform vec3 uFlagBaseCol;' : ''}${pFlag.jointColor ? '\nuniform vec3 uFlagJointCol;' : ''}` : ''}
       ${pPoly ? 'uniform vec2 uPolyMetrics;' : ''}
       ${pRoof ? 'uniform vec2 uRoofMetrics;' : ''}
       ${normalMap ? 'uniform sampler2D uWorldNormalMap;\nuniform float uWorldNormalStrength;' : ''}
       ${dNorm ? 'uniform sampler2D uDetailNormalMap;\nuniform float uDetailNormalTile;\nuniform float uDetailNormalStrength;' : ''}
       ${GLSL_SEEDED_TWO_SCALE_NOISE}
       ${GLSL_LAYERED_NOISE}
       ${GLSL_RNM_NORMAL_BLENDING}

       float wbHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
       float wbSat(float x, float k) {
         return 1.0 - exp(-max(0.0, x) * k);
       }
       vec2 wbClampNxy(vec2 xy, float maxLen) {
         float l = length(xy);
         return l > maxLen ? xy * (maxLen / l) : xy;
       }
       vec2 wbHash22(vec2 p) {
         p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
         return fract(sin(p) * 43758.5453123);
       }
       float wbNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         vec2 u = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(wbHash(i + vec2(0.0, 0.0)), wbHash(i + vec2(1.0, 0.0)), u.x),
           mix(wbHash(i + vec2(0.0, 1.0)), wbHash(i + vec2(1.0, 1.0)), u.x),
           u.y
         );
       }
       float wbFbm(vec2 p) {
         float v = 0.0;
         float a = 0.5;
         for (int i = 0; i < 3; i++) {
           v += a * wbNoise(p);
           p *= 2.06;
           a *= 0.5;
         }
         return v;
       }
       float wbRidged2(vec2 p) {
         float r0 = 1.0 - abs(wbNoise(p) * 2.0 - 1.0);
         float r1 = 1.0 - abs(wbNoise(p * 2.13 + vec2(4.7, 1.9)) * 2.0 - 1.0);
         return r0 * r0 * 0.65 + r1 * r1 * 0.35;
       }
       vec2 wbCalcUv(vec3 wp, vec3 wn) {
         vec3 an = abs(wn);
         vec2 uv = (an.y > 0.65) ? wp.xz : ((an.x > an.z) ? wp.zy : wp.xy);
         return (uv / max(0.2, uTileMeters)) * max(0.35, uPatternScale);
       }
       // Randomizes grain texture offset + 90-deg flip per individual stone block or marble slab
       vec2 wbBlockGrainUv(vec2 mCoord, vec2 cellId, float seed, float grainScale) {
         vec2 rnd = wbHash22(cellId + vec2(seed * 0.137, seed * 0.293));
         vec2 g = mCoord * grainScale;
         if (rnd.x > 0.5) g = g.yx;
         if (rnd.y > 0.5) g.x = -g.x;
         return g + rnd * 13.7;
       }
       // Integrate each mortar strip over a pixel, using the continuous coordinates
       // before folding at a joint. Suppress bevel highlights below pixel scale.
       void filterStoneJoint(vec2 m, vec2 dist, float width, float bevelWidth,
                             out float joint, out float bevel) {
         vec2 footprint = max(fwidth(m), vec2(0.001));
         vec2 halfPx = footprint * 0.5;
         vec2 coverage = clamp((width + halfPx - dist) / footprint, 0.0, 1.0)
                       - clamp((halfPx - width - dist) / footprint, 0.0, 1.0);
         joint = min(1.0, max(coverage.x, coverage.y) * 1.45);
         float resolved = 1.0 - smoothstep(0.28, 1.55, max(footprint.x, footprint.y) / bevelWidth);
         bevel = mix(1.0, smoothstep(width, width + bevelWidth, min(dist.x, dist.y)), resolved);
       }
       // __PROC_SHADER_EVAL_SLOT__
       ${useGiVolume ? GLSL_GLOBAL_ILLUMINATION : `
       uniform float uGiEnabled;
       uniform float uGiIntensity;
       uniform vec3 uGiSunBounceCol;
       uniform vec3 uGiSkyBounceCol;
       uniform vec3 uGiSeaBounceCol;
       ${useFirelight ? 'uniform vec4 uGiBrazierPos[4];\n       uniform float uGiBrazierStrength;' : ''}`}`
    );

    // === INFINITE ZERO-REPETITION PROCEDURAL ASHLAR MASONRY (flat, rotated & curved walls) ===
    if (pAshlar) {
      const useMeshUv = Boolean(pAshlar.useMeshUv);
      const ashEval = /* glsl */ `
        vec2 ashMetric(vec3 wp, vec3 wn) {
          ${useMeshUv
            ? 'return vAshlarUv * vec2(3.0, 2.0);'
            : `if (abs(wn.y) > 0.65) return wp.xz;
               vec2 mR = normalize(vModelRightXZ);
               vec2 mF = vec2(-mR.y, mR.x);
               float lNx = dot(wn.xz, mR);
               float lNz = dot(wn.xz, mF);
               float aNx = abs(lNx);
               float aNz = abs(lNz);
               vec2 wTan;
               if (aNx > aNz * 1.35) {
                 wTan = mF;
               } else if (aNz > aNx * 1.35) {
                 wTan = mR;
               } else {
                 wTan = normalize(mR * (lNz >= 0.0 ? -1.0 : 1.0) + mF * (lNx >= 0.0 ? 1.0 : -1.0));
               }
               return vec2(dot(wp.xz, wTan), wp.y);`}
        }
        // True rounded-rectangle SDF per ashlar block: worn chipped corners & soft pillowed bevels
        void evalAshlar(vec2 rawM, float scl, float seed, out float isJoint, out float edgeDist, out vec2 cellId, out float bHash, out float bev, out vec2 gradEdge, out vec2 blockLocalP) {
          vec2 warp = (vec2(wbNoise(rawM * 1.15 + seed * 0.13), wbNoise(rawM * 1.15 + vec2(9.2, 4.7) + seed * 0.17)) - 0.5) * 0.052;
          vec2 m = (rawM + warp) * scl;
          float rowH = uAshMetrics.x;
          float yScaled = m.y / rowH;
          float rIdx = floor(yScaled);
          float fy = yScaled - rIdx;
          // Pseudo-isodomic variable course heights via deterministic adjacent-row shift
          float rhLo = wbHash(vec2(rIdx, seed * 0.071 + 1.3));
          float rhHi = wbHash(vec2(rIdx + 1.0, seed * 0.071 + 1.3));
          float jLo = (rhLo - 0.5) * 0.24;
          float jHi = 1.0 + (rhHi - 0.5) * 0.24;
          float rowMin = jLo;
          float rowMax = jHi;
          if (fy < jLo) {
            rIdx -= 1.0;
            rowMax = jLo + 1.0;
            rowMin = (wbHash(vec2(rIdx, seed * 0.071 + 1.3)) - 0.5) * 0.24;
            fy += 1.0;
          } else if (fy > jHi) {
            rIdx += 1.0;
            rowMin = jHi - 1.0;
            rowMax = 1.0 + (wbHash(vec2(rIdx + 1.0, seed * 0.071 + 1.3)) - 0.5) * 0.24;
            fy -= 1.0;
          }

          // Non-repeating staggered irregular block widths per row
          float rowStagger = wbHash(vec2(rIdx * 3.17, seed * 0.193 + 5.7)) * 4.3;
          float blockW = uAshMetrics.y * (0.76 + 0.44 * wbHash(vec2(rIdx * 1.71, seed * 0.113 + 2.1)));
          float xScaled = (m.x + rowStagger) / blockW;
          float cIdx = floor(xScaled);
          float fx = xScaled - cIdx;
          float xLo = (wbHash(vec2(cIdx, rIdx * 7.13 + seed * 0.053)) - 0.5) * 0.34;
          float xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, rIdx * 7.13 + seed * 0.053)) - 0.5) * 0.34;
          if (fx < xLo) {
            cIdx -= 1.0;
            xHi = xLo + 1.0;
            xLo = (wbHash(vec2(cIdx, rIdx * 7.13 + seed * 0.053)) - 0.5) * 0.34;
            fx += 1.0;
          } else if (fx > xHi) {
            cIdx += 1.0;
            xLo = xHi - 1.0;
            xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, rIdx * 7.13 + seed * 0.053)) - 0.5) * 0.34;
            fx -= 1.0;
          }

          cellId = vec2(cIdx, rIdx);
          bHash = wbHash(cellId + vec2(seed * 0.037, seed * 0.091));

          // Rounded-rectangle SDF with per-corner randomized erosion & two-scale chipping
          vec2 halfSz = vec2((xHi - xLo) * blockW * 0.5, (rowMax - rowMin) * rowH * 0.5);
          vec2 pLoc = vec2((fx - 0.5 * (xLo + xHi)) * blockW, (fy - 0.5 * (rowMin + rowMax)) * rowH);
          blockLocalP = pLoc;
          float cornerR = min(
            min(halfSz.x, halfSz.y) * 0.40,
            0.045 + 0.048 * wbHash(cellId * 3.17 + step(vec2(0.0), pLoc) * 8.41 + seed * 0.19)
          );
          float edgeJitter = (wbNoise(rawM * 5.2 + seed * 0.29) - 0.5) * 0.026
                           + (wbNoise(rawM * 15.0 + seed * 0.71) - 0.5) * 0.011;
          vec2 q = abs(pLoc) - (halfSz - vec2(cornerR));
          edgeDist = cornerR - (length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0)) + edgeJitter;

          vec2 sgn = vec2(pLoc.x >= 0.0 ? 1.0 : -1.0, pLoc.y >= 0.0 ? 1.0 : -1.0);
          gradEdge = (q.x > 0.0 && q.y > 0.0)
            ? normalize(q) * sgn
            : ((q.x > q.y) ? vec2(sgn.x, 0.0) : vec2(0.0, sgn.y));

          // Anti-aliased earthy recessed joint + wide soft worn pillowed bevel shoulder
          float jointW = 0.018 + wbNoise(rawM * 7.2 + seed * 0.23) * 0.014;
          float pxW = max(length(fwidth(m)), 0.0015);
          isJoint = 1.0 - smoothstep(jointW - pxW * 0.5, jointW + pxW * 0.5, edgeDist);
          float resolved = 1.0 - smoothstep(0.30, 1.55, pxW / 0.082);
          bev = mix(1.0, smoothstep(jointW, jointW + 0.082, edgeDist), resolved);
        }
      `;
      shader.fragmentShader = shader.fragmentShader
        .replace('// __PROC_SHADER_EVAL_SLOT__', ashEval)
        .replace(
          '#include <map_fragment>',
          `vec3 _aN = normalize(vBoxWNorm);
           vec2 _aM = ashMetric(vBoxWPos, _aN);
           float _aJ = 0.0;
           float _aE = 1.0;
           float _aBH = 0.5;
           float _aBev = 1.0;
           float _aCrack = 0.0;
           vec2 _aCid = vec2(0.0);
           vec2 _aG = vec2(0.0);
           vec2 _aLocP = vec2(0.0);
           #ifdef USE_MAP
             float _aScl = max(0.35, uPatternScale);
             evalAshlar(_aM, _aScl, uNoiseSeed, _aJ, _aE, _aCid, _aBH, _aBev, _aG, _aLocP);
             vec2 _aGuv = wbBlockGrainUv(_aM, _aCid, uNoiseSeed, 0.55);
             vec3 _aTex = texture2D(map, _aGuv).rgb;
             float _aLumTex = dot(_aTex, vec3(0.299, 0.587, 0.114));
             float _aVarEff = wbSat(uPatternVariation, 0.62);
             float _aWeff = wbSat(uWeathering, 0.62);
             float _aAge = mix(0.68, 1.0, _aWeff);
             float _aCeff = mix(0.75, 1.32, wbSat(max(0.0, uContrast - 0.45), 0.62));
             float _aNVarEff = wbSat(uNoiseVar, 0.55);
             float _aNFreqEff = clamp(0.65 + (uNoiseFreq - 1.0) * 0.25, 0.45, 1.45);
             float _aDetEff = mix(0.45, 1.25, wbSat(uSurfaceDetail, 0.55));
             float _aVert = 1.0 - smoothstep(0.45, 0.80, abs(_aN.y));
             float _aTop = smoothstep(0.55, 0.85, _aN.y);
             float _aNorth = smoothstep(-0.25, 0.70, -_aN.z) * 0.55 + 0.45;
             // Diverse weathered Carian limestone quarry tones (chalk, honey ochre, dove-grey, ironstone)
             vec2 _aR2 = wbHash22(_aCid + vec2(17.1, 31.7));
             float _aRep = wbHash(_aCid + vec2(57.1, 13.7));
             float _aBlockTone = mix(1.0, 0.76 + _aBH * 0.36, clamp(_aVarEff * 0.95, 0.0, 1.0));
             vec3 _aHue = _aRep > 0.84
               ? vec3(0.84, 0.86, 0.89)
               : (_aRep < 0.16 ? vec3(0.89, 0.78, 0.66) : mix(vec3(0.92, 0.94, 0.98), vec3(1.06, 0.99, 0.89), _aR2.x));
             float _aBed = ${fastShader ? 'wbNoise(vec2(_aM.x * 0.35 + _aR2.y * 5.0, _aM.y * 2.2))' : 'wbFbm(vec2(_aM.x * 0.35 + _aR2.y * 5.0, _aM.y * 2.2))'};
             float _aRain = ${fastShader ? 'smoothstep(0.50, 0.90, wbNoise(vec2(_aM.x * 1.15 + uNoiseSeed * 0.07, _aM.y * 0.24))) * 0.32 * _aAge * _aNVarEff * _aVert' : 'smoothstep(0.46, 0.90, lnDirectional(_aM * vec2(0.28, 0.08) * _aNFreqEff, uNoiseSeed + 19.0, vec2(0.0, 1.0), 3.6)) * 0.34 * _aAge * _aNVarEff * _aVert'};
             float _aLichen = clamp(smoothstep(0.62, 0.90, ${fastShader ? 'wbNoise(_aM * 0.55 + vec2(14.3, -8.1))' : 'wbFbm(_aM * 0.48 + vec2(14.3, -8.1))'}) * 0.26 * _aAge * max(_aNorth, _aTop), 0.0, 0.30);
             float _aDustWash = smoothstep(0.42, 0.86, ${fastShader ? 'wbNoise(_aM * 0.22 + vec2(-9.2, 6.4))' : 'wbFbm(_aM * 0.20 + vec2(-9.2, 6.4))'}) * 0.24 * _aAge;
             float _aMacro18 = snValue2(_aM * 0.055 * _aScl, uNoiseSeed + 17.0);
             float _aMacro44 = snValue2(_aM * 0.023 * _aScl + vec2(31.4, -19.7), uNoiseSeed + 71.0);
             float _aAnti = mix(0.89, 1.09, mix(_aMacro44, _aMacro18, 0.48));

             vec3 _aBase = uAshBaseCol * 0.92;
             vec3 _aGrain = mix(vec3(1.0), vec3(0.82 + _aLumTex * 0.34), _aDetEff * 0.86);
             vec3 _aStone = _aBase * _aGrain * _aBlockTone * _aHue * _aAnti;
             _aStone *= (0.94 + (_aBed - 0.5) * 0.16 * _aCeff);
             _aStone = mix(_aStone, vec3(0.44, 0.40, 0.33), _aDustWash);
             _aStone = mix(_aStone, _aStone * vec3(0.76, 0.74, 0.69), clamp(_aRain, 0.0, 0.36));
             _aStone = mix(_aStone, vec3(0.46, 0.48, 0.34), _aLichen);

             // Hairline brittle stone cleavage fractures (~25% of blocks, anti-aliased)
             float _aCrGate = step(0.75, wbHash(_aCid + vec2(83.7, 29.3)));
             float _aPxFoot = length(fwidth(_aM));
             if (_aCrGate > 0.5 && _aPxFoot < 0.22) {
               float _acAng = wbHash(_aCid + vec2(5.1, 11.3)) * 3.14159265;
               float _acOff = (wbHash(_aCid + vec2(23.1, 37.9)) - 0.5) * 0.26;
               float _acDef = (wbNoise(_aM * 4.2 + _aCid * 1.9) - 0.5) * 0.042 + (wbNoise(_aM * 14.0) - 0.5) * 0.011;
               float _acLine = dot(_aLocP, vec2(-sin(_acAng), cos(_acAng))) - _acOff + _acDef;
               float _acW = max(0.0045, _aPxFoot * 0.88);
               _aCrack = (1.0 - smoothstep(0.0, _acW, abs(_acLine))) * (1.0 - smoothstep(0.09, 0.22, _aPxFoot)) * _aAge * (1.0 - _aJ);
             }
             _aStone = mix(_aStone, vec3(0.24, 0.21, 0.17), clamp(_aCrack * 0.44, 0.0, 0.46));

             // Earthy recessed mortar joints with sparse crevice moss & dusty weathered shoulders
             vec3 _aJointBase = uAshJointCol * (0.80 + wbNoise(_aM * 14.0) * 0.32);
             float _aMoss = _aJ * smoothstep(0.68, 0.88, ${fastShader ? 'wbNoise(_aM * 1.75 + vec2(3.1, -9.4))' : 'wbFbm(_aM * 1.75 + vec2(3.1, -9.4))'}) * _aAge;
             vec3 _aJointCol = mix(_aJointBase, vec3(0.26, 0.29, 0.18), clamp(_aMoss * 0.58, 0.0, 0.58));
             float _aEdgeDust = clamp((1.0 - _aBev) * 0.34 * _aAge, 0.0, 0.40);
             _aStone = mix(_aStone, _aJointCol, _aEdgeDust);
             vec3 _aFinal = mix(_aStone, _aJointCol, _aJ);
             // Blend dusty weathered rubble-cap & lichen patina over horizontal exposed wall tops
             if (_aTop > 0.01) {
               float _aCapN = ${fastShader ? 'wbNoise(vBoxWPos.xz * 0.58 + vec2(4.3, -7.1))' : 'wbFbm(vBoxWPos.xz * 0.58 + vec2(4.3, -7.1))'};
               float _aCapLich = smoothstep(0.54, 0.86, ${fastShader ? 'wbNoise(vBoxWPos.xz * 0.36 + vec2(-11.2, 3.8))' : 'wbFbm(vBoxWPos.xz * 0.36 + vec2(-11.2, 3.8))'});
               vec3 _aCapCol = mix(vec3(0.45, 0.41, 0.34), vec3(0.36, 0.37, 0.27), _aCapLich * 0.52) * (0.86 + _aCapN * 0.28);
               _aFinal = mix(_aFinal, _aCapCol, _aTop * 0.62 * _aAge);
             }
             _aFinal = mix(vec3(0.44), _aFinal, mix(0.88, 1.12, clamp((_aCeff - 0.75) / 0.57, 0.0, 1.0)));
             diffuseColor.rgb *= max(_aFinal, vec3(0.0));
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           {
             #ifdef USE_ROUGHNESSMAP
               vec2 _arGuv = wbBlockGrainUv(_aM, _aCid, uNoiseSeed, 0.55);
               float _arTex = texture2D(roughnessMap, _arGuv).g;
               roughnessFactor = mix(uMinRoughness, 0.94, _arTex);
             #endif
             roughnessFactor = mix(roughnessFactor, 0.96, max(_aJ, (1.0 - _aBev) * 0.45));
             roughnessFactor = clamp(roughnessFactor + (_aBH - 0.5) * 0.09 * uPatternVariation, uMinRoughness, 0.98);
           }`
        );
      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _anDist = length(cameraPosition - vBoxWPos);
             float _anFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _anDist);
             if (_anFade > 0.01) {
               vec2 _anRnd = wbHash22(_aCid + vec2(uNoiseSeed * 0.137, uNoiseSeed * 0.293));
               vec2 _anGuv = wbBlockGrainUv(_aM, _aCid, uNoiseSeed, 0.55);
               float _anDet = mix(0.42, 1.48, wbSat(uSurfaceDetail, 0.50));
               float _anInt = 1.65 * wbSat(uNormalIntensity, 0.68);
               float _anDBl = 1.35 * wbSat(uDetailBlend, 0.62);
               float _anDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
               vec3 _anT = texture2D(uWorldNormalMap, _anGuv).xyz * 2.0 - 1.0;
               // Fix block-grain UV transpose/flip normal inversion!
               _anT.xy = wbTransformBlockNormal(_anT.xy, _anRnd);
               _anT.xy = wbClampNxy(_anT.xy * (uWorldNormalStrength * _anDet * _anInt * (1.0 - _aJ * 0.65)), 0.85);
               // Subtle per-block seating tilt + soft pillowed bevel gradient (eliminates sharp machined creases)
               _anT.xy += (_anRnd - 0.5) * 0.055 * (1.0 - _aJ);
               float _anBevSlope = (1.0 - _aBev) * (1.0 - _aJ) * 0.52 * _anInt;
               _anT.xy = wbClampNxy(_anT.xy + _aG * _anBevSlope, 0.90);
               _anT = normalize(_anT);
               ${dNorm ? `
               float _anDF = nmDetailDistanceFade(_anDist) * _anDBl * _anInt * (1.0 - _aJ * 0.72);
               if (_anDF > 0.01) {
                 vec3 _anDT = texture2D(uDetailNormalMap, (_aM / max(0.1, uDetailNormalTile)) * _anDScl).xyz * 2.0 - 1.0;
                 _anDT.xy = wbClampNxy(_anDT.xy * (uDetailNormalStrength * _anDF), 0.75);
                 _anT = rnmBlend(_anT, normalize(_anDT));
               }` : ''}
               vec3 _anWT;
               vec3 _anWB;
               if (abs(_aN.y) > 0.65) {
                 _anWT = vec3(_aN.y >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
                 _anWB = vec3(0.0, 0.0, 1.0);
               } else {
                 _anWT = normalize(vec3(-_aN.z, 0.0, _aN.x));
                 _anWB = vec3(0.0, 1.0, 0.0);
               }
               vec3 _anWP = normalize(_anWT * _anT.x + _anWB * _anT.y + _aN * _anT.z);
               vec3 _anVP = normalize(mat3(viewMatrix) * _anWP);
               normal = normalize(mix(normal, _anVP, _anFade));
             }
           }`
        );
      }
    }

    // === INFINITE ZERO-REPETITION PROCEDURAL PROCONNESOS MARBLE FLAGSTONES (aligned to Agora/Villa axes!) ===
    if (pFlag) {
      const flagWallMode = Boolean(pFlag.wallMode);
      const flagUseMeshUv = Boolean(pFlag.useMeshUv);
      const flagEval = /* glsl */ `
        ${flagWallMode ? `
        vec2 flagWallMetric(vec3 wp, vec3 wn) {
          ${flagUseMeshUv
            ? 'return vAshlarUv * vec2(3.0, 2.0);'
            : `if (abs(wn.y) > 0.65) return wp.xz;
               vec2 mR = normalize(vModelRightXZ);
               vec2 mF = vec2(-mR.y, mR.x);
               float lNx = dot(wn.xz, mR);
               float lNz = dot(wn.xz, mF);
               float aNx = abs(lNx);
               float aNz = abs(lNz);
               vec2 wTan;
               if (aNx > aNz * 1.35) {
                 wTan = mF;
               } else if (aNz > aNx * 1.35) {
                 wTan = mR;
               } else {
                 wTan = normalize(mR * (lNz >= 0.0 ? -1.0 : 1.0) + mF * (lNx >= 0.0 ? 1.0 : -1.0));
               }
               return vec2(dot(wp.xz, wTan), wp.y);`}
        }` : ''}
        void evalFlagstone(vec2 rawM, float scl, float seed, out float isJoint, out vec2 cellId, out float sHash, out float bev, out vec2 gradEdge, out vec2 slabLocalP) {
          vec2 warp = (vec2(wbNoise(rawM * 0.9 + seed * 0.11), wbNoise(rawM * 0.9 + vec2(5.1, 8.3) + seed * 0.19)) - 0.5) * 0.036;
          vec2 m = (rawM + warp) * scl;
          float rowH = uFlagMetrics.x;
          float yS = m.y / rowH;
          float rIdx = floor(yS);
          float fy = yS - rIdx;
          float jLo = (wbHash(vec2(rIdx, seed * 0.083 + 2.7)) - 0.5) * 0.18;
          float jHi = 1.0 + (wbHash(vec2(rIdx + 1.0, seed * 0.083 + 2.7)) - 0.5) * 0.18;
          float rMin = jLo;
          float rMax = jHi;
          if (fy < jLo) {
            rIdx -= 1.0;
            rMax = jLo + 1.0;
            rMin = (wbHash(vec2(rIdx, seed * 0.083 + 2.7)) - 0.5) * 0.18;
            fy += 1.0;
          } else if (fy > jHi) {
            rIdx += 1.0;
            rMin = jHi - 1.0;
            rMax = 1.0 + (wbHash(vec2(rIdx + 1.0, seed * 0.083 + 2.7)) - 0.5) * 0.18;
            fy -= 1.0;
          }

          float rowStagger = wbHash(vec2(rIdx * 4.13, seed * 0.157 + 1.1)) * 6.7;
          float slabW = uFlagMetrics.y + uFlagMetrics.z * wbHash(vec2(rIdx * 2.31, seed * 0.097 + 3.9));
          float xS = (m.x + rowStagger) / slabW;
          float cIdx = floor(xS);
          float fx = xS - cIdx;
          float xLo = (wbHash(vec2(cIdx, rIdx * 5.71 + seed * 0.067)) - 0.5) * 0.30;
          float xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, rIdx * 5.71 + seed * 0.067)) - 0.5) * 0.30;
          if (fx < xLo) {
            cIdx -= 1.0;
            xHi = xLo + 1.0;
            xLo = (wbHash(vec2(cIdx, rIdx * 5.71 + seed * 0.067)) - 0.5) * 0.30;
            fx += 1.0;
          } else if (fx > xHi) {
            cIdx += 1.0;
            xLo = xHi - 1.0;
            xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, rIdx * 5.71 + seed * 0.067)) - 0.5) * 0.30;
            fx -= 1.0;
          }

          cellId = vec2(cIdx, rIdx);
          sHash = wbHash(cellId + vec2(seed * 0.041, seed * 0.113));

          // True rounded-rectangle SDF per slab for smoothly foot-worn ancient stone corners
          vec2 halfSz = vec2((xHi - xLo) * slabW * 0.5, (rMax - rMin) * rowH * 0.5);
          vec2 pLoc = vec2((fx - 0.5 * (xLo + xHi)) * slabW, (fy - 0.5 * (rMin + rMax)) * rowH);
          slabLocalP = pLoc;
          float cornerR = min(
            min(halfSz.x, halfSz.y) * ${(pFlag.cornerRadiusCap ?? 0.42).toFixed(4)},
            ${(pFlag.cornerRadiusMax ?? 0.095).toFixed(4)} + ${(pFlag.cornerRadiusVar ?? 0.055).toFixed(4)} * wbHash(cellId * 2.71 + step(vec2(0.0), pLoc) * 9.13 + seed * 0.17)
          );
          float edgeJitter = (wbNoise(rawM * 4.8 + seed * 0.31) - 0.5) * 0.022${fastShader ? '' : '\n                           + (wbNoise(rawM * 14.0 + seed * 0.77) - 0.5) * 0.008'};
          vec2 q = abs(pLoc) - (halfSz - vec2(cornerR));
          float dEdge = cornerR - (length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0)) + edgeJitter;

          // Smooth analytical outward normal curving seamlessly around every rounded corner
          vec2 sgn = vec2(pLoc.x >= 0.0 ? 1.0 : -1.0, pLoc.y >= 0.0 ? 1.0 : -1.0);
          gradEdge = (q.x > 0.0 && q.y > 0.0)
            ? normalize(q) * sgn
            : ((q.x > q.y) ? vec2(sgn.x, 0.0) : vec2(0.0, sgn.y));

          // Anti-aliased recessed joint + worn bevel shoulder
          float jointW = ${(pFlag.jointWidth ?? 0.014).toFixed(4)} + wbNoise(rawM * 7.5 + seed * 0.23) * ${(pFlag.jointWidthVar ?? 0.012).toFixed(4)};
          float pxW = max(length(fwidth(m)), 0.0015);
          isJoint = 1.0 - smoothstep(jointW - pxW * 0.5, jointW + pxW * 0.5, dEdge);
          float resolved = 1.0 - smoothstep(0.28, 1.55, pxW / ${(pFlag.bevelWidth ?? 0.115).toFixed(4)});
          bev = mix(1.0, smoothstep(jointW, jointW + ${(pFlag.bevelWidth ?? 0.115).toFixed(4)}, dEdge), resolved);
        }
      `;
      shader.fragmentShader = shader.fragmentShader
        .replace('// __PROC_SHADER_EVAL_SLOT__', flagEval)
        .replace(
          '#include <map_fragment>',
          `vec3 _fWN = normalize(vBoxWNorm);
           vec2 _fM = ${pFlag.wallMode ? 'flagWallMetric(vBoxWPos, _fWN)' : 'vAlignedXZ'};
           float _fJ = 0.0;
           float _fSH = 0.5;
           float _fBev = 1.0;
           float _fEtch = 0.0;
           float _fDustPock = 0.0;
           float _fSlabCrack = 0.0;
           float _fMoss = 0.0;
           vec2 _fSlabP = vec2(0.0);
           vec2 _fCid = vec2(0.0);
           vec2 _fG = vec2(0.0);
           #ifdef USE_MAP
             float _fScl = max(0.35, uPatternScale);
             evalFlagstone(_fM, _fScl, uNoiseSeed + 404.0, _fJ, _fCid, _fSH, _fBev, _fG, _fSlabP);
             vec2 _fR2 = wbHash22(_fCid + vec2(11.3, 41.9));
             // Independent Proconnesos grey-ivory diagonal strata orientation & phase per slab
             float _fAng = (_fR2.x - 0.5) * 0.75 + 0.32;
             vec2 _fDir = vec2(cos(_fAng), sin(_fAng));
             vec2 _fPerp = vec2(-_fDir.y, _fDir.x);
             vec2 _fLoc = vec2(dot(_fM, _fDir), dot(_fM, _fPerp)) + _fR2 * 12.0;
             ${fastShader ? `
             float _fWarp = wbNoise(_fLoc * 0.95);
             float _fBand = sin(_fLoc.y * (3.8 + _fR2.y * 2.8) + _fWarp * 4.2) * 0.5 + 0.5;
             float _fVein = smoothstep(0.76, 0.98, _fBand * _fWarp * 1.45);
             ` : `
             float _fWarp = wbFbm(_fLoc * 0.95);
             float _fBand = sin(_fLoc.y * (3.8 + _fR2.y * 2.8) + _fWarp * 4.5) * 0.5 + 0.5;
             float _fVein = pow(clamp(wbRidged2(_fLoc * 1.25 + _fWarp * 0.35) - 0.68, 0.0, 1.0) * 3.1, 1.8);
             `}

             vec2 _fGuv = wbBlockGrainUv(_fM, _fCid, uNoiseSeed + 404.0, 0.42);
             float _fGrain = dot(texture2D(map, _fGuv).rgb, vec3(0.299, 0.587, 0.114));

             // Broad smooth pedestrian wear corridors (24 m + 60 m — ZERO periodic dark stripes!)
             ${fastShader ? `
             float _fWearA = wbNoise(_fM * 0.042 + vec2(2.7, -5.1));
             float _fWear = mix(wbNoise(_fM * 0.021 + vec2(-4.3, 8.7)), _fWearA, 0.52);
             ` : `
             vec2 _fWarpP = lnDomainWarp(_fM * 0.022 * uNoiseFreq, uNoiseSeed + 419.0, 0.55 * clamp(uNoiseWarp, 0.0, 6.0));
             float _fWearA = wbNoise(_fM * 0.042 + vec2(2.7, -5.1));
             float _fWearB = lnFbm(_fWarpP, uNoiseSeed + 404.0, 2, clamp(uNoisePersist, 0.25, 0.95));
             float _fWear = mix(_fWearB, _fWearA, 0.44);
             `}

             float _fVarEff = wbSat(uPatternVariation, 0.65);
             float _fWeff = wbSat(uWeathering, 0.62);
             float _fAge = mix(0.68, 1.0, _fWeff);
             float _fCeff = mix(0.75, 1.32, wbSat(max(0.0, uContrast - 0.45), 0.60));
             float _fDetEff = mix(0.45, 1.25, wbSat(uSurfaceDetail, 0.55));

             // Aged quarry tone diversity + rich travertine stone grain
             vec3 _fWarm = ${pFlag.baseColor ? 'uFlagBaseCol * mix(0.88, 1.12, _fSH)' : 'mix(vec3(0.49, 0.45, 0.38), vec3(0.62, 0.58, 0.50), _fSH)'};
             float _fRep = wbHash(_fCid + vec2(57.1, 13.7));
             vec3 _fSlabTint = _fRep > 0.85 ? vec3(0.86, 0.84, 0.81) : (_fRep < 0.15 ? vec3(1.06, 1.02, 0.95) : vec3(1.0));
             float _fTone = mix(1.0, 0.85 + _fR2.y * 0.25, _fVarEff * 0.82) * (0.91 + _fWear * 0.14);
             vec3 _fCol = _fWarm * _fSlabTint * _fTone * (0.88 + (_fGrain - 0.5) * 0.22 * _fDetEff);
             // Subtle Proconnesos grey-blue banding + bright calcite veins
             _fCol = mix(_fCol, _fCol * vec3(0.90, 0.91, 0.94), clamp(_fBand * 0.22 * _fCeff * _fVarEff, 0.0, 0.32));
             _fCol += vec3(0.026, 0.024, 0.020) * _fVein * _fCeff;

             // Natural flat crystalline abrasion & fine micro-pitting (zero puffy clay dimples!)
             float _fBroadWear = smoothstep(0.32, 0.78, ${fastShader ? 'wbNoise(_fM * 0.55 + _fR2 * 5.0)' : 'wbFbm(_fM * 0.55 + _fR2 * 5.0)'});
             float _fMicroPit = wbNoise(_fM * 14.0) * ${fastShader ? '1.0' : '0.55 + wbNoise(_fM * 32.0) * 0.45'};
             _fEtch = _fBroadWear * smoothstep(0.38, 0.84, _fMicroPit) * _fAge * (1.0 - _fJ);
             _fCol = mix(_fCol, _fCol * vec3(1.08, 1.06, 1.02), clamp(_fEtch * 0.42, 0.0, 0.42));
             float _fPinPit = smoothstep(0.82, 0.96, _fMicroPit) * _fBroadWear * _fAge;
             _fCol *= (1.0 - _fPinPit * 0.09);

             // Subtle drifted Aegean dust & broad mineral patina (soft, flat, never blobby)
             _fDustPock = smoothstep(0.46, 0.88, ${fastShader ? 'wbNoise(_fM * 0.22 + vec2(7.3, -11.9))' : 'wbFbm(_fM * 0.22 + vec2(7.3, -11.9))'}) * _fAge;
             float _fPatina = smoothstep(0.48, 0.86, ${fastShader ? 'wbNoise(_fM * 0.14 + vec2(-13.4, 5.2))' : 'wbFbm(_fM * 0.14 + vec2(-13.4, 5.2))'}) * _fAge;
             vec3 _fDustCol = ${pFlag.baseColor ? 'uFlagBaseCol * 0.84' : 'vec3(0.45, 0.41, 0.35)'};
             _fCol = mix(_fCol, _fDustCol, clamp(_fDustPock * 0.26, 0.0, 0.28));
             _fCol = mix(_fCol, _fCol * vec3(0.90, 0.89, 0.85), clamp(_fPatina * 0.20, 0.0, 0.22));
             ${normalMap ? `
             // Shade-readable micro-cavity AO & soft bounce-light facet relief from bound rock/detail normal maps
             vec2 _fNRnd = wbHash22(_fCid + vec2((uNoiseSeed + 404.0) * 0.137, (uNoiseSeed + 404.0) * 0.293));
             vec3 _fNTex = texture2D(uWorldNormalMap, _fGuv).xyz * 2.0 - 1.0;
             _fNTex.xy = wbTransformBlockNormal(_fNTex.xy, _fNRnd);
             float _fSlope = length(_fNTex.xy);
             float _fCavity = smoothstep(0.06, 0.58, _fSlope);
             float _fFacetShade = clamp(_fNTex.y * 0.28 + _fNTex.x * 0.16, -0.18, 0.20);
             float _fReliefFactor = 1.0 + _fFacetShade - _fCavity * 0.22;
             ${dNorm ? `
             vec3 _fDTex = texture2D(uDetailNormalMap, _fM / max(0.1, uDetailNormalTile)).xyz * 2.0 - 1.0;
             float _fMicroCav = smoothstep(0.05, 0.48, length(_fDTex.xy));
             _fReliefFactor += clamp(_fDTex.y * 0.14 + _fDTex.x * 0.08, -0.09, 0.10) - _fMicroCav * 0.12;
             ` : ''}
             float _fReliefDistFade = 1.0 - smoothstep(22.0, 115.0, length(cameraPosition - vBoxWPos));
             float _fReliefAmt = _fReliefDistFade * (1.0 - _fJ) * clamp(_fDetEff, 0.5, 1.15);
             _fCol *= mix(1.0, clamp(_fReliefFactor, 0.68, 1.24), _fReliefAmt);
             ` : ''}

             // Crisp straight brittle stone cleavage fractures (~24% of slabs, hairline anti-aliased)
             float _fCrackGate = step(0.76, wbHash(_fCid + vec2(91.3, 17.7)));
             float _fPxFoot = length(fwidth(_fM));
             if (_fCrackGate > 0.5 && _fPxFoot < 0.25) {
               float _cAng = wbHash(_fCid + vec2(3.1, 7.9)) * 3.14159265;
               float _cOff = (wbHash(_fCid + vec2(19.3, 41.7)) - 0.5) * 0.42;
               float _cDeflect = (wbNoise(_fM * 3.4 + _fCid * 2.1) - 0.5) * 0.052
                               + (wbNoise(_fM * 13.0) - 0.5) * 0.012;
               float _dLine = dot(_fSlabP, vec2(-sin(_cAng), cos(_cAng))) - _cOff + _cDeflect;
               float _crW = max(0.0045, _fPxFoot * 0.90);
               _fSlabCrack = (1.0 - smoothstep(0.0, _crW, abs(_dLine))) * (1.0 - smoothstep(0.10, 0.25, _fPxFoot)) * _fAge * (1.0 - _fJ);
             }
             _fCol = mix(_fCol, vec3(0.24, 0.21, 0.17), clamp(_fSlabCrack * 0.42 * clamp(uCrackStrength, 0.0, 3.0), 0.0, 0.55));

             // Warm gritty recessed mortar joints, soft dusty worn shoulders & sparse crevice moss
             vec3 _fJoint = ${pFlag.jointColor ? 'uFlagJointCol' : 'vec3(0.27, 0.24, 0.19)'} * (0.82 + wbNoise(_fM * 19.0) * 0.36);
             _fMoss = _fJ * smoothstep(0.70, 0.88, ${fastShader ? 'wbNoise(_fM * 1.85 + vec2(3.1, -9.4))' : 'wbFbm(_fM * 1.85 + vec2(3.1, -9.4))'}) * _fAge;
             vec3 _fJointFinal = mix(_fJoint, vec3(0.25, 0.28, 0.17), clamp(_fMoss * 0.55, 0.0, 0.55));
             _fCol = mix(_fCol, _fJointFinal, clamp((1.0 - _fBev) * 0.28 * _fAge, 0.0, 0.34));
             float _fFootX = length(fwidth(_fM.x));
             float _fFootY = length(fwidth(_fM.y));
             float _fFootEff = mix(min(_fFootX, _fFootY), length(fwidth(_fM)), 0.42);
             float _fFar = smoothstep(0.34, 1.35, _fFootEff * min(_fScl, 1.45));
             float _fMacroPatch = wbNoise(_fM * 0.16 + vec2(3.1, -7.4));
             float _fMacroBlock = wbNoise(_fM * vec2(0.42, 0.78) + vec2(-5.7, 2.3));
             float _fMacroCourse = wbNoise(vec2(_fM.x * 0.08 + uNoiseSeed * 0.03, _fM.y * 1.35));
             vec3 _fFarBase = ${pFlag.baseColor ? 'uFlagBaseCol' : 'vec3(0.52, 0.48, 0.41)'} * 0.84;
             vec3 _fFarWarmCool = mix(vec3(0.93, 0.94, 0.96), vec3(1.06, 1.00, 0.92), _fMacroPatch);
             float _fFarMod = (0.88 + _fMacroBlock * 0.18 + (_fMacroCourse - 0.5) * 0.10) * (0.92 + _fWear * 0.10);
             vec3 _fFarCol = _fFarBase * _fFarWarmCool * _fFarMod;
             _fFarCol = mix(_fFarCol, _fDustCol * 0.86, clamp(_fDustPock * 0.30, 0.0, 0.32));
             _fFarCol = mix(_fFarCol, _fFarCol * vec3(0.88, 0.86, 0.82), clamp(_fPatina * 0.28, 0.0, 0.28));
             _fFarCol = mix(_fFarCol, _fJointFinal * 0.92, 0.10);
             diffuseColor.rgb *= mix(mix(_fCol, _fJointFinal, _fJ), _fFarCol, _fFar);
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           {
             ${fastShader ? `#ifdef USE_MAP
               float _frWear = _fWearA;
             #else
               float _frWear = wbNoise(_fM * 0.042 + vec2(2.7, -5.1));
             #endif` : `float _frWear = wbNoise(_fM * 0.042 + vec2(2.7, -5.1));`}
             #ifdef USE_ROUGHNESSMAP
               vec2 _frGuv = wbBlockGrainUv(_fM, _fCid, uNoiseSeed + 404.0, 0.42);
               float _frTex = texture2D(roughnessMap, _frGuv).g;
               roughnessFactor = mix(uMinRoughness, ${(pFlag.maxRoughness ?? 0.78).toFixed(4)}, _frTex);
             #endif
             roughnessFactor -= _frWear * ${(pFlag.wearRoughnessDelta ?? 0.12).toFixed(4)};
             roughnessFactor += _fEtch * 0.16 + _fDustPock * 0.12;
             roughnessFactor = mix(roughnessFactor, 0.84, (1.0 - _fBev) * 0.72);
             roughnessFactor = mix(roughnessFactor, 0.95, max(_fJ, _fSlabCrack * 0.85));
             roughnessFactor = clamp(roughnessFactor, max(0.42, uMinRoughness - 0.06), 0.97);
           }`
        );
      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _fnDist = length(cameraPosition - vBoxWPos);
             float _fnFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _fnDist);
             if (_fnFade > 0.01) {
               vec2 _fnRnd = wbHash22(_fCid + vec2((uNoiseSeed + 404.0) * 0.137, (uNoiseSeed + 404.0) * 0.293));
               vec2 _fnGuv = wbBlockGrainUv(_fM, _fCid, uNoiseSeed + 404.0, 0.42);
               float _fnDet = mix(0.42, 1.48, wbSat(uSurfaceDetail, 0.50));
               float _fnInt = 1.65 * wbSat(uNormalIntensity, 0.68);
               float _fnDBl = 1.35 * wbSat(uDetailBlend, 0.62);
               float _fnDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
               vec3 _fnT = texture2D(uWorldNormalMap, _fnGuv).xyz * 2.0 - 1.0;
               // Fix block-grain UV transpose/flip normal inversion!
               _fnT.xy = wbTransformBlockNormal(_fnT.xy, _fnRnd);
               _fnT.xy = wbClampNxy(_fnT.xy * (uWorldNormalStrength * _fnDet * _fnInt * (1.0 - _fJ * 0.7)), 0.85);
               // Subtle per-slab settlement tilt + soft pillowed rounded bevel shoulder (no clay dimples!)
               _fnT.xy += (_fnRnd - 0.5) * 0.045 * (1.0 - _fJ);
               _fnT.xy = wbClampNxy(_fnT.xy + _fG * (1.0 - _fBev) * (1.0 - _fJ) * ${(pFlag.bevelNormalStrength ?? 0.38).toFixed(4)} * _fnInt, 0.88);
               _fnT = normalize(_fnT);
               ${dNorm ? `
               float _fnDF = nmDetailDistanceFade(_fnDist) * _fnDBl * _fnInt * (1.0 - _fJ * 0.75);
               if (_fnDF > 0.01) {
                 vec3 _fnDT = texture2D(uDetailNormalMap, (_fM / max(0.1, uDetailNormalTile)) * _fnDScl).xyz * 2.0 - 1.0;
                 _fnDT.xy = wbClampNxy(_fnDT.xy * (uDetailNormalStrength * _fnDF), 0.75);
                 _fnT = rnmBlend(_fnT, normalize(_fnDT));
               }` : ''}
               ${pFlag.wallMode ? `vec3 _fnWN = normalize(vBoxWNorm);
               vec3 _fnWT;
               vec3 _fnWB;
               if (abs(_fnWN.y) > 0.65) {
                 _fnWT = vec3(_fnWN.y >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
                 _fnWB = vec3(0.0, 0.0, 1.0);
               } else {
                 _fnWT = normalize(vec3(-_fnWN.z, 0.0, _fnWN.x));
                 _fnWB = vec3(0.0, 1.0, 0.0);
               }
               vec3 _fnWP = normalize(_fnWT * _fnT.x + _fnWB * _fnT.y + _fnWN * _fnT.z);` : `vec3 _fnWN = normalize(vBoxWNorm);
               vec3 _fnWT = vec3(vModelRightXZ.x, 0.0, vModelRightXZ.y);
               vec3 _fnWB = vec3(-vModelRightXZ.y, 0.0, vModelRightXZ.x);
               vec3 _fnWP = normalize(_fnWT * _fnT.x + _fnWB * _fnT.y + _fnWN * _fnT.z);`}
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _fnWP), _fnFade));
             }
             ${pFlag.wallMode ? `float _fnMacroFade = (1.0 - smoothstep(180.0, 520.0, _fnDist)) * (1.0 - _fnFade * 0.65);
             if (_fnMacroFade > 0.01) {
               vec3 _fmWN = normalize(vBoxWNorm);
               if (abs(_fmWN.y) <= 0.65) {
                 vec3 _fmWT = normalize(vec3(-_fmWN.z, 0.0, _fmWN.x));
                 vec3 _fmWB = vec3(0.0, 1.0, 0.0);
                 float _fm0 = wbNoise(_fM * 0.24);
                 float _fmDx = wbNoise((_fM + vec2(0.45, 0.0)) * 0.24) - _fm0;
                 float _fmDy = wbNoise((_fM + vec2(0.0, 0.45)) * 0.24) - _fm0;
                 vec3 _fmWP = normalize(_fmWN + (_fmWT * _fmDx + _fmWB * _fmDy) * (0.38 * _fnMacroFade));
                 normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _fmWP), 0.36 * _fnMacroFade));
               }
             }` : ''}
           }`
        );
      }
    }

    // === INFINITE ZERO-REPETITION PROCEDURAL IASOS POLYCHROME MARBLE (friezes, borders & orchestra inlay) ===
    if (pPoly) {
      const polyEval = /* glsl */ `
        vec2 polyMetric(vec3 wp, vec3 wn) {
          if (abs(wn.y) > 0.65) return vAlignedXZ;
          vec2 wTan = normalize(vec2(-wn.z, wn.x));
          return vec2(dot(wp.xz, wTan), wp.y);
        }
        void evalPoly(vec2 rawM, float scl, float seed, out float isJoint, out vec2 cellId, out float pHash, out float bev, out vec2 gradEdge) {
          vec2 m = rawM * scl;
          float rIdx = floor(m.y / uPolyMetrics.y);
          float fy = fract(m.y / uPolyMetrics.y);
          // R5: variable slab width per course (1.45..2.05 m range) eliminating uniform repeating grid
          float courseW = mix(1.45, 2.05, wbHash(vec2(rIdx * 3.71, seed * 0.19)));
          float stag = wbHash(vec2(rIdx * 2.13, seed * 0.11)) * 4.3;
          float cIdx = floor((m.x + stag) / courseW);
          float fx = fract((m.x + stag) / courseW);
          float dxLo = fx * courseW;
          float dxHi = (1.0 - fx) * courseW;
          float dyLo = fy * uPolyMetrics.y;
          float dyHi = (1.0 - fy) * uPolyMetrics.y;
          float dx = min(dxLo, dxHi);
          float dy = min(dyLo, dyHi);
          gradEdge = dx < dy ? vec2(dxLo < dxHi ? -1.0 : 1.0, 0.0) : vec2(0.0, dyLo < dyHi ? -1.0 : 1.0);
          cellId = vec2(cIdx, rIdx);
          pHash = wbHash(cellId + vec2(seed * 0.07, seed * 0.13));
          filterStoneJoint(m, vec2(dx, dy), 0.015, 0.032, isJoint, bev);
        }
      `;
      shader.fragmentShader = shader.fragmentShader
        .replace('// __PROC_SHADER_EVAL_SLOT__', polyEval)
        .replace(
          '#include <map_fragment>',
          `vec3 _pWN = normalize(vBoxWNorm);
           vec2 _pM = polyMetric(vBoxWPos, _pWN);
           float _pJ = 0.0;
           float _pH = 0.5;
           float _pBev = 1.0;
           vec2 _pCid = vec2(0.0);
           vec2 _pG = vec2(0.0);
           float _pVeinA = 0.0;
           #ifdef USE_MAP
             evalPoly(_pM, max(0.35, uPatternScale), uNoiseSeed + 333.0, _pJ, _pCid, _pH, _pBev, _pG);
             // R5: per-slab rotated mineral coordinates + organic brecciated veins (zero diagonal stripes / woodgrain!)
             vec2 _pR2 = wbHash22(_pCid + vec2(23.1, 7.7));
             float _pAng = (_pR2.x - 0.5) * 3.14159 * 1.4;
             float _pCa = cos(_pAng), _pSa = sin(_pAng);
             vec2 _pRot = mat2(_pCa, -_pSa, _pSa, _pCa) * _pM;
             vec2 _pLoc = _pRot * (0.72 + _pR2.y * 0.55) + _pR2 * 19.0;
             vec2 _pWarp = vec2(wbFbm(_pLoc * 1.15), wbFbm(_pLoc * 1.15 + vec2(7.3, -4.1))) - 0.5;
             float _pFold = wbFbm(_pLoc * 0.85 + _pWarp * 2.4);
             float _pBreccia = wbFbm(_pLoc * 2.25 + _pWarp * 1.6);
             _pVeinA = pow(clamp(wbRidged2(_pLoc * 1.35 + _pWarp * 2.8) - 0.68, 0.0, 1.0) * 3.1, 1.9);
             float _pVeinB = smoothstep(0.68, 0.90, wbFbm(_pLoc * 2.60 + vec2(4.1, -9.2) - _pWarp * 1.8));
             float _pInclu = smoothstep(0.72, 0.88, _pBreccia) * 0.60;
             float _pWhite = clamp(_pVeinA * 0.62 + _pVeinB * 0.36 + _pInclu, 0.0, 0.88);
             vec3 _pOxide = mix(vec3(0.35, 0.16, 0.14), vec3(0.52, 0.25, 0.21), _pFold) * (0.86 + _pH * 0.24);
             vec3 _pCalcite = mix(vec3(0.82, 0.78, 0.72), vec3(0.70, 0.62, 0.56), _pR2.y * 0.45);
             vec3 _pCol = mix(_pOxide, _pCalcite, _pWhite * clamp(0.52 + 0.36 * uContrast, 0.38, 1.0));
             vec3 _pJoint = vec3(0.62, 0.57, 0.50);
             _pCol = mix(_pCol, _pJoint, clamp((1.0 - _pBev) * 0.22 * wbSat(uWeathering, 0.62), 0.0, 0.30));
             // Set marble color cleanly without multiplying over any travertine striping
             diffuseColor.rgb = max(mix(_pCol, _pJoint, _pJ), vec3(0.0));
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           {
             // R5: honed stone roughness (0.54..0.76), matte joints (0.92)
             roughnessFactor = mix(0.74, 0.54, clamp(_pVeinA * 0.85, 0.0, 1.0));
             roughnessFactor = mix(roughnessFactor, 0.92, max(_pJ, (1.0 - _pBev) * 0.45));
             roughnessFactor = clamp(roughnessFactor, ${minR.toFixed(3)}, 0.96);
           }`
        );
      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _pnDist = length(cameraPosition - vBoxWPos);
             float _pnFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _pnDist);
             if (_pnFade > 0.01) {
               vec2 _pnRnd = wbHash22(_pCid + vec2((uNoiseSeed + 333.0) * 0.137, (uNoiseSeed + 333.0) * 0.293));
               vec2 _pnGuv = wbBlockGrainUv(_pM, _pCid, uNoiseSeed + 333.0, 0.52);
               float _pnDet = mix(0.42, 1.48, wbSat(uSurfaceDetail, 0.50));
               float _pnInt = 1.65 * wbSat(uNormalIntensity, 0.68);
               float _pnDBl = 1.35 * wbSat(uDetailBlend, 0.62);
               float _pnDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
               vec3 _pnT = texture2D(uWorldNormalMap, _pnGuv).xyz * 2.0 - 1.0;
               _pnT.xy = wbTransformBlockNormal(_pnT.xy, _pnRnd);
               _pnT.xy = wbClampNxy(_pnT.xy * (uWorldNormalStrength * _pnDet * _pnInt * (1.0 - _pJ * 0.65)), 0.85);
               // Analytical bevel + subtle rotated brecciated vein relief (eliminates unrotated diagonal streak)
               _pnT.xy += _pG * (1.0 - _pBev) * (1.0 - _pJ) * 0.65 * _pnInt;
               float _pvEps = 0.045;
               float _pvAng = (_pnRnd.x - 0.5) * 3.14159 * 1.4;
               float _pvCa = cos(_pvAng), _pvSa = sin(_pvAng);
               vec2 _pLocN = mat2(_pvCa, -_pvSa, _pvSa, _pvCa) * _pM + _pCid * 1.37;
               float _pvC = wbRidged2(_pLocN * 1.15);
               float _pvX = wbRidged2((_pLocN + vec2(_pvEps, 0.0)) * 1.15);
               float _pvY = wbRidged2((_pLocN + vec2(0.0, _pvEps)) * 1.15);
               _pnT.xy = wbClampNxy(_pnT.xy + vec2(_pvC - _pvX, _pvC - _pvY) * 0.48 * (1.0 - _pJ) * _pnInt, 0.92);
               _pnT = normalize(_pnT);
               ${dNorm ? `
               float _pnDF = nmDetailDistanceFade(_pnDist) * _pnDBl * _pnInt * (1.0 - _pJ * 0.72);
               if (_pnDF > 0.01) {
                 vec3 _pnDT = texture2D(uDetailNormalMap, (_pM / max(0.1, uDetailNormalTile)) * _pnDScl).xyz * 2.0 - 1.0;
                 _pnDT.xy = wbClampNxy(_pnDT.xy * (uDetailNormalStrength * _pnDF), 0.75);
                 _pnT = rnmBlend(_pnT, normalize(_pnDT));
               }` : ''}
               vec3 _pnWT;
               vec3 _pnWB;
               if (abs(_pWN.y) > 0.65) {
                 _pnWT = vec3(vModelRightXZ.x, 0.0, vModelRightXZ.y);
                 _pnWB = vec3(-vModelRightXZ.y, 0.0, vModelRightXZ.x);
               } else {
                 _pnWT = normalize(vec3(-_pWN.z, 0.0, _pWN.x));
                 _pnWB = vec3(0.0, 1.0, 0.0);
               }
               vec3 _pnWP = normalize(_pnWT * _pnT.x + _pnWB * _pnT.y + _pWN * _pnT.z);
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _pnWP), _pnFade));
             }
           }`
        );
      }
    }

    // === INFINITE ZERO-REPETITION PROCEDURAL MEDITERRANEAN TERRACOTTA (irregular hand-laid tegula & imbrex) ===
    if (pRoof) {
      const roofEval = /* glsl */ `
        vec2 roofMetric(vec3 wp, vec3 wn, out vec3 rT, out vec3 rB) {
          vec3 n = normalize(wn);
          // Snap ridge/downslope axes strictly to the building's horizontal local frame (zero wave/vertex-normal swirl!)
          vec2 mR = normalize(vModelRightXZ);
          vec2 mF = vec2(-mR.y, mR.x);
          float aR = abs(dot(n.xz, mR));
          float aF = abs(dot(n.xz, mF));
          vec2 hRidge = (aR < aF) ? mR : mF;
          vec2 hDown  = (aR < aF) ? mF : -mR;
          if (dot(hDown, n.xz) < 0.0) {
            hDown = -hDown;
            hRidge = -hRidge;
          }
          rT = vec3(hRidge.x, 0.0, hRidge.y);
          rB = normalize(vec3(hDown.x, -max(0.0, length(n.xz)) * 0.55, hDown.y));
          float slopeScale = 1.0 / max(0.55, abs(n.y));
          return vec2(dot(wp.xz, hRidge), dot(wp.xz, hDown) * min(1.45, slopeScale));
        }
        void evalTerracotta(
          vec2 rawM,
          float scl,
          float seed,
          out vec2 cellId,
          out vec3 h3,
          out float imbMask,
          out float lapAo,
          out float chipMask,
          out vec2 slopeN,
          out float resolved
        ) {
          // Organic hand-laid rafter/row wobble so columns never look like machined stamped strips
          vec2 warp = (vec2(
            wbNoise(rawM * 0.68 + seed * 0.13),
            wbNoise(rawM * 0.56 + vec2(7.3, -4.1) + seed * 0.19)
          ) - 0.5) * vec2(0.028, 0.044);
          vec2 m = (rawM + warp) * scl;
          float tw = max(0.14, uRoofMetrics.x);
          float tl = max(0.24, uRoofMetrics.y);

          // Variable-width columns via adjacent-column deterministic border shift (±16%)
          float xScaled = m.x / tw;
          float cIdx = floor(xScaled);
          float fx = xScaled - cIdx;
          float xLo = (wbHash(vec2(cIdx, seed * 0.083 + 1.7)) - 0.5) * 0.32;
          float xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, seed * 0.083 + 1.7)) - 0.5) * 0.32;
          if (fx < xLo) {
            cIdx -= 1.0;
            xHi = xLo + 1.0;
            xLo = (wbHash(vec2(cIdx, seed * 0.083 + 1.7)) - 0.5) * 0.32;
            fx += 1.0;
          } else if (fx > xHi) {
            cIdx += 1.0;
            xLo = xHi - 1.0;
            xHi = 1.0 + (wbHash(vec2(cIdx + 1.0, seed * 0.083 + 1.7)) - 0.5) * 0.32;
            fx -= 1.0;
          }
          float colU = clamp((fx - xLo) / max(0.25, xHi - xLo), 0.0, 1.0);

          // Per-column longitudinal stagger + per-tile downhill slip (±22% of tile length)
          float colStagger = wbHash(vec2(cIdx * 2.71, seed * 0.137 + 4.3)) * 1.37;
          float yScaled = m.y / tl + colStagger;
          float rIdx = floor(yScaled);
          float fy = yScaled - rIdx;
          float yLo = (wbHash(vec2(cIdx * 3.13, rIdx + seed * 0.071)) - 0.5) * 0.44;
          float yHi = 1.0 + (wbHash(vec2(cIdx * 3.13, rIdx + 1.0 + seed * 0.071)) - 0.5) * 0.44;
          if (fy < yLo) {
            rIdx -= 1.0;
            yHi = yLo + 1.0;
            yLo = (wbHash(vec2(cIdx * 3.13, rIdx + seed * 0.071)) - 0.5) * 0.44;
            fy += 1.0;
          } else if (fy > yHi) {
            rIdx += 1.0;
            yLo = yHi - 1.0;
            yHi = 1.0 + (wbHash(vec2(cIdx * 3.13, rIdx + 1.0 + seed * 0.071)) - 0.5) * 0.44;
            fy -= 1.0;
          }
          float rowV = clamp((fy - yLo) / max(0.25, yHi - yLo), 0.0, 1.0);

          cellId = vec2(cIdx, rIdx);
          h3 = vec3(
            wbHash(cellId + vec2(seed * 0.041, seed * 0.113)),
            wbHash(cellId * 1.73 + vec2(19.3, 7.1) + seed * 0.059),
            wbHash(cellId * 2.41 + vec2(-5.7, 31.9) + seed * 0.097)
          );

          // Anti-aliasing fade so mid-ground roofs keep crisp individual tiles while horizon stays calm
          float pxW = max(length(fwidth(m)), 0.0015);
          resolved = 1.0 - smoothstep(0.32, 1.85, pxW / tw);

          // Variable arched imbrex cap width (33%..45%) paired with dished tegula pan
          float imbW = 0.39 + (h3.y - 0.5) * 0.12;
          float chipNoise = wbNoise(rawM * 16.0 + cellId * 3.7);
          chipMask = step(0.84, h3.z) * smoothstep(0.16, 0.02, rowV) * smoothstep(0.42, 0.78, chipNoise);

          if (colU < imbW) {
            float s = colU / imbW;
            imbMask = sin(s * 3.14159265);
            // Smooth semicircular cap normal (gentle rounded crest, no razor ridge)
            float nx = cos(s * 3.14159265) * 0.78;
            slopeN = vec2(nx, 0.0);
            lapAo = mix(0.68, 1.0, smoothstep(0.0, 0.18, rowV)) * mix(0.76, 1.0, imbMask);
          } else {
            float s = (colU - imbW) / max(0.2, 1.0 - imbW);
            imbMask = 0.0;
            // Subtle concave tegula pan with soft raised edge rims next to imbrex caps
            float panEdge = smoothstep(0.0, 0.18, s) * smoothstep(1.0, 0.82, s);
            float rimSlope = (s < 0.20 ? -(0.20 - s) * 1.8 : (s > 0.80 ? (s - 0.80) * 1.8 : 0.0));
            slopeN = vec2(rimSlope, 0.0);
            lapAo = mix(0.66, 1.0, smoothstep(0.0, 0.20, rowV)) * mix(0.74, 1.0, panEdge);
          }

          // Soft downhill overlap lip tilt (gentle terracotta step, never black waffle)
          float lip = 1.0 - smoothstep(0.0, 0.14, rowV);
          slopeN.y += lip * 0.58;
          // Per-tile hand-laid seating irregularity tilt
          slopeN += (h3.yz - 0.5) * 0.18;
          // Chipped edge roughness deflection
          slopeN += vec2((chipNoise - 0.5) * 0.28, -0.22) * chipMask;
          // Attenuate normals smoothly at distance
          slopeN *= resolved;
          lapAo = mix(0.92, lapAo, resolved);
        }
      `;
      shader.fragmentShader = shader.fragmentShader
        .replace('// __PROC_SHADER_EVAL_SLOT__', roofEval)
        .replace(
          '#include <map_fragment>',
          `vec3 _rWN = normalize(vBoxWNorm);
           vec3 _rWT = vec3(1.0, 0.0, 0.0);
           vec3 _rWB = vec3(0.0, 0.0, 1.0);
           vec2 _rM = roofMetric(vBoxWPos, _rWN, _rWT, _rWB);
           float _rSlopeMask = smoothstep(0.18, 0.42, _rWN.y);
           vec2 _rCid = vec2(0.0);
           vec3 _rH = vec3(0.5);
           float _rImb = 0.0;
           float _rAo = 1.0;
           float _rChip = 0.0;
           vec2 _rSlopeN = vec2(0.0);
           float _rRes = 1.0;
           float _rLichen = 0.0;
           float _rPatch = 0.5;
           #ifdef USE_MAP
             float _rScl = max(0.45, uPatternScale);
             float _rVarEff = wbSat(uPatternVariation, 0.65);
             float _rWeff = wbSat(uWeathering, 0.64);
             float _rAge = mix(0.68, 1.0, _rWeff);
             float _rDetEff = mix(0.45, 1.25, wbSat(uSurfaceDetail, 0.55));
             evalTerracotta(_rM, _rScl, uNoiseSeed + 517.0, _rCid, _rH, _rImb, _rAo, _rChip, _rSlopeN, _rRes);
             vec2 _rGuv = wbBlockGrainUv(_rM, _rCid, uNoiseSeed + 517.0, 0.42);
             vec3 _rTex = texture2D(map, _rGuv).rgb;
             float _rTexLum = dot(_rTex, vec3(0.299, 0.587, 0.114));

             // Multi-scale repair patches across roof planes (breaks any uniform roof tone!)
             float _rPatchA = wbFbm(_rM * 0.21 + vec2(3.7, -8.9));
             float _rPatchB = wbFbm(_rM * 0.075 + vec2(-14.2, 6.1));
             _rPatch = clamp(_rPatchA * 0.62 + _rPatchB * 0.38, 0.0, 1.0);
             float _rMixKey = fract(_rH.x * 0.72 + _rPatch * 0.52);

             // Authentic sun-baked Aegean kiln-batch terracotta palette (zero uniform neon red!)
             vec3 _rBuff   = vec3(0.63, 0.46, 0.33); // sun-bleached dusty buff replacement tile
             vec3 _rClay   = vec3(0.54, 0.33, 0.21); // classic faded Mediterranean terracotta
             vec3 _rSienna = vec3(0.42, 0.23, 0.15); // deep kiln burnt sienna
             vec3 _rUmber  = vec3(0.33, 0.22, 0.16); // aged weathered umber
             vec3 _rCol = _rMixKey < 0.20
               ? mix(_rBuff, _rClay, _rMixKey / 0.20)
               : (_rMixKey < 0.62
                   ? mix(_rClay, _rSienna, (_rMixKey - 0.20) / 0.42)
                   : mix(_rSienna, _rUmber, (_rMixKey - 0.62) / 0.38));

             // Cluster brighter pale replacement patches vs older darker sections
             _rCol *= mix(0.80, 1.22, smoothstep(0.26, 0.76, _rPatch));
             // Strong per-tile kiln-batch luminance jitter + subtle clay surface texture grain
             _rCol *= mix(1.0, 0.76 + _rH.y * 0.48, clamp(_rVarEff * 1.0, 0.0, 1.0));
             _rCol *= mix(vec3(1.0), vec3(0.84 + _rTexLum * 0.32), _rDetEff * 0.72);

             // Gentle downhill rain-wash streaks + warm dusty Mediterranean lichen/salt-bloom
             float _rRain = smoothstep(0.46, 0.88, lnDirectional(_rM * vec2(0.32, 0.10), uNoiseSeed + 529.0, vec2(0.0, 1.0), 3.4)) * 0.22 * _rAge;
             _rCol = mix(_rCol, _rCol * vec3(0.82, 0.79, 0.74), _rRain);
             float _rLichN = wbFbm(_rM * 0.56 + vec2(-7.1, 12.4));
             _rLichen = smoothstep(0.64, 0.90, _rLichN) * smoothstep(0.35, 0.75, 1.0 - _rPatch) * 0.28 * _rAge;
             _rCol = mix(_rCol, vec3(0.50, 0.46, 0.33), _rLichen);

             // Lighter exposed bisque edge on chipped tiles + subtle overlap dust
             _rCol = mix(_rCol, vec3(0.62, 0.49, 0.36), _rChip * 0.55);
             _rCol = mix(_rCol, vec3(0.44, 0.39, 0.31), (1.0 - _rAo) * 0.32 * _rAge);
             _rCol *= _rAo;

             // Non-slope surfaces (amphora sides, thin fascia edges) keep smooth fired terracotta clay
             vec3 _rPlain = vec3(0.52, 0.33, 0.22) * (0.86 + _rTexLum * 0.28);
             diffuseColor.rgb *= max(mix(_rPlain, _rCol, _rSlopeMask), vec3(0.0));
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           {
             #ifdef USE_ROUGHNESSMAP
               vec2 _rrGuv = wbBlockGrainUv(_rM, _rCid, uNoiseSeed + 517.0, 0.42);
               float _rrTex = texture2D(roughnessMap, _rrGuv).g;
               roughnessFactor = mix(${minR.toFixed(3)}, 0.95, _rrTex);
             #endif
             roughnessFactor -= _rImb * 0.05 * _rSlopeMask * _rRes;
             roughnessFactor = mix(roughnessFactor, 0.96, max(_rLichen * 1.4, (1.0 - _rAo) * 0.65) * _rSlopeMask);
             roughnessFactor = clamp(roughnessFactor + (_rH.z - 0.5) * 0.08, ${minR.toFixed(3)}, 0.98);
           }`
        );
      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _rnDist = length(cameraPosition - vBoxWPos);
             float _rnFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _rnDist);
             if (_rnFade > 0.01 && _rSlopeMask > 0.05) {
               vec2 _rnRnd = wbHash22(_rCid + vec2((uNoiseSeed + 517.0) * 0.137, (uNoiseSeed + 517.0) * 0.293));
               vec2 _rnGuv = wbBlockGrainUv(_rM, _rCid, uNoiseSeed + 517.0, 0.42);
               float _rnDet = mix(0.45, 1.35, wbSat(uSurfaceDetail, 0.50));
               float _rnInt = 1.25 * wbSat(uNormalIntensity, 0.68);
               float _rnDBl = 1.15 * wbSat(uDetailBlend, 0.62);
               float _rnDScl = mix(0.65, 2.20, wbSat(uDetailScale, 0.45));
               vec3 _rnT = texture2D(uWorldNormalMap, _rnGuv).xyz * 2.0 - 1.0;
               _rnT.xy = wbTransformBlockNormal(_rnT.xy, _rnRnd);
               _rnT.xy = wbClampNxy(_rnT.xy * (uWorldNormalStrength * 0.52 * _rnDet * _rnInt) + _rSlopeN * (0.95 * _rnInt), 0.90);
               _rnT = normalize(_rnT);
               ${dNorm ? `
               float _rnDF = nmDetailDistanceFade(_rnDist) * _rnDBl * _rnInt;
               if (_rnDF > 0.01) {
                 vec3 _rnDT = texture2D(uDetailNormalMap, (_rM / max(0.1, uDetailNormalTile)) * _rnDScl).xyz * 2.0 - 1.0;
                 _rnDT.xy = wbClampNxy(_rnDT.xy * (uDetailNormalStrength * _rnDF), 0.68);
                 _rnT = rnmBlend(_rnT, normalize(_rnDT));
               }` : ''}
               vec3 _rnWP = normalize(_rWT * _rnT.x + _rWB * _rnT.y + _rWN * _rnT.z);
               normal = normalize(mix(normal, normalize(mat3(viewMatrix) * _rnWP), _rnFade * _rSlopeMask));
             }
           }`
        );
      }
    }

    if (useLocalWood) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             vec2 lwUv = (vWoodMetricUv / max(0.2, uTileMeters)) * max(0.35, uPatternScale);
             vec4 sampledDiffuseColor = texture2D(map, lwUv);
             vec2 lwNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float lwPatina = snTwoScale(lwNCoord, uNoiseSeed + 191.0, 0.08 * max(0.35, uPatternScale), 0.42 * max(0.35, uPatternScale), 0.36);
             float lwAnti = snValue2(lwNCoord * 0.045, uNoiseSeed + 71.0);
             float lwW = wbSat(uWeathering, 0.62);
             float lwV = wbSat(uPatternVariation, 0.60);
             float lwAmp = min(0.34, uPatinaStrength * lwV * mix(0.65, 1.20, lwW));
             float lwMul = (1.0 + (lwPatina - 0.5) * lwAmp) * mix(1.0, 0.92 + lwAnti * 0.16, clamp(lwV * 0.72, 0.0, 1.0));
             vec3 lwCol = sampledDiffuseColor.rgb * lwMul;
             lwCol = mix(vec3(0.28), lwCol, mix(0.90, 1.08, clamp(wbSat(max(0.0, uContrast - 0.45), 0.60), 0.0, 1.0)));
             diffuseColor.rgb *= max(lwCol, vec3(0.0));
             diffuseColor.a *= sampledDiffuseColor.a;
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             vec2 lwRuv = (vWoodMetricUv / max(0.2, uTileMeters)) * max(0.35, uPatternScale);
             vec4 lwTexRough = texture2D(roughnessMap, lwRuv);
             roughnessFactor = clamp(mix(uMinRoughness, 0.96, lwTexRough.g), uMinRoughness, 0.98);
           #endif`
        );

      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec2 lwUv = (vWoodMetricUv / max(0.2, uTileMeters)) * max(0.35, uPatternScale);
             float _lwDet = mix(0.42, 1.48, wbSat(uSurfaceDetail, 0.50));
             float _lwInt = 1.65 * wbSat(uNormalIntensity, 0.68);
             float _lwDBl = 1.35 * wbSat(uDetailBlend, 0.62);
             float _lwDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
             vec3 tN = texture2D(uWorldNormalMap, lwUv).xyz * 2.0 - 1.0;
             tN.xy = wbClampNxy(tN.xy * (uWorldNormalStrength * _lwDet * _lwInt), 0.85);
             tN = normalize(tN);
             float _lwDist = length(cameraPosition - vBoxWPos);
             ${dNorm ? `
             float _lwDF = nmDetailDistanceFade(_lwDist) * _lwDBl * _lwInt;
             if (_lwDF > 0.01) {
               // woodFiber micro-normal has ridges along V; swap UV & normal XY to align longitudinally along U!
               vec2 _lwDUv = vec2(vWoodMetricUv.y, vWoodMetricUv.x) / max(0.1, uDetailNormalTile) * _lwDScl;
               vec3 _lwDT = texture2D(uDetailNormalMap, _lwDUv).xyz * 2.0 - 1.0;
               _lwDT.xy = wbClampNxy(_lwDT.yx * (uDetailNormalStrength * _lwDF), 0.75);
               tN = rnmBlend(tN, normalize(_lwDT));
             }` : ''}
             // View-space cotangent frame aligned strictly to local metric beam/plank UVs
             vec3 _lwDp1 = dFdx(vViewPosition);
             vec3 _lwDp2 = dFdy(vViewPosition);
             vec2 _lwDuv1 = dFdx(lwUv);
             vec2 _lwDuv2 = dFdy(lwUv);
             vec3 _lwDp2p = cross(_lwDp2, normal);
             vec3 _lwDp1p = cross(normal, _lwDp1);
             vec3 _lwT = _lwDp2p * _lwDuv1.x + _lwDp1p * _lwDuv2.x;
             vec3 _lwB = _lwDp2p * _lwDuv1.y + _lwDp1p * _lwDuv2.y;
             float _lwInv = inversesqrt(max(dot(_lwT, _lwT), dot(_lwB, _lwB)) + 1e-6);
             vec3 _lwPert = normalize(_lwT * (tN.x * _lwInv) + _lwB * (tN.y * _lwInv) + normal * tN.z);
             float _lwFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _lwDist);
             normal = normalize(mix(normal, _lwPert, _lwFade));
           }`
        );
      }
    }

    if (useWBox) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             vec3 _wbN0 = normalize(vBoxWNorm);
             vec3 _wbP0 = ${useAlignedWBox ? 'abs(_wbN0.y) > 0.72 ? vec3(vAlignedXZ.x, vBoxWPos.y, vAlignedXZ.y) : vBoxWPos' : 'vBoxWPos'};
             vec2 wbUv = wbCalcUv(_wbP0, _wbN0);
             vec4 sampledDiffuseColor = texture2D(map, wbUv);
             vec2 wbNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float wbScl = max(0.35, uPatternScale);
             float wbPatina = snTwoScale(wbNCoord, uNoiseSeed, 0.055 * wbScl, 0.32 * wbScl, 0.36);
             // Two-octave world-space anti-tiling macro modulation (18 m + 44 m)
             float wbMacro18 = snValue2(wbNCoord * 0.055 * wbScl, uNoiseSeed + 17.0);
             float wbMacro44 = snValue2(wbNCoord * 0.023 * wbScl + vec2(31.4, -19.7), uNoiseSeed + 71.0);
             float wbAntiTile = mix(wbMacro44, wbMacro18, 0.48);
             float wbW = wbSat(uWeathering, 0.62);
             float wbV = wbSat(uPatternVariation, 0.60);
             float wbAmp = min(0.36, uPatinaStrength * wbV * mix(0.65, 1.22, wbW));
             float wbMul = 1.0 + (wbPatina - 0.5) * wbAmp;
             vec3 wbExposureDrift = mix(vec3(0.955, 0.962, 0.978), vec3(1.040, 1.018, 0.980), wbAntiTile);
             wbMul *= mix(1.0, 0.94 + wbAntiTile * 0.12, clamp(wbV * 0.78, 0.0, 1.0));
             if (uPerSlabMacro > 0.5) {
               float _slabTileId = snHash2(floor(vBoxWPos.xz / 1.85), uNoiseSeed + 233.0);
               float _slabRowId = snHash2(floor(vBoxWPos.xz / vec2(5.8, 5.8)), uNoiseSeed + 419.0);
               wbMul *= mix(0.955, 1.045, (_slabTileId * 0.65 + _slabRowId * 0.35));
             }
             vec3 wbCol = sampledDiffuseColor.rgb * wbMul * mix(vec3(1.0), wbExposureDrift, clamp(wbV * 0.72, 0.0, 1.0));
             wbCol = mix(vec3(0.5), wbCol, mix(0.88, 1.10, clamp(wbSat(max(0.0, uContrast - 0.45), 0.60), 0.0, 1.0)));
             diffuseColor.rgb *= max(wbCol, vec3(0.0));
             diffuseColor.a *= sampledDiffuseColor.a;
           #endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             vec3 _wbRN0 = normalize(vBoxWNorm);
             vec3 _wbRP0 = ${useAlignedWBox ? 'abs(_wbRN0.y) > 0.72 ? vec3(vAlignedXZ.x, vBoxWPos.y, vAlignedXZ.y) : vBoxWPos' : 'vBoxWPos'};
             vec2 wbRuv = wbCalcUv(_wbRP0, _wbRN0);
             vec4 texelRoughness = texture2D(roughnessMap, wbRuv);
             roughnessFactor *= mix(uMinRoughness, 1.0, texelRoughness.g);
           #endif
           {
             vec2 wbRNCoord = vBoxWPos.xz + vec2(vBoxWPos.y * 0.45, -vBoxWPos.y * 0.35);
             float wbRNoise = snTwoScale(wbRNCoord, uNoiseSeed + 59.0, 0.06 * uPatternScale, 0.36 * uPatternScale, 0.40);
             roughnessFactor = clamp(roughnessFactor + (wbRNoise - 0.5) * 0.08 * uPatternVariation, uMinRoughness, 1.0);
           }`
        );

      if (normalMap) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             vec3 wn = normalize(vBoxWNorm);
             vec3 _wbNP0 = ${useAlignedWBox ? 'abs(wn.y) > 0.72 ? vec3(vAlignedXZ.x, vBoxWPos.y, vAlignedXZ.y) : vBoxWPos' : 'vBoxWPos'};
             vec2 wbNuv = wbCalcUv(_wbNP0, wn);
             float _wbDet = mix(0.42, 1.48, wbSat(uSurfaceDetail, 0.50));
             float _wbInt = 1.65 * wbSat(uNormalIntensity, 0.68);
             float _wbDBl = 1.35 * wbSat(uDetailBlend, 0.62);
             float _wbDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
             vec3 tN = texture2D(uWorldNormalMap, wbNuv).xyz * 2.0 - 1.0;
             tN.xy = wbClampNxy(tN.xy * (uWorldNormalStrength * _wbDet * _wbInt), 0.85);
             tN = normalize(tN);
             float _wbDist = length(cameraPosition - vBoxWPos);
             ${dNorm ? `
             float _wbDF = nmDetailDistanceFade(_wbDist) * _wbDBl * _wbInt;
             if (_wbDF > 0.01) {
               vec2 _wbDUv = (wbNuv * uTileMeters) / max(0.1, uDetailNormalTile) * _wbDScl;
               vec3 _wbDT = texture2D(uDetailNormalMap, _wbDUv).xyz * 2.0 - 1.0;
               _wbDT.xy = wbClampNxy(_wbDT.xy * (uDetailNormalStrength * _wbDF), 0.75);
               tN = rnmBlend(tN, normalize(_wbDT));
             }` : ''}
             // Right-handed world-box TBN aligned to wbCalcUv (zero inversion on -X/-Y/-Z faces!)
             vec3 wT;
             vec3 wB;
             ${useAlignedWBox ? `if (wn.y > 0.72) {
               wT = vec3(vModelRightXZ.x, 0.0, vModelRightXZ.y);
               wB = vec3(-vModelRightXZ.y, 0.0, vModelRightXZ.x);
             } else {
               wbWorldBoxTbn(wn, wT, wB);
             }` : 'wbWorldBoxTbn(wn, wT, wB);'}
             vec3 wPerturbed = normalize(wT * tN.x + wB * tN.y + wn * tN.z);
             float wbFade = 1.0 - smoothstep(uNFadeRange.x, uNFadeRange.y, _wbDist);
             vec3 vPerturbed = normalize(mat3(viewMatrix) * wPerturbed);
             normal = normalize(mix(normal, vPerturbed, wbFade));
           }`
        );
      }
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         if (uWetParams.x > 0.5) {
           float _wNoise = snTwoScale(vBoxWPos.xz, uNoiseSeed + 211.0, 0.22 * uPatternScale, 0.85 * uPatternScale, 0.45);
           float _wTop = (uWetParams.y + uWetParams.z) + (_wNoise - 0.5) * 0.28;
           float _wMask = 1.0 - smoothstep(uWetParams.y - 0.15, _wTop, vBoxWPos.y);
           float _tideBand = (1.0 - smoothstep(uWetParams.y + 0.02, uWetParams.y + 0.44 + (_wNoise - 0.5) * 0.16, vBoxWPos.y)) * smoothstep(uWetParams.y - 0.25, uWetParams.y + 0.02, vBoxWPos.y);
           diffuseColor.rgb *= mix(1.0, 0.56, _wMask);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.84, 0.72), _tideBand * 0.48);
         }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         if (uWetParams.x > 0.5) {
           float _wrNoise = snTwoScale(vBoxWPos.xz, uNoiseSeed + 211.0, 0.22 * uPatternScale, 0.85 * uPatternScale, 0.45);
           float _wrTop = (uWetParams.y + uWetParams.z) + (_wrNoise - 0.5) * 0.28;
           float _wrMask = 1.0 - smoothstep(uWetParams.y - 0.15, _wrTop, vBoxWPos.y);
           roughnessFactor = mix(roughnessFactor, 0.22, _wrMask);
         }`
      );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       if (uDampStrength > 0.001) {
         vec3 _bdN = normalize(vBoxWNorm);
         float _bdVert = 1.0 - smoothstep(0.45, 0.85, abs(_bdN.y));
         float _bdH = abs(_bdN.x) > abs(_bdN.z) ? vBoxWPos.z : vBoxWPos.x;
         // R11: Irregular splash/moss height modulation blending stone bases organically into earth & gravel
         float _bdNoise = snTwoScale(vec2(_bdH * 1.15, vBoxWPos.y * 0.28), uNoiseSeed + 313.0, 0.18 * uPatternScale, 0.62 * uPatternScale, 0.46);
         float _bdSplash = snTwoScale(vec2(_bdH * 0.72 + 4.3, vBoxWPos.y * 0.45), uNoiseSeed + 577.0, 0.28, 0.95, 0.42);
         float _bdWeff = wbSat(uWeathering, 0.65);
         float _bdMask = clamp(smoothstep(0.40, 0.84, _bdNoise * 0.72 + _bdSplash * 0.36) * uDampStrength * _bdVert * _bdWeff, 0.0, 0.88);
         vec3 _bdTint = mix(vec3(0.84, 0.81, 0.75), vec3(0.76, 0.79, 0.69), smoothstep(0.55, 0.88, _bdSplash));
         diffuseColor.rgb *= mix(vec3(1.0), _bdTint, _bdMask);
       }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       if (uWoodAniso > 0.5) {
         vec3 _wdN = normalize(vBoxWNorm);
         float _wdTop = smoothstep(0.55, 0.92, _wdN.y);
         float _wdGr = snTwoScale(vBoxWPos.xz * vec2(1.0, 0.22), uNoiseSeed + 419.0, 0.35, 1.4, 0.45);
         vec3 _silver = vec3(0.46, 0.44, 0.39) * (0.88 + _wdGr * 0.24);
         diffuseColor.rgb = mix(diffuseColor.rgb, _silver, _wdTop * 0.34);
       }
       if (uPatinaMetal > 0.5) {
         vec3 _pmN = normalize(vBoxWNorm);
         float _pmCrev = 1.0 - smoothstep(0.05, 0.85, abs(_pmN.y));
         float _pmN2 = snTwoScale(vBoxWPos.xz + vec2(vBoxWPos.y * 1.4, -vBoxWPos.y * 1.1), uNoiseSeed + 503.0, 1.8, 5.6, 0.45);
         float _pmOx = smoothstep(0.48, 0.86, _pmN2) * (0.35 + 0.65 * _pmCrev);
         vec3 _verdigris = vec3(0.28, 0.44, 0.36);
         diffuseColor.rgb = mix(diffuseColor.rgb, _verdigris, _pmOx * 0.42);
       }`
    );

    if (useColDrums) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             float h1 = fract(sin(vColSeed * 127.1 + 1.3) * 43758.5453);
             float h2 = fract(sin(vColSeed * 311.7 + 5.7) * 43758.5453);
             float h3 = fract(sin(vColSeed * 74.7 + 9.1) * 43758.5453);
             float h4 = fract(sin(vColSeed * 213.3 + 3.9) * 43758.5453);
             float j1 = -1.0;
             float j2 = -1.0;
             float j3 = -1.0;
             float j4 = -1.0;
             if (vColSeed >= 0.18 && vColSeed < 0.50) {
               j1 = 0.28 + h1 * 0.14;
               j2 = 0.64 + h2 * 0.14;
             } else if (vColSeed >= 0.50 && vColSeed < 0.84) {
               j1 = 0.21 + h1 * 0.11;
               j2 = 0.46 + h2 * 0.13;
               j3 = 0.72 + h3 * 0.12;
             } else if (vColSeed >= 0.84) {
               j1 = 0.16 + h1 * 0.08;
               j2 = 0.35 + h2 * 0.10;
               j3 = 0.56 + h3 * 0.10;
               j4 = 0.76 + h4 * 0.10;
             }
             float drumIdx = 0.0;
             float minDist = 1.0;
             if (j1 > 0.0) { drumIdx += step(j1, vColLocalV); minDist = min(minDist, abs(vColLocalV - j1)); }
             if (j2 > 0.0) { drumIdx += step(j2, vColLocalV); minDist = min(minDist, abs(vColLocalV - j2)); }
             if (j3 > 0.0) { drumIdx += step(j3, vColLocalV); minDist = min(minDist, abs(vColLocalV - j3)); }
             if (j4 > 0.0) { drumIdx += step(j4, vColLocalV); minDist = min(minDist, abs(vColLocalV - j4)); }
             float drumHash = fract(sin((vColSeed * 91.7 + drumIdx * 17.3) * 12.9898) * 43758.5453);
             vec3 drumTint = mix(vec3(0.968, 0.964, 0.955), vec3(1.030, 1.022, 1.010), drumHash);
             vec2 dNCoord = vBoxWPos.xz + vec2(drumHash * 19.3, vBoxWPos.y * 0.8 + drumIdx * 7.1);
             float dPat = snTwoScale(dNCoord, uNoiseSeed + 107.0, 0.25 * uPatternScale, 1.15 * uPatternScale, 0.42);
             diffuseColor.rgb *= drumTint * (0.96 + dPat * 0.08);
             float jointMask = smoothstep(0.0, 0.0042, minDist);
             diffuseColor.rgb *= mix(0.76, 1.0, jointMask);
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _ch1 = fract(sin(vColSeed * 127.1 + 1.3) * 43758.5453);
             float _ch2 = fract(sin(vColSeed * 311.7 + 5.7) * 43758.5453);
             float _ch3 = fract(sin(vColSeed * 74.7 + 9.1) * 43758.5453);
             float _ch4 = fract(sin(vColSeed * 213.3 + 3.9) * 43758.5453);
             float _minD = 1.0;
             float _sD = 0.0;
             float _cj[4];
             _cj[0] = (vColSeed >= 0.18 && vColSeed < 0.50) ? (0.28 + _ch1 * 0.14) : (vColSeed >= 0.50 && vColSeed < 0.84) ? (0.21 + _ch1 * 0.11) : (vColSeed >= 0.84) ? (0.16 + _ch1 * 0.08) : -1.0;
             _cj[1] = (vColSeed >= 0.18 && vColSeed < 0.50) ? (0.64 + _ch2 * 0.14) : (vColSeed >= 0.50 && vColSeed < 0.84) ? (0.46 + _ch2 * 0.13) : (vColSeed >= 0.84) ? (0.35 + _ch2 * 0.10) : -1.0;
             _cj[2] = (vColSeed >= 0.50 && vColSeed < 0.84) ? (0.72 + _ch3 * 0.12) : (vColSeed >= 0.84) ? (0.56 + _ch3 * 0.10) : -1.0;
             _cj[3] = (vColSeed >= 0.84) ? (0.76 + _ch4 * 0.10) : -1.0;
             for (int _ji = 0; _ji < 4; _ji++) {
               if (_cj[_ji] > 0.0) {
                 float _dd = vColLocalV - _cj[_ji];
                 if (abs(_dd) < _minD) { _minD = abs(_dd); _sD = _dd; }
               }
             }
             if (_minD < 0.0085) {
               float _jSlope = (1.0 - _minD / 0.0085) * (_sD < 0.0 ? -0.45 : 0.45) * max(0.0, uNormalIntensity);
               vec3 _jUp = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
               normal = normalize(normal + _jUp * _jSlope);
             }
           }`
        );
    }

    if (useTri) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           {
             vec3 trW = abs(normalize(vBoxWNorm));
             trW /= max(trW.x + trW.y + trW.z, 0.001);
             ${fastShader ? `
             float _trFreq = 1.15 * max(0.4, uNoiseFreq);
             float trX = wbNoise(vBoxWPos.zy * _trFreq + vec2(uNoiseSeed * 0.013, 3.0));
             float trY = wbNoise(vBoxWPos.xz * _trFreq + vec2(uNoiseSeed * 0.019, 7.0));
             float trZ = wbNoise(vBoxWPos.xy * _trFreq + vec2(uNoiseSeed * 0.023, 11.0));
             float trVal = trX * trW.x + trY * trW.y + trZ * trW.z;
             float trStrata = sin(vBoxWPos.y * 4.5 + trVal * 3.2) * 0.5 + 0.5;
             float trFrac = 0.0;
             float rockDist = length(cameraPosition - vBoxWPos);
             if (rockDist < 34.0) {
               vec2 faultP = vBoxWPos.xz * 0.88 * max(0.4, uNoiseFreq)
                 + vec2(vBoxWPos.y * 0.19, -vBoxWPos.y * 0.24) + vec2(trX, trZ) * 0.35;
               vec2 _bv = lnVoronoi(faultP, uNoiseSeed + 151.0);
               float broken = smoothstep(0.32, 0.62, trVal * 0.55 + trY * 0.45);
               trFrac = clamp(
                 (1.0 - smoothstep(0.012, 0.075, _bv.x)) * broken
                   * (1.0 - smoothstep(14.0, 34.0, rockDist))
                   * clamp(uNoiseAmp, 0.4, 2.2) * 0.16,
                 0.0,
                 0.28
               );
             }
             ` : `
             float trX = lnFbm(vBoxWPos.zy * 1.10 * max(0.4, uNoiseFreq), uNoiseSeed + 3.0, 2, clamp(uNoisePersist, 0.25, 0.95));
             float trY = lnFbm(vBoxWPos.xz * 1.10 * max(0.4, uNoiseFreq), uNoiseSeed + 7.0, 2, clamp(uNoisePersist, 0.25, 0.95));
             float trZ = lnFbm(vBoxWPos.xy * 1.10 * max(0.4, uNoiseFreq), uNoiseSeed + 11.0, 2, clamp(uNoisePersist, 0.25, 0.95));
             float trVal = trX * trW.x + trY * trW.y + trZ * trW.z;
             float trStrata = sin(vBoxWPos.y * 4.5 + trVal * 3.2) * 0.5 + 0.5;
             float trFrac = 0.0;
             float rockDist = length(cameraPosition - vBoxWPos);
             if (rockDist < 65.0) {
               vec2 faultP = vBoxWPos.xz * 0.88 * max(0.4, uNoiseFreq)
                 + vec2(vBoxWPos.y * 0.19, -vBoxWPos.y * 0.24) + vec2(trX, trZ)*0.35;
               vec2 _bv = lnVoronoi(faultP, uNoiseSeed + 151.0);
               float broken = smoothstep(0.32, 0.62, trVal*0.55 + trY*0.45);
               trFrac = clamp(
                 (1.0 - smoothstep(0.012, 0.075, _bv.x)) * broken
                   * (1.0 - smoothstep(22.0, 62.0, rockDist))
                   * clamp(uNoiseAmp, 0.4, 2.2) * 0.16,
                 0.0,
                 0.28
               );
             }
             `}
             vec3 rDark = vec3(0.33, 0.35, 0.37);
             vec3 rLight = vec3(0.65, 0.67, 0.69);
             vec3 rMoss = vec3(0.28, 0.33, 0.25);
             vec3 rCol = mix(rDark, rLight, trVal * 0.72 + trStrata * 0.28) * (1.0 - trFrac);
             float lichen = smoothstep(0.55, 0.90, vBoxWNorm.y) * smoothstep(0.50, 0.75, trY);
             diffuseColor.rgb *= mix(rCol, rMoss, lichen * 0.42);
           }`
        )
        .replace(
          '#include <normal_fragment_maps>',
          fastShader ? `#include <normal_fragment_maps>
           {
             vec3 _trWN = normalize(vBoxWNorm);
             float _trDist = length(cameraPosition - vBoxWPos);
             if (_trDist < 48.0) {
               vec3 _trW = abs(_trWN);
               float _trFade = 1.0 - smoothstep(18.0, 48.0, _trDist);
               float _trEps = 0.07;
               vec2 _trP = (_trW.y >= _trW.x && _trW.y >= _trW.z)
                 ? vBoxWPos.xz
                 : ((_trW.x >= _trW.z) ? vBoxWPos.zy : vBoxWPos.xy);
               float _trH0 = wbRidged2(_trP * 1.45);
               float _trHA = wbRidged2((_trP + vec2(_trEps, 0.0)) * 1.45);
               float _trHB = wbRidged2((_trP + vec2(0.0, _trEps)) * 1.45);
               float _trInt = 1.65 * wbSat(uNormalIntensity, 0.68) * _trFade;
               vec3 _trGrad = (_trW.y >= _trW.x && _trW.y >= _trW.z)
                 ? vec3(_trH0 - _trHA, 0.0, _trH0 - _trHB)
                 : ((_trW.x >= _trW.z) ? vec3(0.0, _trH0 - _trHB, _trH0 - _trHA) : vec3(_trH0 - _trHA, _trH0 - _trHB, 0.0));
               vec3 _trNP = normalize(_trWN + _trGrad * (2.4 * _trInt));
               normal = normalize(mat3(viewMatrix) * _trNP);
             } else {
               normal = normalize(mat3(viewMatrix) * _trWN);
             }
           }` : `#include <normal_fragment_maps>
           {
             vec3 _trWN = normalize(vBoxWNorm);
             vec3 _trW = abs(_trWN);
             _trW /= max(_trW.x + _trW.y + _trW.z, 0.001);
             float _trEps = 0.07;
             float _trH0 = wbRidged2(vBoxWPos.xz * 1.45) * _trW.y + wbRidged2(vBoxWPos.zy * 1.45) * _trW.x + wbRidged2(vBoxWPos.xy * 1.45) * _trW.z;
             float _trHX = wbRidged2((vBoxWPos.xz + vec2(_trEps, 0.0)) * 1.45) * _trW.y + wbRidged2((vBoxWPos.xy + vec2(_trEps, 0.0)) * 1.45) * _trW.z + _trH0 * _trW.x;
             float _trHY = wbRidged2((vBoxWPos.zy + vec2(0.0, _trEps)) * 1.45) * _trW.x + wbRidged2((vBoxWPos.xy + vec2(0.0, _trEps)) * 1.45) * _trW.z + _trH0 * _trW.y;
             float _trHZ = wbRidged2((vBoxWPos.xz + vec2(0.0, _trEps)) * 1.45) * _trW.y + wbRidged2((vBoxWPos.zy + vec2(_trEps, 0.0)) * 1.45) * _trW.x + _trH0 * _trW.z;
             float _trInt = 1.65 * wbSat(uNormalIntensity, 0.68);
             float _trDBl = 1.35 * wbSat(uDetailBlend, 0.62);
             float _trDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
             vec3 _trGrad = vec3(_trH0 - _trHX, _trH0 - _trHY, _trH0 - _trHZ) * 2.4 * _trInt;
             vec3 _trNP = normalize(_trWN + _trGrad);
             ${dNorm ? `
             float _trDF = nmDetailDistanceFade(length(cameraPosition - vBoxWPos)) * _trDBl * _trInt;
             if (_trDF > 0.01) {
               vec2 _trDUv = (_trW.y > _trW.x && _trW.y > _trW.z ? vBoxWPos.xz : (_trW.x > _trW.z ? vBoxWPos.zy : vBoxWPos.xy)) / max(0.1, uDetailNormalTile) * _trDScl;
               vec3 _trDT = texture2D(uDetailNormalMap, _trDUv).xyz * 2.0 - 1.0;
               _trDT.xy = wbClampNxy(_trDT.xy * (uDetailNormalStrength * _trDF), 0.75);
               vec3 _trT; vec3 _trB;
               wbWorldBoxTbn(_trWN, _trT, _trB);
               vec3 _trBaseT = normalize(vec3(dot(_trNP, _trT), dot(_trNP, _trB), max(0.1, dot(_trNP, _trWN))));
               vec3 _trR = rnmBlend(_trBaseT, normalize(_trDT));
               _trNP = normalize(_trT * _trR.x + _trB * _trR.y + _trWN * _trR.z);
             }` : ''}
             normal = normalize(mat3(viewMatrix) * _trNP);
           }`
        );
    }

    if (stoneWear && fastShader) {
      // Lightweight balanced/low weathered stone pass (baked world + detail normal maps already carry micro-relief)
      const block = pAshlar ? '_aBH' : pFlag ? '_fSH' : pPoly ? '_pH' : '0.0';
      const bevel = pAshlar ? '_aBev' : pFlag ? '_fBev' : pPoly ? '_pBev' : '1.0';
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         {
           float wEff = wbSat(uWeathering, 0.62);
           float cEff = wbSat(uCrackStrength, 0.52);
           vec3 pos = vBoxWPos;
           vec3 swN = normalize(vBoxWNorm);
           float upFace = smoothstep(0.48, 0.92, swN.y);
           float vertFace = 1.0 - smoothstep(0.38, 0.80, abs(swN.y));
           float northFace = smoothstep(-0.30, 0.65, -swN.z);
           float seedOff = mod(uNoiseSeed, 997.0) * 0.17;
           float hWall = (abs(swN.x) > abs(swN.z)) ? pos.z : pos.x;
           float runoff = smoothstep(0.48, 0.86, wbNoise(vec2((hWall + seedOff) * 1.35, pos.y * 0.22)));
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.82, 0.78), clamp(runoff * vertFace * 0.22 * wEff, 0.0, 0.24));
           vec2 topCoord = pos.xz + seedOff + ${block} * vec2(7.3, 11.1);
           float mottle = wbNoise(topCoord * 0.42);
           float bleach = upFace * (1.0 - northFace * 0.65) * mottle;
           float patina = smoothstep(0.44, 0.82, 1.0 - mottle) * (0.45 + 0.55 * northFace);
           diffuseColor.rgb += vec3(0.015, 0.014, 0.011) * clamp(bleach * 0.15 * wEff, 0.0, 0.15);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.87, 0.86, 0.82), clamp(patina * 0.20 * wEff, 0.0, 0.22));
           roughnessFactor = clamp(roughnessFactor + wEff * 0.06 * patina, 0.14, 0.98);
           float _swCamD = length(cameraPosition - pos);
           // R13: Wider wear distance fade eliminating harsh abrupt repeat banding across theatre cavea
           float nearWear = 1.0 - smoothstep(10.0, 72.0, _swCamD);
           if (nearWear > 0.0 && wEff > 0.001) {
             vec2 p = vec2(hWall, pos.y + pos.z * 0.31) + seedOff + ${block} * vec2(13.2, 7.1);
             float crack = smoothstep(0.70, 0.94, wbRidged2(p * 0.92 + vec2(mottle * 0.35, -mottle * 0.25)));
             float chip = (1.0 - ${bevel}) * smoothstep(0.55, 0.88, mottle);
             float loss = clamp(wEff * nearWear * (0.46 * crack * cEff + 0.22 * chip), 0.0, 0.58);
             vec3 crevice = diffuseColor.rgb * 0.35 + vec3(0.030, 0.027, 0.024);
             diffuseColor.rgb = mix(diffuseColor.rgb, crevice, loss);
             roughnessFactor = mix(roughnessFactor, 0.96, clamp(loss * 1.3, 0.0, 0.88));
           }
         }`
      );
    } else if (stoneWear) {
      // Offset the fracture pattern at masonry joints. Continuous world coordinates
      // keep curved seats and repeated column instances independent of UV seams.
      const block = pAshlar ? '_aBH' : pFlag ? '_fSH' : pPoly ? '_pH' : '0.0';
      const bevel = pAshlar ? '_aBev' : pFlag ? '_fBev' : pPoly ? '_pBev' : '1.0';
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           {
             float _swDist = length(cameraPosition - vBoxWPos);
             float _swFade = 1.0 - smoothstep(18.0, 95.0, _swDist);
             float _swToolFade = 1.0 - smoothstep(6.0, 32.0, _swDist);
             float _swWEff = wbSat(uWeathering, 0.62);
             if (_swFade > 0.001 && _swWEff > 0.001) {
               vec3 _swNW = normalize(vBoxWNorm);
               vec3 _swAx = abs(_swNW.y) > 0.65 ? vec3(1.0, 0.0, 0.0) : (abs(_swNW.x) > abs(_swNW.z) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));
               vec3 _swBy = normalize(cross(_swNW, _swAx));
               _swAx = normalize(cross(_swBy, _swNW));
               vec2 _swUv = vec2(dot(vBoxWPos, _swAx), dot(vBoxWPos, _swBy)) + mod(uNoiseSeed, 997.0) * 0.17;
               float _s0 = smoothstep(0.68, 0.93, wbRidged2(_swUv * 0.85)) * 0.72
                         + smoothstep(0.72, 0.94, wbRidged2(_swUv * 2.4 + vec2(3.1, -5.7))) * 0.48
                         + (wbFbm(_swUv * 6.5) - 0.5) * 0.30;
               float _sx = smoothstep(0.68, 0.93, wbRidged2((_swUv + vec2(0.018, 0.0)) * 0.85)) * 0.72
                         + smoothstep(0.72, 0.94, wbRidged2((_swUv + vec2(0.018, 0.0)) * 2.4 + vec2(3.1, -5.7))) * 0.48
                         + (wbFbm((_swUv + vec2(0.018, 0.0)) * 6.5) - 0.5) * 0.30;
               float _sy = smoothstep(0.68, 0.93, wbRidged2((_swUv + vec2(0.0, 0.018)) * 0.85)) * 0.72
                         + smoothstep(0.72, 0.94, wbRidged2((_swUv + vec2(0.0, 0.018)) * 2.4 + vec2(3.1, -5.7))) * 0.48
                         + (wbFbm((_swUv + vec2(0.0, 0.018)) * 6.5) - 0.5) * 0.30;
               vec2 _sg = clamp(vec2(_s0 - _sx, _s0 - _sy) * 20.0, vec2(-1.35), vec2(1.35));
               if (_swToolFade > 0.001) {
                 float _chAng = (wbHash(floor(_swUv * 0.75)) - 0.5) * 0.7 + 0.62;
                 vec2 _chDir = vec2(cos(_chAng), sin(_chAng));
                 float _chWob = wbNoise(_swUv * 12.0) * 1.9;
                 float _ch0 = sin(dot(_swUv, _chDir) * 92.0 + _chWob) * 0.045
                            + smoothstep(0.68, 0.94, wbNoise(_swUv * 29.0 + vec2(4.7, -8.3))) * 0.12;
                 float _chx = sin(dot(_swUv + vec2(0.006, 0.0), _chDir) * 92.0 + _chWob) * 0.045
                            + smoothstep(0.68, 0.94, wbNoise((_swUv + vec2(0.006, 0.0)) * 29.0 + vec2(4.7, -8.3))) * 0.12;
                 float _chy = sin(dot(_swUv + vec2(0.0, 0.006), _chDir) * 92.0 + _chWob) * 0.045
                            + smoothstep(0.68, 0.94, wbNoise((_swUv + vec2(0.0, 0.006)) * 29.0 + vec2(4.7, -8.3))) * 0.12;
                 _sg += clamp(vec2(_ch0 - _chx, _ch0 - _chy) * 6.5, vec2(-0.85), vec2(0.85)) * (_swToolFade * 0.18);
               }
               vec3 _swGradW = _swAx * _sg.x + _swBy * _sg.y;
               vec3 _swGradV = mat3(viewMatrix) * _swGradW;
               normal = normalize(normal + _swGradV * (_swFade * _swWEff * 0.64 * clamp(uNormalIntensity, 0.4, 2.2)));
             }
           }`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
           {
             float wEff = wbSat(uWeathering, 0.62);
             float cEff = wbSat(uCrackStrength, 0.52);
             vec3 pos = vBoxWPos;
             vec3 swN = normalize(vBoxWNorm);
             float upFace = smoothstep(0.48, 0.92, swN.y);
             float vertFace = 1.0 - smoothstep(0.38, 0.80, abs(swN.y));
             float northFace = smoothstep(-0.30, 0.65, -swN.z);
             float seedOff = mod(uNoiseSeed, 997.0) * 0.17;

             // Gravity-driven vertical rain-runoff streaks on vertical masonry
             float hWall = (abs(swN.x) > abs(swN.z)) ? pos.z : pos.x;
             float hWarp = (wbNoise(vec2(hWall * 0.45 + seedOff, pos.y * 0.25)) - 0.5) * 0.35;
             float hW = hWall + hWarp + seedOff;
             float runoff = smoothstep(0.48, 0.86, wbNoise(vec2(hW * 1.35, pos.y * 0.22)) * 0.65 + wbNoise(vec2(hW * 3.4, pos.y * 0.55)) * 0.35);
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.82, 0.78), clamp(runoff * vertFace * 0.24 * wEff, 0.0, 0.26));

             // Sun-bleaching on exposed upper/south surfaces vs cool calcareous patina & sparse Aegean lichen
             vec2 topCoord = pos.xz + seedOff + ${block} * vec2(7.3, 11.1);
             float mottle = wbFbm(topCoord * 0.42);
             float contact = smoothstep(0.38, 0.80, mottle) * upFace;
             float bleach = upFace * (1.0 - northFace * 0.65) * smoothstep(0.35, 0.78, wbNoise(topCoord * 0.28 + 3.7));
             float patina = smoothstep(0.44, 0.82, 1.0 - mottle) * (0.45 + 0.55 * northFace);
             float lichen = smoothstep(0.72, 0.92, wbFbm(topCoord * 0.62 + vec2(19.2, -13.4))) * (0.35 + 0.65 * northFace);

             diffuseColor.rgb += vec3(0.016, 0.015, 0.012) * clamp(bleach * 0.16 * wEff, 0.0, 0.16);
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.87, 0.86, 0.82), clamp(patina * 0.20 * wEff, 0.0, 0.22));
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.81, 0.70), clamp(lichen * 0.14 * wEff, 0.0, 0.16));
             roughnessFactor = clamp(roughnessFactor + wEff * (0.09 * patina - 0.055 * contact), 0.14, 0.98);

             // Distance-faded branched stone fractures, hairline cracks, spalled pale chips & mason's hammer marks
             float _swCamD = length(cameraPosition - pos);
             float nearWear = 1.0 - smoothstep(24.0, 115.0, _swCamD);
             float _swToolFade = 1.0 - smoothstep(6.0, 32.0, _swCamD);
             if (nearWear > 0.0 && wEff > 0.001) {
               vec2 p = vec2(hWall, pos.y + pos.z * 0.31) + seedOff + ${block} * vec2(13.2, 7.1);
               float fleck = wbNoise(p * 22.0);
               float macroCrack = smoothstep(0.68, 0.93, wbRidged2(p * 0.88 + vec2(mottle * 0.42, -mottle * 0.30)));
               float hairCrack = smoothstep(0.72, 0.94, wbRidged2(p * 2.35 + vec2(3.1, -5.7)));
               float crack = clamp(macroCrack * 0.90 + hairCrack * 0.60, 0.0, 1.0);
               float chip = (1.0 - ${bevel}) * smoothstep(0.52, 0.86, fleck);
               float spall = smoothstep(0.74, 0.93, wbFbm(p * 3.1 + vec2(7.4, -2.9))) * (1.0 - crack * 0.65);
               float pits = smoothstep(0.76, 0.95, fleck) * patina;
               float hammerPit = smoothstep(0.68, 0.94, wbNoise(p * 29.0 + vec2(4.7, -8.3))) * _swToolFade;
               float loss = clamp(wEff * nearWear * (0.54 * crack * cEff + 0.25 * chip + 0.14 * pits + 0.025 * hammerPit), 0.0, 0.66);
               vec3 crevice = diffuseColor.rgb * 0.33 + vec3(0.032, 0.029, 0.026);
               diffuseColor.rgb = mix(diffuseColor.rgb, crevice, loss);
               diffuseColor.rgb += vec3(0.062, 0.059, 0.053) * clamp(spall * nearWear * wEff * 0.45, 0.0, 0.075);
               roughnessFactor = mix(roughnessFactor, 0.97, clamp(loss * 1.4 + spall * 0.35, 0.0, 0.92));
             }
           }`
        );
    }

    if (damp?.heightTex) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
         {
           vec2 _gUv = (vBoxWPos.xz - uGroundHeightBounds.xz) / (uGroundHeightBounds.yw - uGroundHeightBounds.xz);
           if (_gUv.x > 0.002 && _gUv.x < 0.998 && _gUv.y > 0.002 && _gUv.y < 0.998) {
             float _gH = texture2D(uGroundHeightTex, _gUv).r;
             float _agl = vBoxWPos.y - _gH;
             float _vMask = 1.0 - smoothstep(0.45, 0.82, abs(normalize(vBoxWNorm).y));
             float _nG = ${fastShader ? '(wbNoise(vBoxWPos.xz * 0.95 + vec2(vBoxWPos.y * 0.4, 0.0)) - 0.5) * 0.36' : '(wbFbm(vBoxWPos.xz * 0.85 + vec2(vBoxWPos.y * 0.4, 0.0)) - 0.5) * 0.34 + (wbNoise(vBoxWPos.xz * 3.2) - 0.5) * 0.14'};
             float _aoMask = (1.0 - smoothstep(-0.08, 0.46, _agl + _nG * 0.45)) * _vMask;
             diffuseColor.rgb *= mix(1.0, 0.48, _aoMask * clamp(uDampStrength * 2.4, 0.42, 0.92));
             float _soilMask = (1.0 - smoothstep(-0.05, 0.58, _agl + _nG * 0.85)) * _vMask;
             vec3 _soilCol = mix(vec3(0.26, 0.22, 0.17), vec3(0.22, 0.20, 0.15), smoothstep(1.8, 7.5, _gH));
             diffuseColor.rgb = mix(diffuseColor.rgb, _soilCol, _soilMask * clamp(uDampStrength * 2.4, 0.36, 0.68));
             // Patchy olive-green moss & weed creep climbing undisturbed wall bases out of the grass verge
             float _mossNoise = wbNoise(vBoxWPos.xz * 0.95 + vec2(vBoxWPos.y * 1.4, -vBoxWPos.y * 0.9)) * 0.60
                              + wbNoise(vBoxWPos.xz * 2.85 + vec2(-5.2, 3.7)) * 0.40;
             float _mossMask = (1.0 - smoothstep(-0.05, 0.78, _agl + (_mossNoise - 0.5) * 0.62)) * smoothstep(0.32, 0.74, _mossNoise) * _vMask;
             diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.19, 0.095), clamp(_mossMask * 0.68, 0.0, 0.64));
             roughnessFactor = mix(roughnessFactor, 0.97, clamp(max(_soilMask * 0.85, _mossMask * 0.9), 0.0, 0.9));
           }
         }`
      );
    }

    // UV-mapped enhanced materials with detail normal (columns, bronze hardware, linen canopy)
    if (dNorm && !hasProcSurface && !useWBox && !useLocalWood && !useTri) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         {
           float _uvInt = 1.65 * wbSat(uNormalIntensity, 0.68);
           float _uvDBl = 1.35 * wbSat(uDetailBlend, 0.62);
           float _uvDScl = mix(0.65, 2.40, wbSat(uDetailScale, 0.45));
           float _uvDF = nmDetailDistanceFade(length(cameraPosition - vBoxWPos)) * _uvDBl * _uvInt;
           if (_uvDF > 0.01) {
             vec3 _uvWN = normalize(vBoxWNorm);
             vec3 _uvT; vec3 _uvB;
             wbWorldBoxTbn(_uvWN, _uvT, _uvB);
             vec2 _uvDC = (_uvWN.y > 0.65 || _uvWN.y < -0.65 ? vBoxWPos.xz : (abs(_uvWN.x) > abs(_uvWN.z) ? vBoxWPos.zy : vBoxWPos.xy)) / max(0.1, uDetailNormalTile) * _uvDScl;
             vec3 _uvDT = texture2D(uDetailNormalMap, _uvDC).xyz * 2.0 - 1.0;
             _uvDT.xy = wbClampNxy(_uvDT.xy * (uDetailNormalStrength * _uvDF), 0.75);
             vec3 _uvR = rnmBlend(vec3(0.0, 0.0, 1.0), normalize(_uvDT));
             vec3 _uvDP = normalize(_uvT * _uvR.x + _uvB * _uvR.y + _uvWN * _uvR.z);
             vec3 _uvV = normalize(mat3(viewMatrix) * _uvDP);
             normal = normalize(normal + (_uvV - normalize(mat3(viewMatrix) * _uvWN)) * 0.9);
           }
         }`
      );
    }

    {
      let lightingBlock = `#include <lights_fragment_end>\n{\n  vec3 _enhSunDir = normalize(uEnhSunDir);\n  vec3 _enhViewW = normalize(cameraPosition - vBoxWPos);\n  vec3 _enhNW = normalize(vBoxWNorm);\n`;
      lightingBlock += `  if (uSssStrength > 0.001) {\n`;
      lightingBlock += `    float _sssDistFade = 1.0 - smoothstep(80.0, 220.0, length(cameraPosition - vBoxWPos));\n`;
      lightingBlock += `    float _sssBack = pow(clamp(dot(_enhViewW, -_enhSunDir), 0.0, 1.0), 3.0);\n`;
      lightingBlock += `    float _sssWrap = clamp((dot(_enhNW, _enhSunDir) + 0.45) / 1.45, 0.0, 1.0) * (1.0 - max(dot(_enhNW, _enhSunDir), 0.0));\n`;
      lightingBlock += `    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSssColor * (_sssBack * 0.78 + _sssWrap * 0.28) * uSssStrength * _sssDistFade;\n`;
      lightingBlock += `  }\n`;
      lightingBlock += `  if (uRimStrength > 0.001) {\n`;
      lightingBlock += `    float _rimAmt = pow(1.0 - clamp(dot(normalize(normal), normalize(geometryViewDir)), 0.0, 1.0), uRimPower);\n`;
      lightingBlock += `    reflectedLight.indirectSpecular += uRimColor * _rimAmt * uRimStrength;\n`;
      lightingBlock += `  }\n`;
      lightingBlock += `  float _enhDirLum = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722));\n`;
      lightingBlock += `  float _giSunAtten = mix(1.0, 0.42, smoothstep(0.18, 0.72, _enhDirLum));\n`;
      if (useGiVolume) {
        lightingBlock += `
  // === PHYSICALLY PLAUSIBLE MULTI-BOUNCE GLOBAL ILLUMINATION (2-bounce volumes + analytic fallback) ===
  vec3 _giP = vBoxWPos + _enhNW * 0.38;
  float _giSeaW = (1.0 - smoothstep(0.5, 10.0, _giP.y)) * smoothstep(-0.5, 0.8, _giP.y);
  vec3 _giUpRad = uGiSunBounceCol * 0.34 + uGiSeaBounceCol * (_giSeaW * 0.22);
  vec3 _giSideRad = uGiSkyBounceCol * 0.16 + uGiSunBounceCol * 0.14;
  float _giSkyVis = 1.0;
  float _giAo = 1.0;
  if (uGiUseVolume > 0.5) {
    vec3 _cL = giWorldToCivicLocal(_giP);
    vec3 _cUvw = (_cL - vec3(-28.0, 4.2, -88.0)) / vec3(94.0, 9.6, 140.0);
    float _cW = giBoxFade(_cUvw);
    if (_cW > 0.005) {
      vec4 _cUp = texture(uGiCivicUp, clamp(_cUvw, 0.001, 0.999));
      vec4 _cSd = texture(uGiCivicSide, clamp(_cUvw, 0.001, 0.999));
      _giUpRad = mix(_giUpRad, _cUp.rgb * 2.5, _cW);
      _giSideRad = mix(_giSideRad, _cSd.rgb * 2.5, _cW);
      _giSkyVis = mix(_giSkyVis, _cUp.a, _cW);
      _giAo = mix(_giAo, _cSd.a, _cW);
    } else if (_giP.z > 460.0) {
      vec3 _vL = giWorldToVillaLocal(_giP);
      vec3 _vUvw = (_vL - vec3(-13.0, 23.3, -14.0)) / vec3(25.0, 7.2, 32.0);
      float _vW = giBoxFade(_vUvw);
      if (_vW > 0.005) {
        vec4 _vUp = texture(uGiVillaUp, clamp(_vUvw, 0.001, 0.999));
        vec4 _vSd = texture(uGiVillaSide, clamp(_vUvw, 0.001, 0.999));
        _giUpRad = mix(_giUpRad, _vUp.rgb * 2.5, _vW);
        _giSideRad = mix(_giSideRad, _vSd.rgb * 2.5, _vW);
        _giSkyVis = mix(_giSkyVis, _vUp.a, _vW);
        _giAo = mix(_giAo, _vSd.a, _vW);
      }
    }
  }
  // Energy conservation: occlude open-sky IBL inside stoas/rooms before adding bounced radiance
  float _iblVis = mix(0.28, 1.0, _giSkyVis);
  reflectedLight.indirectDiffuse *= mix(1.0, _iblVis, uGiEnabled);
  reflectedLight.indirectSpecular *= mix(1.0, mix(0.36, 1.0, _giSkyVis), uGiEnabled);

  float _wDown = smoothstep(0.35, -0.75, _enhNW.y);
  float _wUp = smoothstep(-0.25, 0.85, _enhNW.y);
  float _wSide = clamp(1.0 - abs(_enhNW.y), 0.0, 1.0);
  vec3 _giBounce = _giUpRad * (_wDown * 0.95 + _wSide * 0.54 + _wUp * 0.14)
                 + _giSideRad * (_wSide * 0.45 + _wUp * 0.56 + _wDown * 0.18);

  reflectedLight.indirectDiffuse += diffuseColor.rgb * _giBounce * (0.50 + 0.50 * _giAo) * uGiIntensity * uGiEnabled * 0.58 * _giSunAtten;
`;
      } else {
        lightingBlock += `
  // Fast zero-sampler3D analytic bounce GI for exterior, foliage, rock & generic house materials
  vec3 _giP = vBoxWPos;
  float _giSeaW = (1.0 - smoothstep(0.5, 10.0, _giP.y)) * smoothstep(-0.5, 0.8, _giP.y);
  float _wDown = smoothstep(0.35, -0.75, _enhNW.y);
  float _wSide = clamp(1.0 - abs(_enhNW.y), 0.0, 1.0);
  vec3 _giBounce = (uGiSunBounceCol * 0.28 + uGiSeaBounceCol * (_giSeaW * 0.20)) * (_wDown * 0.85 + _wSide * 0.48 + 0.12)
                 + uGiSkyBounceCol * (_wSide * 0.18 + 0.06);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * _giBounce * uGiIntensity * uGiEnabled * 0.58 * _giSunAtten;
`;
      }
      if (useFirelight) {
        lightingBlock += `
  // Realistic 4-brazier firelight illumination (diffuse + soft Blinn-Phong specular; bowl-shadowed underneath!)
  if (uGiBrazierStrength > 0.01) {
    vec3 _fireDiff = vec3(0.0);
    vec3 _fireSpec = vec3(0.0);
    vec3 _fViewDir = normalize(cameraPosition - vBoxWPos);
    for (int _bi = 0; _bi < 4; _bi++) {
      vec4 _bp = uGiBrazierPos[_bi];
      if (_bp.w <= 0.001) continue;
      vec3 _bVec = _bp.xyz - vBoxWPos;
      float _bDistSq = dot(_bVec, _bVec);
      if (_bDistSq < 156.25) {
        float _bDist = sqrt(max(_bDistSq, 0.04));
        vec3 _bDir = _bVec / _bDist;
        float _bWin = clamp(1.0 - _bDist / 12.5, 0.0, 1.0);
        float _bAtt = (_bWin * _bWin) / (0.55 + 0.16 * _bDistSq);
        // Normal wrap softly illuminates fluted columns, ashlar stone, coffers & nearby paving
        float _bNdot = max(0.0, dot(_enhNW, _bDir) * 0.85 + 0.15);
        // Bronze basin shadow mask suppresses light directly underneath the opaque bowl
        float _bowlVis = smoothstep(-0.68, -0.14, -_bDir.y);
        // Subtle amber-gold core -> deep ember orange outer falloff hue shift
        vec3 _fCol = mix(vec3(1.0, 0.34, 0.06), vec3(1.0, 0.64, 0.24), clamp(_bWin * 1.15, 0.0, 1.0));
        float _fEnergy = _bAtt * _bNdot * _bowlVis * _bp.w;
        _fireDiff += _fCol * _fEnergy;
        vec3 _fHalf = normalize(_bDir + _fViewDir);
        _fireSpec += _fCol * (pow(max(dot(_enhNW, _fHalf), 0.0), 22.0) * _bAtt * _bowlVis * _bp.w * 0.26);
      }
    }
    reflectedLight.indirectDiffuse += diffuseColor.rgb * _fireDiff * (1.55 * uGiBrazierStrength);
    reflectedLight.indirectSpecular += _fireSpec * uGiBrazierStrength;
  }
`;
      }
      lightingBlock += `
  // Subtle shade contrast: separate upward horizontal treads/ledges from darker vertical risers & crevices
  {
    float _inShade = 1.0 - smoothstep(0.04, 0.32, _enhDirLum);
    vec3 _shNW = normalize(vec3(
      dot(viewMatrix[0].xyz, normal),
      dot(viewMatrix[1].xyz, normal),
      dot(viewMatrix[2].xyz, normal)
    ));
    float _skyFace = smoothstep(-0.20, 0.85, _shNW.y);
    vec3 _shTint = mix(vec3(1.03, 0.97, 0.91), vec3(0.95, 0.99, 1.06), _skyFace);
    float _shLift = mix(0.76, 1.24, _skyFace);
    float _microRel = clamp(dot(_shNW, normalize(_enhNW + vec3(0.0, 0.45, 0.0) - _enhSunDir * 0.25)), 0.0, 1.0);
    float _shMod = mix(1.0, _shLift * (0.78 + 0.34 * _microRel), _inShade * 0.82);
    reflectedLight.indirectDiffuse *= mix(vec3(1.0), _shTint, _inShade * 0.65) * _shMod;
  }
  // Subtle optical backlit atmospheric rim-wrap softening silhouettes against bright sky
  float _lwBack = pow(clamp(dot(-_enhViewW, normalize(uAtmoSunDir)), 0.0, 1.0), 2.4);
  float _lwEdge = pow(1.0 - abs(dot(_enhNW, _enhViewW)), 2.5);
  float _lwDistW = smoothstep(14.0, 90.0, length(cameraPosition - vBoxWPos)) * (1.0 - smoothstep(0.25, 0.75, _enhDirLum) * 0.70);
  float _lwKind = uSssStrength > 0.05 ? 1.55 : 0.65;
  reflectedLight.indirectDiffuse += mix(uAtmoValleyColor, uAtmoFogSunColor, _lwBack) * (_lwEdge * (0.045 + 0.12 * _lwBack) * _lwDistW * uAtmoLightWrap * _lwKind);
}\n`;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <lights_fragment_begin>',
          `{
  vec3 _saaDx = dFdx(normal);
  vec3 _saaDy = dFdy(normal);
  float _saaVar = clamp(max(dot(_saaDx, _saaDx), dot(_saaDy, _saaDy)), 0.0, 0.35);
  float _saaDist = smoothstep(22.0, 130.0, length(cameraPosition - vBoxWPos));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + _saaVar * 0.36) + _saaDist * 0.08, 0.18, 0.98);
}
#include <lights_fragment_begin>`
        )
        .replace('#include <lights_fragment_end>', lightingBlock)
        .replace('#include <fog_fragment>', buildAtmoFogFragmentChunk('vBoxWPos'));
    }
  };
  // Structural cache key collapses ~32 per-material shaders into ~9 shared compiled WebGL programs!
  const structKey = [
    pAshlar ? (pAshlar.useMeshUv ? 'ashUV' : 'ashW') : pFlag ? 'flag' : pPoly ? 'poly' : useLocalWood ? 'lw' : useWBox ? (useAlignedWBox ? 'wbA' : 'wb') : useTri ? 'tri' : 'uv',
    normalMap ? 'nm' : '',
    dNorm ? 'dn' : '',
    useColDrums ? 'dr' : '',
    stoneWear ? 'wear' : '',
    damp?.heightTex ? 'dm' : '',
    useGiVolume ? 'gi3' : 'gi0',
    useFirelight ? 'fl1' : 'fl0',
  ].filter(Boolean).join('-');
  mat.customProgramCacheKey = () => `iasos-enh-v18-${fastShader ? 'f' : 'h'}-${structKey}`;
  return mat;
}

/** Lightweight shared aerial-perspective hook for simpler un-enhanced materials (trunks, hill/distant crowns, domestic plaster, recesses, glass, grilles). */
export function enhanceAtmosphereOnly<T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    bindAtmosphereUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAtmoWPos;`)
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vec4 _atWp = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           _atWp = instanceMatrix * _atWp;
         #endif
         vAtmoWPos = (modelMatrix * _atWp).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAtmoWPos;\n${GLSL_ATMO_UNIFORMS}`)
      .replace('#include <fog_fragment>', buildAtmoFogFragmentChunk('vAtmoWPos'));
  };
  mat.customProgramCacheKey = () => 'iasos-atmo-only-v1';
  return mat;
}

function defaultBakeOpts(seed: number, size: number, aniso = 8): MultilayerBakeOpts {
  return {
    seed,
    size,
    aniso,
    patternDensity: DEFAULT_TEXTURE_PARAMS.patternDensity,
    contrast: DEFAULT_TEXTURE_PARAMS.contrast,
    colorVariation: DEFAULT_TEXTURE_PARAMS.variation,
    surfaceDetail: DEFAULT_TEXTURE_PARAMS.surfaceDetail,
    weathering: DEFAULT_TEXTURE_PARAMS.weathering,
  };
}

/** Hand-chiseled irregular Carian ashlar limestone (delegates to 3-scale multilayerTextures.ts). */
export function createAshlarKit(seed: number, baseHex: string, jointHex: string, courses = 6, size = 1024) {
  return bakeCarianAshlarLimestone(defaultBakeOpts(seed, size), baseHex, jointHex, courses);
}

/** 1024×1024 sunlit Roman pale-grey & buff-cream limestone flagstone street paving + normal map. */
export function createRomanFlagstoneKit(seed: number, size = 1024) {
  const rand = createSeededRandom(seed);
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);

  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  const rows = 5;
  const rh = size / rows;
  const scale = size / 512;
  const palette = [
    new THREE.Color('#cfc7b8'),
    new THREE.Color('#c2b7a3'),
    new THREE.Color('#d6cec0'),
    new THREE.Color('#b8ae9a'),
    new THREE.Color('#cbc2b2'),
  ];
  const seamCol = new THREE.Color('#7f7460');

  const splitsList: number[][] = [];
  const colList: THREE.Color[][] = [];
  for (let r = 0; r < rows; r++) {
    const sp: number[] = [0];
    const cl: THREE.Color[] = [];
    let x = 0;
    while (x < size - 64 * scale) {
      x += (82 + rand() * 78) * scale;
      if (x < size - 48 * scale) sp.push(Math.round(x));
      cl.push(palette[Math.floor(rand() * palette.length)]);
    }
    sp.push(size);
    cl.push(palette[Math.floor(rand() * palette.length)]);
    splitsList.push(sp);
    colList.push(cl);
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rIdx = Math.min(rows - 1, Math.floor(y / rh));
    const ly = y - rIdx * rh;
    const sp = splitsList[rIdx];
    const cl = colList[rIdx];

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warpX = (fbmTile(u, v, 8, seed + 11, 2) - 0.5) * 9.0 * scale;
      const wx = ((x + warpX) % size + size) % size;

      let bIdx = 0;
      while (bIdx < sp.length - 2 && wx >= sp[bIdx + 1]) bIdx++;
      const lx = Math.min(wx - sp[bIdx], sp[bIdx + 1] - wx);
      const vy = Math.min(ly, rh - ly);
      const edge = Math.min(lx, vy);

      const grain = fbmTile(u, v, 12, seed + 33, 4);
      const dust = fbmTile(u, v, 4, seed + 61, 3);
      const idx = (y * size + x) * 4;

      if (edge < 3.6 * scale) {
        const d = 0.80 + grain * 0.22;
        imgA.data[idx] = Math.min(255, Math.round(seamCol.r * 255 * d));
        imgA.data[idx + 1] = Math.min(255, Math.round(seamCol.g * 255 * d));
        imgA.data[idx + 2] = Math.min(255, Math.round(seamCol.b * 255 * d));
        imgA.data[idx + 3] = 255;
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = 248;
        imgR.data[idx + 3] = 255;
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = 22;
        imgH.data[idx + 3] = 255;
      } else {
        const c = cl[bIdx] ?? palette[0];
        const bevel = Math.min(1, (edge - 3.6 * scale) / (7.0 * scale));
        const lum = (0.88 + grain * 0.20 + (dust - 0.5) * 0.12) * (0.82 + 0.18 * bevel);
        imgA.data[idx] = Math.min(255, Math.max(0, Math.round(c.r * 255 * lum)));
        imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(c.g * 255 * lum)));
        imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(c.b * 255 * lum)));
        imgA.data[idx + 3] = 255;
        const rv = Math.round(140 + (1 - bevel) * 74 + (0.5 - grain) * 40);
        imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(245, Math.max(105, rv));
        imgR.data[idx + 3] = 255;
        const hv = Math.min(255, Math.max(40, Math.round(115 + bevel * 105 + (grain - 0.5) * 34)));
        imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = hv;
        imgH.data[idx + 3] = 255;
      }
    }
  }

  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.8), false, 1, 1),
  };
}

/** 1024×1024 honed ivory-cream Carian travertine/marble + Sobel normal map. */
export function createHonedTravertineKit(seed: number, size = 1024) {
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);
  const base = new THREE.Color('#e4dccb');
  const hStep = size / 4;
  const vStep = size / 2;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const isHJoint = y % hStep < 2;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const offset = Math.floor(y / hStep) % 2 === 1 ? vStep / 2 : 0;
      const isVJoint = (x + offset) % vStep < 2;
      const bed = fbmTile(u * 0.6, v * 4.0, 6, seed, 4);
      const pore = fbmTile(u * 2.0, v * 6.0, 12, seed + 19, 3);
      const fine = tileNoise(u * 32, v * 32, 32, seed + 47);

      const idx = (y * size + x) * 4;
      const poreDark = pore < 0.24 ? 0.89 : 1.0;
      const isJ = isHJoint || isVJoint;
      const jDark = isJ ? 0.80 : 1.0;
      const lum = (0.91 + (bed - 0.5) * 0.14 + (fine - 0.5) * 0.06) * poreDark * jDark;
      imgA.data[idx] = Math.min(255, Math.max(0, Math.round(base.r * 255 * lum)));
      imgA.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base.g * 255 * lum)));
      imgA.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base.b * 255 * lum)));
      imgA.data[idx + 3] = 255;

      const rv = Math.round(145 + (pore < 0.24 ? 64 : 0) + (0.5 - bed) * 44);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(230, Math.max(120, rv));
      imgR.data[idx + 3] = 255;

      const hv = isJ ? 50 : Math.round(190 + (bed - 0.5) * 28 - (pore < 0.24 ? 50 : 0));
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.max(20, Math.min(255, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1),
  };
}

/** Staggered Proconnesos marble flagstones (delegates to 3-scale multilayerTextures.ts). */
export function createMarblePavingKit(seed: number, size = 1024) {
  return bakeProconnesosMarblePaving(defaultBakeOpts(seed, size));
}

/** Kiln-fired imbrex & tegula terracotta roof tiles with ZERO dark shadows painted in albedo. */
export function createTerracottaKit(seed: number, repeatX = 6, repeatY = 2, size = 1024) {
  return bakeFiredTerracottaClay(defaultBakeOpts(seed, size), true, repeatX, repeatY);
}

function createOliveSprigTexture(
  params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS,
  size = 512
): THREE.CanvasTexture {
  const s = size / 512;
  const rand = createSeededRandom(444 + Math.round(params.seed) % 97);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const upperColors = ['#586b4c', '#687b59', '#758866']; // sunlit Mediterranean olive upper leaves
  const silverColors = ['#93a188', '#a3b098', '#86957c']; // silvery-sage leaf undersides
  const drawLeaf = (lx: number, ly: number, ang: number, len: number, wid: number, isSilver: boolean) => {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(ang);
    ctx.fillStyle = isSilver
      ? silverColors[Math.floor(rand() * silverColors.length)]
      : upperColors[Math.floor(rand() * upperColors.length)];
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
    ctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawShoot = (sx: number, sy: number, baseAng: number, len: number, wid: number, depth: number) => {
    const steps = depth === 0 ? 11 : 7;
    let cx = sx;
    let cy = sy;
    let ang = baseAng;
    const stepLen = len / steps;

    for (let i = 0; i < steps; i++) {
      const nx = cx + Math.cos(ang) * stepLen;
      const ny = cy + Math.sin(ang) * stepLen;
      ctx.strokeStyle = depth === 0 ? '#8a8272' : '#968d7c';
      ctx.lineWidth = Math.max(1.2, wid * (1 - i / (steps * 1.25)));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      // Opposite pairs of narrow lanceolate olive leaves (4.5:1 ratio)
      if (i >= 1) {
        const lLen = (26 + rand() * 17) * s * (depth === 0 ? 1.0 : 0.85);
        const lWid = lLen * (0.19 + rand() * 0.05);
        const spread = 0.62 + rand() * 0.34;
        drawLeaf(cx, cy, ang - spread, lLen, lWid, rand() < 0.40);
        drawLeaf(cx, cy, ang + spread, lLen, lWid, rand() < 0.40);
        if (depth === 0 && i < steps - 1 && rand() > 0.35) {
          drawLeaf(cx, cy, ang + (rand() - 0.5) * 0.7, lLen * 0.92, lWid * 0.95, rand() < 0.36);
        }
        if (depth === 0 && i >= 2 && i <= 5 && rand() < 0.22) {
          ctx.fillStyle = rand() > 0.45 ? '#26291e' : '#3a4028';
          ctx.beginPath();
          ctx.ellipse(cx + (rand() - 0.5) * 14 * s, cy + (rand() - 0.5) * 12 * s, 4.5 * s, 5.8 * s, rand(), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (depth === 0 && (i === 3 || i === 6) && rand() > 0.22) {
        const forkSide = rand() > 0.5 ? 1 : -1;
        drawShoot(nx, ny, ang + forkSide * (0.42 + rand() * 0.25), len * 0.44, wid * 0.65, 1);
      }

      cx = nx;
      cy = ny;
      ang += (rand() - 0.5) * 0.14;
    }

    drawLeaf(cx, cy, ang - 0.18, (28 + rand() * 10) * s, 5.8 * s, rand() < 0.42);
    drawLeaf(cx, cy, ang + 0.18, (26 + rand() * 10) * s, 5.5 * s, rand() < 0.42);
  };

  // 7 radiating slender woody olive shoots rising from lower-center twig stem
  const shootAngles = [-2.35, -2.02, -1.78, -1.56, -1.34, -1.10, -0.78];
  for (let sIdx = 0; sIdx < shootAngles.length; sIdx++) {
    const a = shootAngles[sIdx] + (rand() - 0.5) * 0.12;
    const l = ((sIdx === 2 || sIdx === 3 || sIdx === 4 ? 360 : 285) + rand() * 52) * s;
    drawShoot((256 + (sIdx - 3) * 8) * s, 468 * s, a, l, 4.8 * s, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.42);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dilates opaque RGB into transparent neighbors (eliminates dark bilinear fringes)
 * and builds coverage-preserving mip levels so thin alpha-masked foliage & grilles
 * remain visible at distance instead of eroding away.
 */
function buildAlphaPreservingMipmaps(canvas: HTMLCanvasElement, alphaTest: number): ImageData[] {
  const ctx = canvas.getContext('2d')!;
  const w0 = canvas.width;
  const h0 = canvas.height;
  const lvl0 = ctx.getImageData(0, 0, w0, h0);
  const d0 = lvl0.data;
  const thresh = Math.round(alphaTest * 255);

  // Fast single-pass nearest-neighbor RGB bleed from opaque pixels into empty alpha pixels
  for (let pass = 0; pass < 1; pass++) {
    const copy = new Uint8ClampedArray(d0);
    for (let y = 0; y < h0; y++) {
      for (let x = 0; x < w0; x++) {
        const idx = (y * w0 + x) * 4;
        if (copy[idx + 3] > 20) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h0) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w0) continue;
            const ni = (ny * w0 + nx) * 4;
            if (copy[ni + 3] > 20) {
              sr += copy[ni];
              sg += copy[ni + 1];
              sb += copy[ni + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          d0[idx] = Math.round(sr / cnt);
          d0[idx + 1] = Math.round(sg / cnt);
          d0[idx + 2] = Math.round(sb / cnt);
        }
      }
    }
  }
  ctx.putImageData(lvl0, 0, 0);

  let targetPass = 0;
  for (let i = 0; i < w0 * h0; i++) {
    if (d0[i * 4 + 3] >= thresh) targetPass++;
  }
  const targetCoverage = targetPass / (w0 * h0);

  const mipmaps: ImageData[] = [lvl0];
  let prev = lvl0;
  while (prev.width > 1 || prev.height > 1) {
    const nw = Math.max(1, prev.width >> 1);
    const nh = Math.max(1, prev.height >> 1);
    const out = new ImageData(nw, nh);
    const pd = prev.data;
    const od = out.data;

    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let sa = 0;
        let wa = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy = Math.min(prev.height - 1, y * 2 + dy);
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(prev.width - 1, x * 2 + dx);
            const si = (sy * prev.width + sx) * 4;
            const a = pd[si + 3];
            sr += pd[si] * (a + 1);
            sg += pd[si + 1] * (a + 1);
            sb += pd[si + 2] * (a + 1);
            wa += a + 1;
            sa += a;
          }
        }
        const oi = (y * nw + x) * 4;
        od[oi] = Math.round(sr / wa);
        od[oi + 1] = Math.round(sg / wa);
        od[oi + 2] = Math.round(sb / wa);
        od[oi + 3] = Math.round(sa / 4);
      }
    }

    // Binary-search alpha scale so fraction passing alphaTest matches level-0 coverage (<=128 px for fast bake!)
    if (nw >= 4 && nh >= 4 && nw <= 128 && targetCoverage > 0.01 && targetCoverage < 0.99) {
      let lo = 0.5;
      let hi = 4.0;
      const baseAlpha = new Uint8ClampedArray(nw * nh);
      for (let i = 0; i < nw * nh; i++) baseAlpha[i] = od[i * 4 + 3];
      for (let it = 0; it < 7; it++) {
        const mid = (lo + hi) * 0.5;
        let pass = 0;
        for (let i = 0; i < nw * nh; i++) {
          if (Math.min(255, baseAlpha[i] * mid) >= thresh) pass++;
        }
        if (pass / (nw * nh) < targetCoverage) lo = mid;
        else hi = mid;
      }
      const scale = (lo + hi) * 0.5;
      for (let i = 0; i < nw * nh; i++) {
        od[i * 4 + 3] = Math.min(255, Math.round(baseAlpha[i] * scale));
      }
    }

    mipmaps.push(out);
    prev = out;
  }

  return mipmaps;
}

/** Alpha-masked Mediterranean dry grass & phrygana herb tuft texture. */
function createGrassTuftTexture(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS): THREE.CanvasTexture {
  const size = 256;
  const rand = createSeededRandom(828 + Math.round(params.seed) % 97);
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  const blades = Math.round(34 * (0.9 + 0.15 * params.variation));
  for (let i = 0; i < blades; i++) {
    const bx = 56 + rand() * 144;
    const lean = (rand() - 0.5) * 74;
    const h = 110 + rand() * 125;
    const col = rand();
    ctx.strokeStyle =
      col < 0.38 ? '#6d7844' : col < 0.72 ? '#8f8852' : '#4e5d34';
    ctx.lineWidth = 4.5 + rand() * 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size - 4);
    ctx.quadraticCurveTo(bx + lean * 0.45, size - h * 0.55, bx + lean, size - h);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.42);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createBronzeGrilleTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#735a34';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  ctx.strokeStyle = '#8b6d3f';
  ctx.lineWidth = 12;
  const step = 64;
  for (let o = -size; o <= size * 2; o += step) {
    ctx.beginPath(); ctx.moveTo(o, 0); ctx.lineTo(o + size, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o, size); ctx.lineTo(o + size, 0); ctx.stroke();
  }
  ctx.fillStyle = '#a8874f';
  for (let y = 0; y <= size; y += step) {
    for (let x = 0; x <= size; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.mipmaps = buildAlphaPreservingMipmaps(canvas, 0.45);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Baked charred charcoal chunks + molten amber ember-fissure maps so braziers keep legible detail in darkness. */
function createBrazierCoalsKit(params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS) {
  const size = 256;
  const seed = Math.round(params.seed) + 911;
  const freq = Math.max(4, Math.round(8 * params.patternScale));
  const [cAlb, ctxA] = makeCanvas(size);
  const [cRough, ctxR] = makeCanvas(size);
  const [cEmis, ctxE] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const imgE = ctxE.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const chunk = fbmTile(u, v, freq, seed, 3);
      const crack = fbmTile(u, v, freq * 2, seed + 41, 3);
      const fissure = Math.max(0, 1 - Math.abs(chunk - 0.5) * 7.2) * (0.6 + crack * 0.4);
      const heat = Math.min(1, fissure * (0.75 + params.variation * 0.55));
      const idx = (y * size + x) * 4;

      // Dark charcoal chunks with grey-ash highlights (readable even if emissive is dim)
      const ash = 0.72 + chunk * 0.65;
      imgA.data[idx] = Math.min(255, Math.round(44 * ash + heat * 90));
      imgA.data[idx + 1] = Math.min(255, Math.round(33 * ash + heat * 36));
      imgA.data[idx + 2] = Math.min(255, Math.round(28 * ash));
      imgA.data[idx + 3] = 255;

      // Matte charcoal (~0.92) vs slightly smoother molten fissures (~0.45)
      const rv = Math.round(234 - heat * 118);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = rv;
      imgR.data[idx + 3] = 255;

      // Hot glowing orange-amber cracks fading cleanly to black on solid coal tops
      const glow = Math.pow(heat, 1.35);
      imgE.data[idx] = Math.min(255, Math.round(glow * 255));
      imgE.data[idx + 1] = Math.min(255, Math.round(Math.pow(glow, 1.55) * 205));
      imgE.data[idx + 2] = Math.min(255, Math.round(Math.pow(glow, 2.8) * 95));
      imgE.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  ctxE.putImageData(imgE, 0, 0);
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
    emissiveMap: finalizeTexture(cEmis, true, 1, 1),
  };
}

function createWearRoughnessTexture(seed: number, minV = 155, maxV = 242): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbmTile(x / size, y / size, 8, seed, 4);
      const rv = Math.round(minV + n * (maxV - minV));
      const idx = (y * size + x) * 4;
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = rv;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTexture(c, false, 2, 2);
}

/**
 * Monumental Roman opus tessellatum mosaic mapped 1:1 across the entire 12.4 × 12.4 m Agora
 * center square as ONE coherent fine-tessera composition (R7):
 *   - True cm-scale hand-cut stone tesserae (`4×4 px` at `2048×2048` ≈ `2.4 cm` cubes)
 *   - Soft warm dusty lime-mortar seams with subtle per-tessera value, warmth, roughness & relief
 *   - Preserves the 5 approved geometric motifs: outer alternating meander frame, inner rosso band,
 *     4 nested-diamond corner coffers, 4 cardinal geometric threshold panels, and central octagonal
 *     frame enclosing the 16-wedge 8-pointed Roman compass star + boss medallion.
 */
function createAgoraCenterEmblemaKit(size = 2048, aniso = 8) {
  const [cA, ctx] = makeCanvas(size);
  const [cR, rtx] = makeCanvas(size);
  const [cH, htx] = makeCanvas(size);
  const imgA = ctx.createImageData(size, size);
  const imgR = rtx.createImageData(size, size);
  const imgH = htx.createImageData(size, size);
  const dA = imgA.data;
  const dR = imgR.data;
  const dH = imgH.data;

  // Muted historical Carian marble & limestone RGB palettes (0..255 sRGB)
  // 0: cream (Proconnesos), 1: rosso (Carian red), 2: slate (dark Carian grey-blue), 3: ochre (golden travertine)
  const PALETTES: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [214, 204, 184, 206, 202], // cream: warm matte limestone/marble
    [146, 76, 64, 192, 196],   // rosso: honed Carian red marble
    [74, 79, 86, 194, 194],    // slate: muted blue-grey Carian slate
    [184, 156, 112, 202, 198], // ochre: honeyed travertine
  ];
  // Warm dusty lime-mortar seam (never harsh black, prevents distant moiré)
  const MORTAR_R = 118;
  const MORTAR_G = 108;
  const MORTAR_B = 94;
  const MORTAR_ROUGH = 242;
  const MORTAR_H = 96;

  // Precompute octagonal/panel constants matching the approved motif proportions
  const frameB = 0.068;
  const rIn = frameB;
  const rW = 0.034;
  const cofferOff = rIn + rW + 0.018;
  const cofferSz = 0.21;
  const pSpan = 1.0 - (cofferOff + cofferSz + 0.018) * 2;
  const pThick = cofferSz * 0.72;
  const rOuter = 0.285;
  const rMid = 0.235;
  const rInner = 0.115;
  const rBoss = 0.056;
  const cosOct = Math.cos(Math.PI / 8);

  const inOctagon = (dx: number, dy: number, rad: number): boolean => {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    const maxXY = Math.max(ax, ay);
    const diag = (ax + ay) * 0.70710678;
    return Math.max(maxXY, diag) <= rad * cosOct;
  };

  const sampleMotif = (nx: number, ny: number): number => {
    const rEdge = Math.min(nx, 1 - nx, ny, 1 - ny);

    // 1. Outer alternating dark-slate & cream meander/frame border (16 units/side)
    if (rEdge < frameB) {
      const horiz = ny < frameB || ny > 1 - frameB;
      const along = horiz ? nx : ny;
      const idx = Math.floor(along * 16);
      const isTopOrLeft = ny < frameB || nx < frameB;
      // Thin inner cream/slate hairline fillet separates meander from rosso band
      if (rEdge > frameB - 0.008) return 0;
      const dark = isTopOrLeft ? idx % 2 === 0 : idx % 2 === 1;
      return dark ? 2 : 0;
    }

    // 2. Inner rosso framing band
    if (rEdge < rIn + rW) {
      if (rEdge < rIn + 0.006 || rEdge > rIn + rW - 0.006) return 0;
      const along = ny < rIn + rW || ny > 1 - (rIn + rW) ? nx : ny;
      const seg = Math.floor(((along - rIn) / (1 - rIn * 2)) * 20);
      return seg % 5 === 0 ? 3 : 1;
    }

    // 3. Central octagonal frame, 8-pointed compass star & boss medallion
    const dx = nx - 0.5;
    const dy = ny - 0.5;
    const dist = Math.hypot(dx, dy);

    if (dist <= rBoss) {
      if (dist <= rBoss * 0.42) return dist >= rBoss * 0.34 ? 2 : 3;
      const ang = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
      const seg = Math.floor((ang / (Math.PI * 2)) * 8);
      return seg % 2 === 0 ? 1 : 0;
    }

    if (inOctagon(dx, dy, rOuter)) {
      if (!inOctagon(dx, dy, rMid)) {
        const ang = (Math.atan2(dy, dx) - Math.PI / 8 + Math.PI * 2) % (Math.PI * 2);
        const seg = Math.floor((ang / (Math.PI * 2)) * 8);
        return seg % 2 === 0 ? 2 : 1;
      }
      // 16 alternating wedges forming 8-pointed compass star inside octagonal cream field
      const ang = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
      const stepA = (Math.PI * 2) / 16;
      const k = Math.floor(ang / stepA);
      const aLocal = ang - (k + 0.5) * stepA;
      const tipR = k % 2 === 0 ? rMid * 0.96 : rMid * 0.68;
      // Diamond wedge profile radiating from rBoss -> tipR
      const rPeak = k % 2 === 0 ? rInner : rInner * 0.92;
      const halfSpan = stepA * 0.5;
      const angFrac = Math.min(1, Math.abs(aLocal) / halfSpan);
      const outerLimit = tipR - (tipR - rPeak) * angFrac;
      const innerLimit = rBoss + (rPeak - rBoss) * angFrac * 0.55;
      if (dist <= outerLimit && dist >= innerLimit) {
        return k % 4 === 0 ? 1 : k % 4 === 1 ? 3 : k % 4 === 2 ? 2 : 0;
      }
      return 0;
    }

    // 4. Four corner coffers with nested rotated diamonds
    const cx0 = nx < 0.5 ? cofferOff : 1 - cofferOff - cofferSz;
    const cy0 = ny < 0.5 ? cofferOff : 1 - cofferOff - cofferSz;
    if (nx >= cx0 && nx <= cx0 + cofferSz && ny >= cy0 && ny <= cy0 + cofferSz) {
      const lx = nx - (cx0 + cofferSz * 0.5);
      const ly = ny - (cy0 + cofferSz * 0.5);
      const r = cofferSz * 0.5;
      const manh = (Math.abs(lx) + Math.abs(ly)) / r;
      if (manh <= 0.14) return 2;
      if (manh <= 0.32) return 3;
      if (manh <= 0.58) return 0;
      if (manh <= 0.92) return 1;
      if (manh <= 1.06) return 2;
      return 0;
    }

    // 5. Four cardinal geometric threshold panels linking corner coffers
    const pStart = cofferOff + cofferSz * 0.14;
    const pEnd = pStart + pThick;
    const inHBand = (ny >= pStart && ny <= pEnd) || (ny >= 1 - pEnd && ny <= 1 - pStart);
    const inVBand = (nx >= pStart && nx <= pEnd) || (nx >= 1 - pEnd && nx <= 1 - pStart);
    if (inHBand && Math.abs(dx) <= pSpan * 0.5) {
      const bandT = ny < 0.5 ? (ny - pStart) / pThick : (1 - pStart - ny) / pThick;
      const sIdx = Math.floor(((dx + pSpan * 0.5) / pSpan) * 8);
      if (bandT < 0.5) return sIdx % 2 === 0 ? 0 : 1;
      return sIdx % 2 === 0 ? 3 : 2;
    }
    if (inVBand && Math.abs(dy) <= pSpan * 0.5) {
      const bandT = nx < 0.5 ? (nx - pStart) / pThick : (1 - pStart - nx) / pThick;
      const sIdx = Math.floor(((dy + pSpan * 0.5) / pSpan) * 8);
      if (bandT < 0.5) return sIdx % 2 === 0 ? 0 : 1;
      return sIdx % 2 === 0 ? 3 : 2;
    }

    // Background field in subtle cream marble tesserae
    return 0;
  };

  // R12: Hand-laid opus tessellatum — irregular undulating courses outside (±22% width, ±15% height, ±7° jitter)
  // and concentric curved/radial rings inside the central octagonal star & boss medallion!
  const T = size >= 2048 ? 6 : 4;
  const gridG = Math.ceil(size / T);
  const mortarPx = size >= 2048 ? 1.15 : 0.85;

  const hashInt = (x: number, y: number): number => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1509;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // Fill background with dusty warm lime-mortar (visible as natural irregular joints between hand-cut stones!)
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const j = (((i * 374761393) ^ (i >> 5)) & 15) - 7;
    dA[idx] = Math.max(40, Math.min(220, MORTAR_R + j));
    dA[idx + 1] = Math.max(40, Math.min(210, MORTAR_G + j));
    dA[idx + 2] = Math.max(40, Math.min(200, MORTAR_B + j));
    dA[idx + 3] = 255;
    dR[idx] = dR[idx + 1] = dR[idx + 2] = MORTAR_ROUGH;
    dR[idx + 3] = 255;
    dH[idx] = dH[idx + 1] = dH[idx + 2] = MORTAR_H;
    dH[idx + 3] = 255;
  }

  const paintTessera = (
    cx: number,
    cy: number,
    w: number,
    h: number,
    ang: number,
    motif: number,
    seedA: number,
    seedB: number
  ) => {
    const pal = PALETTES[motif];
    const h1 = hashInt(seedA, seedB);
    const h2 = hashInt(seedA + 911, seedB + 353);
    const h3 = hashInt(seedA * 3 + 17, seedB * 5 + 41);
    const nxCenter = Math.max(0.0001, Math.min(0.9999, cx / size));
    const nyCenter = Math.max(0.0001, Math.min(0.9999, cy / size));
    const valMul = 0.90 + h1 * 0.20;
    const warmShift = (h2 - 0.5) * 14;
    const edgeDist = Math.min(nxCenter, 1 - nxCenter, nyCenter, 1 - nyCenter);
    const edgeDust = Math.max(0, 1 - edgeDist / 0.18) * 0.08;
    const wearWave =
      0.95 + 0.05 * (Math.sin(nxCenter * 19.3 + nyCenter * 11.7) * Math.cos(nyCenter * 17.1 - nxCenter * 8.4));
    const dustMix = edgeDust * (0.65 + 0.35 * h3);
    const cr = Math.max(24, Math.min(242, Math.round((pal[0] * valMul + warmShift) * wearWave * (1 - dustMix) + 158 * dustMix)));
    const cg = Math.max(24, Math.min(238, Math.round((pal[1] * valMul + warmShift * 0.35) * wearWave * (1 - dustMix) + 146 * dustMix)));
    const cb = Math.max(24, Math.min(232, Math.round((pal[2] * valMul - warmShift * 0.65) * wearWave * (1 - dustMix) + 124 * dustMix)));
    // R12: Matte hand-cut limestone/marble roughness 0.72..0.90 (bytes 184..230)
    const roughCenter = Math.max(184, Math.min(230, Math.round(pal[3] + (h2 - 0.5) * 26 + dustMix * 16 - 4)));
    const hCenter = Math.max(162, Math.min(228, Math.round(pal[4] + (h3 - 0.5) * 38)));

    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const hw = Math.max(1.0, w * 0.5);
    const hh = Math.max(1.0, h * 0.5);
    const rad = Math.ceil(Math.hypot(hw, hh)) + 1;
    const x0 = Math.max(0, Math.floor(cx - rad));
    const x1 = Math.min(size - 1, Math.ceil(cx + rad));
    const y0 = Math.max(0, Math.floor(cy - rad));
    const y1 = Math.min(size - 1, Math.ceil(cy + rad));
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const rowOff = py * size;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        const lx = Math.abs(dx * ca + dy * sa);
        const ly = Math.abs(-dx * sa + dy * ca);
        if (lx > hw || ly > hh) continue;
        // Slightly hand-chipped rounded corners
        if (lx > hw - 0.65 && ly > hh - 0.65) continue;
        const isBevel = lx > hw - 0.9 || ly > hh - 0.9;
        const idx = (rowOff + px) * 4;
        const grain = ((hashInt(px, py) - 0.5) * 9) | 0;
        dA[idx] = Math.max(0, Math.min(255, cr + grain + (isBevel ? -7 : 1)));
        dA[idx + 1] = Math.max(0, Math.min(255, cg + grain + (isBevel ? -7 : 1)));
        dA[idx + 2] = Math.max(0, Math.min(255, cb + grain + (isBevel ? -6 : 1)));
        dA[idx + 3] = 255;
        dR[idx] = dR[idx + 1] = dR[idx + 2] = Math.max(184, Math.min(238, roughCenter + (isBevel ? 10 : 0)));
        dR[idx + 3] = 255;
        dH[idx] = dH[idx + 1] = dH[idx + 2] = Math.max(128, Math.min(244, hCenter + (isBevel ? -12 : 4)));
        dH[idx + 3] = 255;
      }
    }
  };

  // Pass 1: Irregular undulating hand-laid courses outside the central circular medallion (r > rOuter * 0.96)
  for (let gy = 0; gy < gridG; gy++) {
    const rowWaveY = Math.sin(gy * 0.23) * T * 0.16;
    let curX = (hashInt(gy * 7, 13) - 0.5) * T * 0.4;
    let gx = 0;
    while (curX < size + T) {
      const hW = hashInt(gx + 31, gy + 59);
      const hH = hashInt(gx + 97, gy + 17);
      const hRot = hashInt(gx + 19, gy + 131);
      const cellW = T * (0.78 + hW * 0.44); // ±22% width variation
      const cellH = T * (0.85 + hH * 0.30); // ±15% height variation
      const cx = curX + cellW * 0.5;
      const cy = gy * T + T * 0.5 + rowWaveY + Math.sin(cx * 0.015 + gy * 0.3) * T * 0.12;
      const nxC = Math.max(0.0001, Math.min(0.9999, cx / size));
      const nyC = Math.max(0.0001, Math.min(0.9999, cy / size));
      const distC = Math.hypot(nxC - 0.5, nyC - 0.5);
      if (distC > rMid * 0.96) {
        const motif = sampleMotif(nxC, nyC);
        const ang = (hRot - 0.5) * 0.244; // ±7° hand-laid rotation
        const gapX = mortarPx * (0.7 + hW * 0.7);
        const gapY = mortarPx * (0.7 + hH * 0.7);
        paintTessera(cx, cy, cellW - gapX, cellH - gapY, ang, motif, gx, gy);
      }
      curX += cellW;
      gx++;
    }
  }

  // Pass 2: Concentric curved/radial opus tessellatum rings inside the central octagonal medallion
  const centerPx = size * 0.5;
  const maxRadPx = rMid * 0.98 * size;
  for (let rPx = T * 0.6; rPx <= maxRadPx; rPx += T * 0.96) {
    const circ = 2 * Math.PI * rPx;
    const count = Math.max(6, Math.round(circ / (T * 0.98)));
    for (let i = 0; i < count; i++) {
      const hJ = hashInt(i + 43, Math.round(rPx));
      const ang = ((i + 0.5 + (hJ - 0.5) * 0.12) / count) * Math.PI * 2;
      const radJ = rPx + (hashInt(i, Math.round(rPx) + 71) - 0.5) * T * 0.16;
      const cx = centerPx + Math.cos(ang) * radJ;
      const cy = centerPx + Math.sin(ang) * radJ;
      const nxC = Math.max(0.0001, Math.min(0.9999, cx / size));
      const nyC = Math.max(0.0001, Math.min(0.9999, cy / size));
      const motif = sampleMotif(nxC, nyC);
      const tW = T * (0.82 + hJ * 0.30) - mortarPx * 0.85;
      const tH = T * (0.86 + hashInt(i * 3, Math.round(rPx)) * 0.22) - mortarPx * 0.85;
      paintTessera(cx, cy, tW, tH, ang + (hJ - 0.5) * 0.12, motif, i + 700, Math.round(rPx));
    }
  }
  // Central keystone tessera
  paintTessera(centerPx, centerPx, T * 1.15, T * 1.15, 0.08, 3, 999, 999);

  ctx.putImageData(imgA, 0, 0);
  rtx.putImageData(imgR, 0, 0);
  htx.putImageData(imgH, 0, 0);

  const map = finalizeTexture(cA, true, 1, 1, aniso);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  const roughnessMap = finalizeTexture(cR, false, 1, 1, aniso);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  const normalMap = finalizeTexture(heightToNormalCanvas(cH, 2.2), false, 1, 1, aniso);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, roughnessMap, normalMap };
}

/**
 * Joint-free veined marble slab textures for curved arc-cut circular floor rings
 * (Bouleuterion & Theatre orchestras) so individual 3D voussoir meshes hold natural veining
 * along the arc with zero mismatched rectangular brick lines.
 */
function createSmoothMarbleSlabKit(
  seed: number,
  baseHex: string,
  veinHex: string,
  veinLightHex: string,
  minR = 150,
  maxR = 205,
  size = 512,
  aniso = 8
) {
  const rand = createSeededRandom(seed);
  const [cA, ctx] = makeCanvas(size);
  const [cR, rtx] = makeCanvas(size);
  const [cH, htx] = makeCanvas(size);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  rtx.fillStyle = `rgb(${Math.round((minR + maxR) * 0.5)},${Math.round((minR + maxR) * 0.5)},${Math.round((minR + maxR) * 0.5)})`;
  rtx.fillRect(0, 0, size, size);
  htx.fillStyle = '#a0a0a0';
  htx.fillRect(0, 0, size, size);

  // Flowing longitudinal mineral veins aligned along U (arc direction)
  for (let v = 0; v < 24; v++) {
    const y0 = rand() * size;
    const isLight = v % 3 === 0;
    ctx.strokeStyle = isLight ? veinLightHex : veinHex;
    ctx.globalAlpha = isLight ? 0.28 + rand() * 0.22 : 0.18 + rand() * 0.18;
    ctx.lineWidth = 2 + rand() * 14;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 32; x <= size; x += 32) {
      const wave = Math.sin((x / size) * Math.PI * 2 + v * 1.3) * (10 + rand() * 16) + (rand() - 0.5) * 6;
      ctx.lineTo(x, y0 + wave);
    }
    ctx.stroke();
    htx.strokeStyle = isLight ? '#b4b4b4' : '#8e8e8e';
    htx.globalAlpha = 0.25;
    htx.lineWidth = ctx.lineWidth * 0.6;
    htx.stroke();
  }
  ctx.globalAlpha = 1;
  htx.globalAlpha = 1;
  for (let k = 0; k < 220; k++) {
    const x = rand() * size;
    const y = rand() * size;
    const rv = Math.round(minR + rand() * (maxR - minR));
    rtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rtx.globalAlpha = 0.24;
    rtx.beginPath();
    rtx.ellipse(x, y, 8 + rand() * 28, 4 + rand() * 14, rand() * 0.4, 0, Math.PI * 2);
    rtx.fill();
  }
  rtx.globalAlpha = 1;

  return {
    map: finalizeTexture(cA, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cR, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.4), false, 1, 1, aniso),
  };
}

function createMosaicFloorKit() {
  const size = 512;
  const rand = createSeededRandom(808);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  ctx.fillStyle = '#ddd4c1';
  ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#c8c8c8';
  ctxH.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#33302c'; ctx.lineWidth = 22; ctx.strokeRect(24, 24, size - 48, size - 48);
  ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 10; ctx.strokeRect(48, 48, size - 96, size - 96);
  ctx.strokeStyle = '#c89b54'; ctx.lineWidth = 6; ctx.strokeRect(64, 64, size - 128, size - 128);

  const mid = size / 2;
  ctx.beginPath(); ctx.arc(mid, mid, 128, 0, Math.PI * 2); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 12; ctx.stroke();
  ctx.beginPath(); ctx.arc(mid, mid, 108, 0, Math.PI * 2); ctx.strokeStyle = '#a85d3d'; ctx.lineWidth = 8; ctx.stroke();
  for (let p = 0; p < 12; p++) {
    ctx.save(); ctx.translate(mid, mid); ctx.rotate((p / 12) * Math.PI * 2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(22, -46); ctx.lineTo(0, -96); ctx.lineTo(-22, -46); ctx.closePath();
    ctx.fillStyle = p % 3 === 0 ? '#33302c' : p % 3 === 1 ? '#a85d3d' : '#c89b54';
    ctx.fill(); ctx.restore();
  }
  ctx.beginPath(); ctx.arc(mid, mid, 24, 0, Math.PI * 2); ctx.fillStyle = '#ddd4c1'; ctx.fill(); ctx.strokeStyle = '#33302c'; ctx.lineWidth = 5; ctx.stroke();

  const [cR, ctxR] = makeCanvas(size);
  ctxR.fillStyle = 'rgb(206,206,206)';
  ctxR.fillRect(0, 0, size, size);
  const step = 8;
  // R12: Hand-laid jittered tesserae with non-uniform mortar & matte roughness (0.72..0.90)
  ctx.strokeStyle = 'rgba(104,94,80,0.28)'; ctx.lineWidth = 1.2;
  ctxH.strokeStyle = '#686868'; ctxH.lineWidth = 1.2;
  ctxR.strokeStyle = 'rgb(236,236,236)'; ctxR.lineWidth = 1.5;
  for (let g = 0; g <= size; g += step) {
    const jx = (rand() - 0.5) * 1.6;
    const jy = (rand() - 0.5) * 1.6;
    ctx.beginPath(); ctx.moveTo(g + jx, 0); ctx.lineTo(g - jx, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, g + jy); ctx.lineTo(size, g - jy); ctx.stroke();
    ctxH.beginPath(); ctxH.moveTo(g + jx, 0); ctxH.lineTo(g - jx, size); ctxH.stroke();
    ctxH.beginPath(); ctxH.moveTo(0, g + jy); ctxH.lineTo(size, g - jy); ctxH.stroke();
    ctxR.beginPath(); ctxR.moveTo(g + jx, 0); ctxR.lineTo(g - jx, size); ctxR.stroke();
    ctxR.beginPath(); ctxR.moveTo(0, g + jy); ctxR.lineTo(size, g - jy); ctxR.stroke();
  }
  for (let k = 0; k < 620; k++) {
    const gx = Math.floor(rand() * (size / step)) * step + (rand() - 0.5) * 1.5;
    const gy = Math.floor(rand() * (size / step)) * step + (rand() - 0.5) * 1.5;
    ctx.save();
    ctx.translate(gx + step * 0.5, gy + step * 0.5);
    ctx.rotate((rand() - 0.5) * 0.16);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,250,240,0.09)' : 'rgba(40,32,24,0.08)';
    ctx.fillRect(-step * 0.45, -step * 0.45, step * (0.78 + rand() * 0.25), step * (0.78 + rand() * 0.25));
    const rv = Math.round(184 + rand() * 44);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(gx, gy, step, step);
    ctx.restore();
  }
  return {
    map: finalizeTexture(cAlb, true, 1, 1),
    roughnessMap: finalizeTexture(cR, false, 1, 1),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.8), false, 1, 1),
  };
}

function createDappledCanopyTexture(seed: number, size = 256, aniso = 4): THREE.CanvasTexture {
  const rand = createSeededRandom(seed);
  const [canvas, ctx] = makeCanvas(size);
  // Natural Mediterranean olive-leaf base matching createOliveSprigTexture (~#798a6c)
  // so distant LOD2 crowns match LOD0/LOD1 hue & luminance with zero pale pancake pop (R8).
  ctx.fillStyle = '#7a8a6d';
  ctx.fillRect(0, 0, size, size);
  // Soft layered leaf-cluster pockets & silvery-sage undersides (tileable wrap)
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 5 + rand() * 14;
    const bright = rand();
    const fill =
      bright > 0.62
        ? `rgba(154,168,143,${0.32 + rand() * 0.22})` // silvery-sage underside (#9aa88f)
        : bright < 0.30
          ? `rgba(92,110,79,${0.30 + rand() * 0.22})` // deep olive leaves (#5c6e4f)
          : `rgba(116,133,103,${0.26 + rand() * 0.20})`; // mid olive leaves (#748567)
    ctx.fillStyle = fill;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        ctx.beginPath();
        ctx.ellipse(px, py, r * (0.7 + rand() * 0.6), r * (0.55 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return finalizeTexture(canvas, true, 1, 1, aniso);
}

function createContactAoTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(16, 13, 9, 0.58)');
  g.addColorStop(0.55, 'rgba(16, 13, 9, 0.26)');
  g.addColorStop(1.0, 'rgba(16, 13, 9, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createConfidenceTexture(code: 'A' | 'B' | 'C' | 'D' | 'null'): THREE.CanvasTexture {
  const meta = getConfidenceMeta(code === 'null' ? null : code);
  const [canvas, ctx] = makeCanvas(128);
  ctx.fillStyle = meta.color;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 6;
  if (meta.pattern === 'stripe-light') {
    for (let x = -128; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'stripe-diagonal') {
    for (let x = -128; x < 256; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke(); }
  } else if (meta.pattern === 'crosshatch') {
    for (let x = -128; x < 256; x += 24) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 128, 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 128, 0); ctx.lineTo(x, 128); ctx.stroke();
    }
  } else if (meta.pattern === 'dotted') {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 16; y < 128; y += 32) for (let x = 16; x < 128; x += 32) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
  }
  return finalizeTexture(canvas, true, 3, 3);
}

export function createGrayVeinedShaftKit(seed: number) {
  const size = 256;
  const [cAlb, ctxA] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbmTile(u, v, 5, seed, 4);
      const wave = Math.sin((u * 4 + v * 7) * Math.PI + n * 5.2);
      const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 3.8), 2);
      const idx = (y * size + x) * 4;
      const lum = 198 + n * 24 - vein * 42;
      imgA.data[idx] = Math.round(lum * 0.96);
      imgA.data[idx + 1] = Math.round(lum * 0.98);
      imgA.data[idx + 2] = Math.round(Math.min(255, lum * 1.02));
      imgA.data[idx + 3] = 255;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  return { map: finalizeTexture(cAlb, true, 1, 1) };
}

function createOpusSectileVestibuleKit(size = 512, aniso = 8) {
  const rand = createSeededRandom(919);
  const [cAlb, ctx] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const [cR, ctxR] = makeCanvas(size);
  const s = size / 512;
  ctx.fillStyle = '#e8e2d5'; ctx.fillRect(0, 0, size, size);
  ctxH.fillStyle = '#585858'; ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = 'rgb(232,232,232)'; ctxR.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#313235'; ctx.lineWidth = 18 * s; ctx.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);
  ctxH.strokeStyle = '#d4d4d4'; ctxH.lineWidth = 18 * s; ctxH.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);
  ctxR.strokeStyle = 'rgb(104,104,104)'; ctxR.lineWidth = 18 * s; ctxR.strokeRect(18 * s, 18 * s, size - 36 * s, size - 36 * s);

  ctx.strokeStyle = '#9c4c40'; ctx.lineWidth = 10 * s; ctx.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);
  ctxH.strokeStyle = '#cccccc'; ctxH.lineWidth = 10 * s; ctxH.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);
  ctxR.strokeStyle = 'rgb(112,112,112)'; ctxR.lineWidth = 10 * s; ctxR.strokeRect(38 * s, 38 * s, size - 76 * s, size - 76 * s);

  const palette = ['#dedad0', '#8f9296', '#9b4b3e', '#323438', '#c8c0b4', '#a87d6d'];
  const grid = 8;
  const cell = (size - 104 * s) / grid;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const cx = 52 * s + c * cell;
      const cy = 52 * s + r * cell;
      const inset = 3.5 * s;
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
      const rv = Math.round(88 + rand() * 44);
      ctxH.fillStyle = '#d8d8d8';
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      if ((r + c) % 3 === 0) {
        [ctx, ctxH, ctxR].forEach((k) => {
          k.beginPath();
          k.moveTo(cx + cell * 0.5, cy + inset);
          k.lineTo(cx + cell - inset, cy + cell * 0.5);
          k.lineTo(cx + cell * 0.5, cy + cell - inset);
          k.lineTo(cx + inset, cy + cell * 0.5);
          k.closePath();
          k.fill();
        });
      } else {
        ctx.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
        ctxH.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
        ctxR.fillRect(cx + inset, cy + inset, cell - inset * 2, cell - inset * 2);
      }
    }
  }
  const mx = size * 0.44;
  const my = size * 0.52;
  ctx.fillStyle = '#e8e2d5'; ctx.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctxH.fillStyle = '#dcdcdc'; ctxH.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctxR.fillStyle = 'rgb(102,102,102)'; ctxR.fillRect(mx - 62 * s, my - 62 * s, 124 * s, 124 * s);
  ctx.strokeStyle = '#323438'; ctx.lineWidth = 8 * s; ctx.strokeRect(mx - 58 * s, my - 58 * s, 116 * s, 116 * s);
  [ctx, ctxH, ctxR].forEach((k) => {
    k.beginPath();
    k.moveTo(mx, my - 46 * s);
    k.lineTo(mx + 46 * s, my);
    k.lineTo(mx, my + 46 * s);
    k.lineTo(mx - 46 * s, my);
    k.closePath();
    if (k === ctx) k.fillStyle = '#9b4b3e';
    else if (k === ctxH) k.fillStyle = '#e4e4e4';
    else k.fillStyle = 'rgb(94,94,94)';
    k.fill();
  });
  ctx.strokeStyle = '#e8e2d5'; ctx.lineWidth = 3 * s; ctx.stroke();

  return {
    map: finalizeTexture(cAlb, true, 1, 1, aniso),
    roughnessMap: finalizeTexture(cR, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 2.0), false, 1, 1, aniso),
  };
}

/** Subtle hand-blown Roman glass ripple normal + salt-haze roughness map. */
function createBlownGlassKit(seed: number, size = 256, aniso = 8) {
  const [cRgh, ctxR] = makeCanvas(size);
  const [cH, ctxH] = makeCanvas(size);
  const imgR = ctxR.createImageData(size, size);
  const imgH = ctxH.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const ripple = fbmTile(u, v * 2.0, 5, seed, 3);
      const haze = fbmTile(u, v, 8, seed + 41, 3);
      const idx = (y * size + x) * 4;
      const rv = Math.round(14 + haze * 38);
      imgR.data[idx] = imgR.data[idx + 1] = imgR.data[idx + 2] = Math.min(52, Math.max(14, rv));
      imgR.data[idx + 3] = 255;
      const hv = Math.round(128 + (ripple - 0.5) * 64);
      imgH.data[idx] = imgH.data[idx + 1] = imgH.data[idx + 2] = Math.min(255, Math.max(0, hv));
      imgH.data[idx + 3] = 255;
    }
  }
  ctxR.putImageData(imgR, 0, 0);
  ctxH.putImageData(imgH, 0, 0);
  return {
    roughnessMap: finalizeTexture(cRgh, false, 1, 1, aniso),
    normalMap: finalizeTexture(heightToNormalCanvas(cH, 1.4), false, 1, 1, aniso),
  };
}

export function createMaterialKit(
  params: ProceduralTextureParams = DEFAULT_TEXTURE_PARAMS,
  qualityPreset: MaterialQuality = 'balanced'
): MaterialKit {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.Texture>(t: T): T => { textures.push(t); return t; };
  const trackMat = <T extends THREE.Material>(m: T): T => { materials.push(m); return m; };
  const normP = normalizeTextureParams(params);
  const seedOff = normP.seed % 997;
  const pVar = normP.variation;
  const heroSize = qualityPreset === 'low' ? 512 : 1024;
  const midSize = qualityPreset === 'low' ? 256 : qualityPreset === 'high' ? 512 : 384;
  const propSize = qualityPreset === 'high' ? 512 : 256;
  const aniso = qualityPreset === 'low' ? 2 : qualityPreset === 'high' ? 16 : 8;
  const normalFadeRange: [number, number] =
    qualityPreset === 'low' ? [35, 120] : [65, 220];
  const bakeBase: MultilayerBakeOpts = {
    seed: normP.seed,
    size: heroSize,
    aniso,
    patternDensity: normP.patternDensity,
    contrast: normP.contrast,
    colorVariation: normP.variation,
    surfaceDetail: normP.surfaceDetail,
    weathering: normP.weathering,
  };
  const bakeMid = (seed: number): MultilayerBakeOpts => ({ ...bakeBase, seed, size: midSize });
  const bakeProp = (seed: number): MultilayerBakeOpts => ({ ...bakeBase, seed, size: propSize });

  // Real scanned CC0 PBR sets (ambientCG) + 3-scale multilayer procedural Carian materials
  // R4: Replaced woodgrain Travertine009 with isotropic matte worked Carian limestone
  const workedStone = bakeWorkedCarianStone(bakeMid(419 + seedOff));
  track(workedStone.map); track(workedStone.roughnessMap); track(workedStone.normalMap);
  const reliefAtlas = bakeClassicalReliefAtlas(bakeProp(487 + seedOff));
  track(reliefAtlas.map); track(reliefAtlas.roughnessMap); track(reliefAtlas.normalMap);
  const flagstone = loadPbr('PavingStones138', 1, 1, track, aniso);
  const roof = bakeRomanTegulaImbrexRoof(bakeProp(707 + seedOff));
  const plaster = loadPbr('Plaster007', 1, 1, track, aniso);
  const rock = loadPbr('Rock051', 1, 1, track, aniso);

  const fluted = bakeFlutedMarbleColumn(bakeMid(99 + seedOff));
  const colTrim = bakeCarvedMarbleTrim(bakeProp(99 + seedOff));
  const theatreDressed = bakeCarianTheatreLimestone(bakeMid(341 + seedOff), 'dressed');
  const theatreCoursed = bakeCarianTheatreLimestone(bakeMid(373 + seedOff), 'coursed');
  const opusSectile = createOpusSectileVestibuleKit(propSize, aniso);
  const agoraEmblema = createAgoraCenterEmblemaKit(qualityPreset === 'low' ? 1024 : 2048, aniso);
  const arcRosso = createSmoothMarbleSlabKit(1517, '#7c342b', '#4d1b16', '#e2c9be', 120, 178, propSize, aniso);
  const arcPale = createSmoothMarbleSlabKit(1523, '#cfc5b2', '#8f8472', '#ede7da', 166, 224, propSize, aniso);
  const domWarm = bakeDomesticLimePlaster(bakeProp(611 + seedOff), '#e4d8c0');
  const domOchre = bakeDomesticLimePlaster(bakeProp(622 + seedOff), '#cfa778');
  const timber = bakeAgedCedarTimber(bakeMid(505 + seedOff), [104, 84, 64], false);
  const ceiling = bakeAgedCedarTimber(bakeMid(515 + seedOff), [124, 102, 82], true);
  const mosaic = createMosaicFloorKit();
  const bronzePatina = bakeCastOxidizedBronze(bakeProp(701 + seedOff));
  const wovenLinen = bakeWovenFlaxLinen(bakeProp(801 + seedOff));
  const blownGlass = createBlownGlassKit(851 + seedOff, qualityPreset === 'low' ? 128 : 256, aniso);
  const firedClay = bakeFiredTerracottaClay(bakeProp(901 + seedOff), false);
  const detailNormals = createDetailNormalLibrary(normP.seed, qualityPreset, aniso);
  const oliveBark = bakeOliveBarkNormalKit(947 + seedOff, propSize, aniso);
  const bronzeGrilleNormal = track(bakeBronzeGrilleNormalMap(propSize, aniso));
  const brazierCoalNormal = track(bakeBrazierCoalNormalMap(911 + seedOff, 256, aniso));
  const oliveSprite = track(createOliveSprigTexture(normP, qualityPreset === 'low' ? 256 : 512));
  // Opaque mipmapped dappled leaf-cluster stipple for low-poly hill canopy LOD1 (no alpha discard, breaks up faceted/smooth shading organically)
  const dappledCanopyTex = track(createDappledCanopyTexture(normP.seed + 613, 256, aniso));
  const grassTex = track(createGrassTuftTexture(normP));
  const bronzeGrilleTex = track(createBronzeGrilleTexture());
  const brazierCoals = createBrazierCoalsKit(normP);
  const bronzeWearRoughTex = track(createWearRoughnessTexture(733 + seedOff, 128, Math.min(220, Math.round(175 + pVar * 26))));
  const aoTex = track(createContactAoTexture());

  // Bake shared 256×256 HalfFloat terrain heightfield for ground-contact AO & sand/soil splash blending
  const gCols = 256;
  const gRows = 256;
  const gMinX = -440;
  const gMaxX = 560;
  const gMinZ = -900;
  const gMaxZ = 800;
  const gData = new Uint16Array(gCols * gRows * 4);
  for (let r = 0; r < gRows; r++) {
    const gz = gMinZ + (r / (gRows - 1)) * (gMaxZ - gMinZ);
    for (let c = 0; c < gCols; c++) {
      const gx = gMinX + (c / (gCols - 1)) * (gMaxX - gMinX);
      const hf = THREE.DataUtils.toHalfFloat(sampleTerrainHeight(gx, gz));
      const idx = (r * gCols + c) * 4;
      gData[idx] = hf;
      gData[idx + 1] = hf;
      gData[idx + 2] = hf;
      gData[idx + 3] = THREE.DataUtils.toHalfFloat(1.0);
    }
  }
  const groundHeightTex = track(
    new THREE.DataTexture(gData, gCols, gRows, THREE.RGBAFormat, THREE.HalfFloatType)
  );
  groundHeightTex.magFilter = THREE.LinearFilter;
  groundHeightTex.minFilter = THREE.LinearFilter;
  groundHeightTex.wrapS = THREE.ClampToEdgeWrapping;
  groundHeightTex.wrapT = THREE.ClampToEdgeWrapping;
  groundHeightTex.flipY = false;
  groundHeightTex.needsUpdate = true;
  const bd = (strength: number) => ({ strength, heightTex: groundHeightTex });

  [
    fluted.map, fluted.roughnessMap, fluted.normalMap,
    colTrim.map, colTrim.roughnessMap, colTrim.normalMap,
    theatreDressed.map, theatreDressed.roughnessMap, theatreDressed.normalMap,
    theatreCoursed.map, theatreCoursed.roughnessMap, theatreCoursed.normalMap,
    opusSectile.map, opusSectile.roughnessMap, opusSectile.normalMap,
    agoraEmblema.map, agoraEmblema.roughnessMap, agoraEmblema.normalMap,
    arcRosso.map, arcRosso.roughnessMap, arcRosso.normalMap,
    arcPale.map, arcPale.roughnessMap, arcPale.normalMap,
    domWarm.map, domWarm.roughnessMap, domWarm.normalMap,
    domOchre.map, domOchre.roughnessMap, domOchre.normalMap,
    timber.map, timber.normalMap, timber.roughnessMap,
    ceiling.map, ceiling.normalMap, ceiling.roughnessMap,
    mosaic.map, mosaic.roughnessMap, mosaic.normalMap,
    bronzePatina.map, bronzePatina.metalnessMap, bronzePatina.roughnessMap, bronzePatina.normalMap,
    wovenLinen.map, wovenLinen.roughnessMap, wovenLinen.normalMap,
    blownGlass.roughnessMap, blownGlass.normalMap,
    firedClay.map, firedClay.roughnessMap, firedClay.normalMap,
    roof.map, roof.roughnessMap, roof.normalMap,
    oliveBark.map, oliveBark.normalMap, oliveBark.roughnessMap,
    brazierCoals.map, brazierCoals.roughnessMap, brazierCoals.emissiveMap,
  ].forEach((t) => { if (t) track(t); });

  const confTexA = track(createConfidenceTexture('A'));
  const confTexB = track(createConfidenceTexture('B'));
  const confTexC = track(createConfidenceTexture('C'));
  const confTexD = track(createConfidenceTexture('D'));
  const confTexN = track(createConfidenceTexture('null'));

  const prevFastShader = activeFastShader;
  activeFastShader = qualityPreset !== 'high';
  try {
  const baseNormalScales: Array<{ mat: THREE.MeshStandardMaterial; bx: number; by: number }> = [];
  // Shared Demeter floor-tile (quayStone) rock relief, bevels, fractures & irregular block placement for walls
  const demeterWallFlagstoneBase = {
    wallMode: true,
    rowHeightM: 0.68,
    slabMinW: 1.02,
    slabMaxW: 1.62,
    stoneNormalStrength: 0.78,
    normalMap: rock.normalMap,
    normalFadeRange,
    cornerRadiusCap: 0.42,
    cornerRadiusMax: 0.068,
    cornerRadiusVar: 0.040,
    jointWidth: 0.012,
    jointWidthVar: 0.010,
    bevelWidth: 0.082,
    bevelNormalStrength: 0.38,
    maxRoughness: 0.90,
    wearRoughnessDelta: 0.06,
  };
  const kitObj: MaterialKit = {
    limestoneWall: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.28,
    }), {
      key: 'ashlar-wall-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.46, 0.40, 0.31],
        jointColor: [0.28, 0.24, 0.19],
        minRoughness: 0.68,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.24),
      fresnelRim: { color: [0.96, 0.91, 0.80], strength: 0.02, power: 4.4 },
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.13 },
      giVolume: true,
    })),
    limestoneWallShaded: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap,
      roughness: 0.97, metalness: 0.0, envMapIntensity: 0.14,
    }), {
      key: 'ashlar-wall-shaded-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.27, 0.24, 0.20],
        jointColor: [0.16, 0.14, 0.11],
        minRoughness: 0.74,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.28),
      bakedGI: { bounceColor: [0.72, 0.62, 0.46], strength: 0.05 },
      giVolume: true,
    })),
    theatreCurvedWall: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: theatreCoursed.map, roughnessMap: theatreCoursed.roughnessMap,
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.30,
    }), {
      key: 'theatre-curved-demeter-v1',
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        useMeshUv: true,
        baseColor: [0.51, 0.47, 0.40],
        jointColor: [0.32, 0.29, 0.24],
        minRoughness: 0.76,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.20),
      bakedGI: { bounceColor: [0.94, 0.84, 0.64], strength: 0.12 },
      giVolume: true,
    })),
    limestoneDark: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#9d9485', roughnessMap: flagstone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.52,
    }), {
      key: 'ashlar-dark-v8',
      stoneWear: true,
      worldBox: { tileMeters: 2.5, normalMap: flagstone.normalMap, normalStrength: 1.25, patinaStrength: 0.20, minRoughness: 0.68, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.85, strength: 0.62 },
      basalDamp: bd(0.26),
      bakedGI: { bounceColor: [0.88, 0.76, 0.54], strength: 0.10 },
      giVolume: true,
    })),
    limestoneTrim: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, color: '#ccc4b2', roughnessMap: workedStone.roughnessMap,
      roughness: 0.98, metalness: 0.0, envMapIntensity: 0.26,
    }), {
      key: 'worked-limestone-trim-v10',
      stoneWear: true,
      worldBox: { tileMeters: 1.85, normalMap: workedStone.normalMap, normalStrength: 0.88, patinaStrength: 0.26, minRoughness: 0.78, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.75, strength: 0.56 },
      basalDamp: bd(0.24),
      bakedGI: { bounceColor: [0.94, 0.84, 0.64], strength: 0.11 },
      giVolume: true,
    })),
    dressedPaleStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap, color: '#c4bdb0',
      roughness: 0.97, metalness: 0.0, envMapIntensity: 0.26,
    }), {
      key: 'dressed-pale-stone-v3',
      stoneWear: true,
      worldBox: { tileMeters: 2.1, normalMap: workedStone.normalMap, normalStrength: 0.92, patinaStrength: 0.32, minRoughness: 0.78, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.80, strength: 0.58 },
      basalDamp: bd(0.26),
      bakedGI: { bounceColor: [0.92, 0.82, 0.62], strength: 0.10 },
      giVolume: true,
    })),
    carvedReliefStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: reliefAtlas.map, roughnessMap: reliefAtlas.roughnessMap,
      normalMap: reliefAtlas.normalMap, normalScale: new THREE.Vector2(1.15, 1.15),
      color: '#d4ccb9', roughness: 0.96, metalness: 0.0, envMapIntensity: 0.24,
    }), {
      key: 'carved-relief-stone-v1',
      stoneWear: true,
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.45, strength: 0.38 },
      giVolume: true,
    })),
    agoraMarblePaving: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, color: '#e2dacb', roughnessMap: workedStone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.28,
    }), {
      key: 'marble-paving-demeter-v1',
      proceduralFlagstone: {
        rowHeightM: 1.05,
        slabMinW: 1.55,
        slabMaxW: 2.45,
        stoneNormalStrength: 0.78,
        normalMap: rock.normalMap,
        normalFadeRange,
        minRoughness: 0.68,
        maxRoughness: 0.88,
        wearRoughnessDelta: 0.08,
        cornerRadiusCap: 0.42,
        cornerRadiusMax: 0.095,
        cornerRadiusVar: 0.055,
        jointWidth: 0.014,
        jointWidthVar: 0.012,
        bevelWidth: 0.115,
        bevelNormalStrength: 0.38,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      giVolume: true,
    })),
    agoraMarbleColumn: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: fluted.map, color: '#bfb59f', roughnessMap: fluted.roughnessMap,
      normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.28,
    }), {
      key: 'marble-col-v10',
      stoneWear: true,
      columnDrums: true,
      detailNormal: { map: detailNormals.marbleMicro, tileMeters: 0.72, strength: 0.40 },
      sss: { color: [1.0, 0.90, 0.72], strength: 0.025 },
      fresnelRim: { color: [1.0, 0.95, 0.86], strength: 0.02, power: 4.5 },
      bakedGI: { bounceColor: [0.92, 0.80, 0.58], strength: 0.06 },
      giVolume: true,
    })),
    agoraMarbleShaftGray: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: fluted.map, color: '#b6ae9c', roughnessMap: fluted.roughnessMap,
      normalMap: fluted.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.28,
    }), {
      key: 'marble-gray-v10',
      stoneWear: true,
      columnDrums: true,
      detailNormal: { map: detailNormals.marbleMicro, tileMeters: 0.72, strength: 0.40 },
      sss: { color: [0.98, 0.94, 0.84], strength: 0.02 },
      fresnelRim: { color: [0.98, 0.96, 0.90], strength: 0.02, power: 4.5 },
      bakedGI: { bounceColor: [0.92, 0.80, 0.58], strength: 0.06 },
      giVolume: true,
    })),
    columnMarbleTrim: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: colTrim.map, color: '#bfb59f', roughnessMap: colTrim.roughnessMap,
      normalMap: colTrim.normalMap, normalScale: new THREE.Vector2(0.56, 0.56),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.36,
    }), {
      key: 'col-marble-trim-v3',
      stoneWear: true,
      detailNormal: { map: detailNormals.marbleMicro, tileMeters: 0.65, strength: 0.42 },
      sss: { color: [1.0, 0.90, 0.72], strength: 0.025 },
      fresnelRim: { color: [1.0, 0.95, 0.86], strength: 0.02, power: 4.5 },
      bakedGI: { bounceColor: [0.92, 0.80, 0.58], strength: 0.06 },
      giVolume: true,
    })),
    opusSectileVestibule: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: opusSectile.map, roughnessMap: opusSectile.roughnessMap,
      normalMap: opusSectile.normalMap, normalScale: new THREE.Vector2(0.62, 0.62),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.82,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), { key: 'opus-sectile', stoneWear: true })),
    agoraCenterEmblema: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: agoraEmblema.map, roughnessMap: agoraEmblema.roughnessMap,
      normalMap: agoraEmblema.normalMap, normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.30,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), { key: 'agora-center-emblema-v2', stoneWear: true, giVolume: true })),
    agoraArcMarble: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: arcPale.map, roughnessMap: arcPale.roughnessMap,
      normalMap: arcPale.normalMap, normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.30,
      vertexColors: true,
    }), { key: 'agora-arc-marble-v1', stoneWear: true, giVolume: true })),
    polychromeArcMarble: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: arcRosso.map, roughnessMap: arcRosso.roughnessMap,
      normalMap: arcRosso.normalMap, normalScale: new THREE.Vector2(0.60, 0.60),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.48,
      vertexColors: true,
    }), { key: 'poly-arc-marble-v1', stoneWear: true, sss: { color: [0.95, 0.74, 0.64], strength: 0.03 }, giVolume: true })),
    polychromeAccentMarble: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.42,
    }), {
      key: 'poly-marble-proc-v2',
      proceduralPolychrome: {
        slabW: 1.75,
        slabH: 0.72,
        stoneNormalStrength: 0.62,
        normalMap: workedStone.normalMap,
        normalFadeRange,
        minRoughness: 0.54,
      },
      detailNormal: { map: detailNormals.marbleMicro, tileMeters: 0.85, strength: 0.38 },
      sss: { color: [0.92, 0.70, 0.60], strength: 0.02 },
      giVolume: true,
    })),
    plasterWarm: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#c2b399', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.30,
    }), {
      key: 'plaster-warm-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.88, 0.86, 0.82],
        jointColor: [0.54, 0.50, 0.44],
        minRoughness: 0.78,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.28),
      giVolume: true,
    })),
    plasterOchre: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#b48f68', roughness: 0.98, metalness: 0.0, envMapIntensity: 0.30,
    }), {
      key: 'plaster-ochre-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.88, 0.86, 0.82],
        jointColor: [0.54, 0.49, 0.42],
        minRoughness: 0.78,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.28),
      giVolume: true,
    })),
    domesticFacadeWarm: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: domWarm.map, roughnessMap: domWarm.roughnessMap, normalMap: domWarm.normalMap, normalScale: new THREE.Vector2(0.95, 0.95), roughness: 1.0, metalness: 0.0, envMapIntensity: 0.46,
    }))),
    domesticFacadeOchre: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: domOchre.map, roughnessMap: domOchre.roughnessMap, normalMap: domOchre.normalMap, normalScale: new THREE.Vector2(0.95, 0.95), roughness: 1.0, metalness: 0.0, envMapIntensity: 0.46,
    }))),
    terracottaRoof: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: firedClay.map, roughnessMap: firedClay.roughnessMap, color: '#e6ded4',
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.34,
    }), {
      key: 'terracotta-roof-proc-v2',
      proceduralTerracotta: {
        tileW: 0.34,
        tileL: 0.56,
        normalMap: firedClay.normalMap,
        normalStrength: 0.76,
        minRoughness: 0.78,
        normalFadeRange,
      },
      detailNormal: { map: detailNormals.terracottaClay, tileMeters: 0.65, strength: 0.36 },
      giVolume: true,
    })),
    timberDark: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: timber.map, roughnessMap: timber.roughnessMap,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.42,
    }), {
      key: 'timber-dark-v10',
      localWood: { tileMeters: 2.8, normalMap: timber.normalMap, normalStrength: 0.52, patinaStrength: 0.18, minRoughness: 0.74, normalFadeRange },
      detailNormal: { map: detailNormals.woodFiber, tileMeters: 0.90, strength: 0.24 },
      woodAniso: true,
      bakedGI: { bounceColor: [0.95, 0.80, 0.56], strength: 0.18 },
      fresnelRim: { color: [0.96, 0.82, 0.60], strength: 0.03, power: 4.0 },
      giVolume: true,
    })),
    timberCeiling: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: ceiling.map, roughnessMap: ceiling.roughnessMap,
      roughness: 0.95, metalness: 0.0, envMapIntensity: 0.36,
    }), {
      key: 'timber-ceil-v10',
      localWood: { tileMeters: 3.6, normalMap: ceiling.normalMap, normalStrength: 0.45, patinaStrength: 0.20, minRoughness: 0.80, normalFadeRange },
      detailNormal: { map: detailNormals.woodFiber, tileMeters: 1.0, strength: 0.20 },
      bakedGI: { bounceColor: [0.96, 0.82, 0.56], strength: 0.22 },
      giVolume: true,
    })),
    darkRecess: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      color: '#5a4e42',
      emissive: '#1e150d',
      emissiveIntensity: 0.22,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.34,
    }))),
    houseLitRecess: trackMat(new THREE.ShaderMaterial({
      uniforms: {
        uHouseGlow: houseInteriorGlow,
        uHouseTime: houseInteriorTime,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vWorldPhase;
        varying float vWorldY;
        varying float vIsInstanced;
        void main() {
          vUv = uv;
          vec4 wp = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
            vWorldPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.47;
            vIsInstanced = 1.0;
          #else
            vWorldPhase = modelMatrix[3].x * 0.31 + modelMatrix[3].z * 0.47;
            vIsInstanced = 0.0;
          #endif
          wp = modelMatrix * wp;
          vWorldY = wp.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uHouseGlow;
        uniform float uHouseTime;
        varying vec2 vUv;
        varying float vWorldPhase;
        varying float vWorldY;
        varying float vIsInstanced;
        void main() {
          float g = clamp(uHouseGlow, 0.0, 1.2);
          // R10: Discard in daylight so openings reveal real recessed 3D interior room shells instead of flat black stickers!
          if (g <= 0.02) discard;
          float t = uHouseTime + vWorldPhase;
          float flicker = 0.92 + 0.05 * sin(t * 3.8) + 0.03 * sin(t * 8.3 + 1.4);
          float ySubtle = 0.45 + 0.55 * clamp(fract(vWorldY * 0.38), 0.0, 1.0);
          float warmth;
          float hotspot;
          if (vIsInstanced > 0.5) {
            // MeshBuilder recess quads lack per-opening UVs; shade via world height + deterministic per-house variation
            float roomVar = 0.65 + 0.40 * (0.5 + 0.5 * sin(vWorldPhase * 1.9));
            hotspot = clamp(0.38 + 0.42 * ySubtle * roomVar, 0.30, 0.92);
            warmth = clamp((0.58 + 0.40 * ySubtle) * roomVar, 0.46, 1.0);
          } else {
            // Plane doorways (Villa I) carry clean [0..1] UVs for soft oil-lamp hotspot + jamb/lintel shading
            float lx = abs(vUv.x - 0.5) * 2.0;
            float ly = clamp(vUv.y, 0.0, 1.0);
            float sideShade = 1.0 - smoothstep(0.35, 1.0, lx) * 0.62;
            float topShade = 1.0 - smoothstep(0.42, 1.0, ly) * 0.68;
            hotspot = exp(-pow((vUv.y - 0.28) * 2.4, 2.0) - pow(lx * 1.4, 2.0));
            warmth = clamp((0.34 + 0.48 * hotspot + 0.14 * ySubtle) * sideShade * topShade, 0.08, 1.0);
          }
          vec3 shadowRoom = vec3(0.08, 0.05, 0.028);
          vec3 lampAmber = vec3(0.74, 0.34, 0.09);
          vec3 lampCore = vec3(1.06, 0.62, 0.22);
          vec3 oilCol = mix(shadowRoom, mix(lampAmber, lampCore, hotspot * 0.72), warmth) * flicker;
          vec3 col = mix(vec3(0.06, 0.048, 0.04), oilCol, clamp(g * 0.95, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })),
    houseLightSpill: trackMat(new THREE.ShaderMaterial({
      uniforms: {
        uHouseGlow: houseInteriorGlow,
        uHouseTime: houseInteriorTime,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vWorldPhase;
        void main() {
          vUv = uv;
          #ifdef USE_INSTANCING
            vWorldPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.47;
          #else
            vWorldPhase = modelMatrix[3].x * 0.31 + modelMatrix[3].z * 0.47;
          #endif
          vec4 wp = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uHouseGlow;
        uniform float uHouseTime;
        varying vec2 vUv;
        varying float vWorldPhase;
        void main() {
          float g = clamp(uHouseGlow, 0.0, 1.2);
          if (g <= 0.04) discard;
          // Soft doorway/threshold spill fan fading outward from wall (vUv.y = 0 at threshold -> 1 outward)
          float lat = (vUv.x - 0.5) * 2.0;
          float dist = clamp(vUv.y, 0.0, 1.0);
          float sideFade = 1.0 - smoothstep(0.25 + dist * 0.55, 0.98, abs(lat));
          float fwdFade = (1.0 - smoothstep(0.05, 0.96, dist)) * smoothstep(0.0, 0.06, dist);
          float flicker = 0.93 + 0.05 * sin((uHouseTime + vWorldPhase) * 4.3) + 0.025 * sin((uHouseTime + vWorldPhase) * 8.7 + 1.1);
          float alpha = sideFade * fwdFade * g * 0.56 * flicker;
          if (alpha < 0.005) discard;
          vec3 col = mix(vec3(0.88, 0.38, 0.09), vec3(1.08, 0.64, 0.22), 1.0 - dist);
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })),
    bronzeHardware: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: bronzePatina.map,
      metalnessMap: bronzePatina.metalnessMap,
      roughnessMap: bronzePatina.roughnessMap,
      normalMap: bronzePatina.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      color: '#ffffff',
      roughness: 1.0,
      metalness: 1.0,
      envMapIntensity: 1.15,
    }), {
      key: 'bronze-hw-v7',
      detailNormal: { map: detailNormals.metalMachining, tileMeters: 0.35, strength: 0.58 },
      patinaMetal: true,
      fresnelRim: { color: [0.98, 0.84, 0.58], strength: 0.10, power: 3.2 },
      giVolume: true,
    })),
    linenCanopy: trackMat(enhanceArchitecturalMaterial(new THREE.MeshPhysicalMaterial({
      map: wovenLinen.map,
      roughnessMap: wovenLinen.roughnessMap,
      normalMap: wovenLinen.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      color: '#f4ede0',
      roughness: 1.0,
      metalness: 0.0,
      sheen: 0.48,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color('#f7eedb'),
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    }), {
      key: 'linen-woven-v6',
      detailNormal: { map: detailNormals.fabricWeave, tileMeters: 0.42, strength: 0.65 },
      sss: { color: [1.0, 0.92, 0.72], strength: 0.56 },
      giVolume: true,
    })),
    stoneRoad: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, roughnessMap: flagstone.roughnessMap,
      roughness: 0.97, metalness: 0.0, envMapIntensity: 0.34,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'roman-flagstone-v10-demeter-large',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        wallMode: false,
        rowHeightM: 0.96,
        slabMinW: 1.15,
        slabMaxW: 1.95,
        baseColor: [0.42, 0.37, 0.30],
        jointColor: [0.25, 0.22, 0.17],
        jointWidth: 0.020,
        jointWidthVar: 0.016,
        bevelWidth: 0.088,
        minRoughness: 0.78,
        maxRoughness: 0.96,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.50 },
      giVolume: true,
    })),
    interpretivePath: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: flagstone.map, color: '#ddd1b8', roughnessMap: flagstone.roughnessMap,
      roughness: 0.97, metalness: 0.0, envMapIntensity: 0.32,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), {
      key: 'interp-path-v10-demeter-large',
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        wallMode: false,
        rowHeightM: 0.92,
        slabMinW: 1.10,
        slabMaxW: 1.80,
        baseColor: [0.44, 0.39, 0.32],
        jointColor: [0.26, 0.23, 0.18],
        jointWidth: 0.022,
        jointWidthVar: 0.016,
        bevelWidth: 0.085,
        minRoughness: 0.80,
        maxRoughness: 0.96,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.46 },
    })),
    mosaicFloor: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: mosaic.map, roughnessMap: mosaic.roughnessMap,
      normalMap: mosaic.normalMap, normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.82,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), { key: 'mosaic-floor', stoneWear: true })),
    theatreStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: theatreDressed.map, roughnessMap: theatreDressed.roughnessMap, color: '#d4ccbc',
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.38,
    }), {
      key: 'theatre-stone-v7',
      stoneWear: true,
      worldBox: { tileMeters: 1.9, normalMap: theatreDressed.normalMap, normalStrength: 0.72, patinaStrength: 0.08, minRoughness: 0.78, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.75, strength: 0.54 },
      basalDamp: bd(0.22),
      bakedGI: { bounceColor: [0.94, 0.84, 0.66], strength: 0.12 },
      giVolume: true,
    })),
    theatreSeatStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: theatreDressed.map, roughnessMap: theatreDressed.roughnessMap, color: '#d4ccbc', vertexColors: true,
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.30,
    }), {
      key: 'theatre-seat-stone-v2',
      stoneWear: true,
      worldBox: { tileMeters: 4.2, normalMap: theatreDressed.normalMap, normalStrength: 0.58, patinaStrength: 0.08, minRoughness: 0.80, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 1.15, strength: 0.42 },
      bakedGI: { bounceColor: [0.94, 0.84, 0.66], strength: 0.12 },
      giVolume: true,
    })),
    theatreAshlarStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: theatreCoursed.map, roughnessMap: theatreCoursed.roughnessMap, color: '#d4ccbc', vertexColors: true,
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.38,
    }), {
      key: 'theatre-ashlar-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.90, 0.89, 0.86],
        jointColor: [0.58, 0.56, 0.51],
        minRoughness: 0.76,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.24),
      bakedGI: { bounceColor: [0.92, 0.82, 0.62], strength: 0.11 },
      giVolume: true,
    })),
    quayStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, color: '#cfc9bc', roughnessMap: workedStone.roughnessMap,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'quay-stone-flagstone-v9',
      stoneWear: true,
      proceduralFlagstone: {
        rowHeightM: 1.05,
        slabMinW: 1.55,
        slabMaxW: 2.45,
        stoneNormalStrength: 0.78,
        normalMap: rock.normalMap,
        normalFadeRange,
        minRoughness: 0.50,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      waterlineWetness: { seaY: 0.0, splashHeight: 0.95 },
      basalDamp: bd(0.22),
    })),
    foliageCanopy: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ color: '#768c64', roughness: 0.86, metalness: 0.0, envMapIntensity: 0.78 }))),
    foliageOliveSprite: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#eef2e8', vertexColors: true, alphaTest: 0.42, alphaToCoverage: false, side: THREE.DoubleSide, roughness: 0.84, metalness: 0.0, envMapIntensity: 0.88,
    }), {
      key: 'olive-sss-v7',
      sss: { color: [0.76, 0.84, 0.62], strength: 0.48 },
    })),
    foliageCypress: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#8aa67a', alphaTest: 0.42, alphaToCoverage: false, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.74,
    }), {
      key: 'cypress-sss-v6',
      sss: { color: [0.62, 0.76, 0.48], strength: 0.36 },
    })),
    foliageScrub: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#e8eee0', vertexColors: true, alphaTest: 0.42, alphaToCoverage: false, side: THREE.DoubleSide, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.84,
    }), {
      key: 'scrub-sss-v2',
      sss: { color: [0.74, 0.80, 0.58], strength: 0.44 },
    })),
    foliageOliveMid: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#eef2e8', vertexColors: true,
      alphaTest: 0.36, side: THREE.DoubleSide,
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.86,
      emissive: '#000000', emissiveIntensity: 0,
    }))),
    foliageCypressMid: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: oliveSprite, color: '#8aa67a',
      alphaTest: 0.36, side: THREE.DoubleSide,
      roughness: 0.86, metalness: 0.0, envMapIntensity: 0.74,
      emissive: '#000000', emissiveIntensity: 0,
    }))),
    foliageHillCrown: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: dappledCanopyTex, color: '#eef2e8', vertexColors: true,
      roughness: 0.88, metalness: 0.0, envMapIntensity: 0.82,
      emissive: '#000000', emissiveIntensity: 0,
    }))),
    foliageDistantCrown: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: dappledCanopyTex, color: '#eef2e8', vertexColors: true,
      roughness: 0.88, metalness: 0.0, envMapIntensity: 0.82,
      emissive: '#000000', emissiveIntensity: 0,
    }))),
    foliageTrunk: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: oliveBark.map, color: '#ffffff',
      normalMap: oliveBark.normalMap, normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: oliveBark.roughnessMap, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.58,
    }))),
    grassTuft: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: grassTex, color: '#b8c47a', alphaTest: 0.42, alphaToCoverage: false, side: THREE.DoubleSide, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.44,
    }), {
      key: 'grass-sss-v5',
      sss: { color: [0.85, 0.84, 0.42], strength: 0.45 },
    })),
    ledgeRock: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      color: '#b8bec4', vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.36,
    }), {
      key: 'ledge-triplanar',
      triplanarRock: true,
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.72, strength: 0.68 },
    })),
    boulderRock: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      color: '#d4d8dc', roughness: 0.90, metalness: 0.0, envMapIntensity: 0.46,
    }), {
      key: 'boulder-triplanar-v6',
      triplanarRock: true,
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.72, strength: 0.68 },
    })),
    masonryLimestone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap, color: '#babdb9', vertexColors: true,
      roughness: 0.97, metalness: 0.0, envMapIntensity: 0.32,
    }), {
      key: 'masonry-limestone-vc-v7',
      stoneWear: true,
      worldBox: { tileMeters: 2.0, normalMap: workedStone.normalMap, normalStrength: 0.95, patinaStrength: 0.48, minRoughness: 0.76, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.80, strength: 0.52 },
      basalDamp: bd(0.34),
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.12 },
    })),
    gateMasonryStone: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: workedStone.map, roughnessMap: workedStone.roughnessMap, color: '#e2dacb', vertexColors: true,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.28,
    }), {
      key: 'gate-masonry-stone-v2',
      stoneWear: true,
      worldBox: { tileMeters: 2.2, normalMap: workedStone.normalMap, normalStrength: 0.85, patinaStrength: 0.18, minRoughness: 0.78, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.85, strength: 0.48 },
      basalDamp: bd(0.16),
      bakedGI: { bounceColor: [0.94, 0.80, 0.56], strength: 0.13 },
      giVolume: true,
    })),
    housePlaster: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: plaster.map, roughnessMap: plaster.roughnessMap, color: '#c9bba1', vertexColors: true,
      roughness: 0.98, metalness: 0.0, envMapIntensity: 0.32,
    }), {
      key: 'house-plaster-demeter-v1',
      stoneWear: true,
      proceduralFlagstone: {
        ...demeterWallFlagstoneBase,
        baseColor: [0.88, 0.86, 0.82],
        jointColor: [0.54, 0.50, 0.44],
        minRoughness: 0.78,
      },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.95, strength: 0.52 },
      basalDamp: bd(0.24),
    })),
    houseTimber: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: timber.map, roughnessMap: timber.roughnessMap, color: '#ffffff', vertexColors: true,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.40,
    }), {
      key: 'house-timber-vc-v3',
      localWood: { tileMeters: 2.6, normalMap: timber.normalMap, normalStrength: 0.48, patinaStrength: 0.18, minRoughness: 0.76, normalFadeRange },
      detailNormal: { map: detailNormals.woodFiber, tileMeters: 0.85, strength: 0.22 },
      woodAniso: true,
    })),
    houseRoof: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: firedClay.map, roughnessMap: firedClay.roughnessMap, color: '#ece8e2', vertexColors: true,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.58,
    }), {
      key: 'house-roof-vc-v3',
      stoneWear: true,
      worldBox: { tileMeters: 1.2, normalMap: firedClay.normalMap, normalStrength: 1.0, patinaStrength: 0.14, minRoughness: 0.66, normalFadeRange },
      detailNormal: { map: detailNormals.terracottaClay, tileMeters: 0.55, strength: 0.54 },
    })),
    fracturedRock: trackMat(enhanceArchitecturalMaterial(new THREE.MeshStandardMaterial({
      map: rock.map, roughnessMap: rock.roughnessMap, color: '#b8bec4', vertexColors: true,
      roughness: 0.96, metalness: 0.0, envMapIntensity: 0.38,
    }), {
      key: 'fractured-rock-vc-v4',
      worldBox: { tileMeters: 2.6, normalMap: rock.normalMap, normalStrength: 1.05, patinaStrength: 0.14, minRoughness: 0.84, normalFadeRange },
      detailNormal: { map: detailNormals.stoneMicro, tileMeters: 0.78, strength: 0.56 },
    })),
    // Fast Fresnel clearcoat glass (ZERO extra full-scene render pass on Low/Balanced!)
    romanGlass: trackMat(enhanceAtmosphereOnly(new THREE.MeshPhysicalMaterial({
      color: '#bfe0d9',
      roughnessMap: blownGlass.roughnessMap,
      normalMap: blownGlass.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      transparent: true,
      opacity: 0.44,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      ior: 1.52,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 1.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    }))),
    // True refractive transmission glass (High preset only, half-res buffer)
    romanGlassTransmissive: trackMat(enhanceAtmosphereOnly(new THREE.MeshPhysicalMaterial({
      color: '#e0f2ee',
      roughnessMap: blownGlass.roughnessMap,
      normalMap: blownGlass.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      transmission: 0.88,
      opacity: 1.0,
      transparent: true,
      ior: 1.52,
      thickness: 0.35,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 1.35,
      attenuationColor: new THREE.Color('#8ec8bc'),
      attenuationDistance: 1.5,
      side: THREE.DoubleSide,
    }))),
    bronzeGrille: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: bronzeGrilleTex,
      metalnessMap: bronzePatina.metalnessMap,
      roughnessMap: bronzeWearRoughTex,
      normalMap: bronzeGrilleNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      alphaTest: 0.40,
      alphaToCoverage: true,
      side: THREE.DoubleSide,
      metalness: 0.95,
      roughness: 0.9,
      envMapIntensity: 1.1,
    }))),
    brazierEmber: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({
      map: brazierCoals.map,
      roughnessMap: brazierCoals.roughnessMap,
      normalMap: brazierCoalNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      emissiveMap: brazierCoals.emissiveMap,
      color: '#ffffff',
      emissive: new THREE.Color('#ff5e12'),
      emissiveIntensity: 6.2,
      roughness: 0.94,
      metalness: 0.0,
      toneMapped: false,
    }))),
    oliveDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    })),
    cypressDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    })),
    scrubDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: oliveSprite,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    })),
    grassDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: grassTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    })),
    bronzeGrilleDepthMat: trackMat(new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: bronzeGrilleTex,
      alphaTest: 0.40,
      side: THREE.DoubleSide,
    })),
    contactAo: trackMat(new THREE.MeshBasicMaterial({
      map: aoTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    })),
    evidenceWire: trackMat(new THREE.MeshBasicMaterial({ color: '#f59e0b', wireframe: true, transparent: true, opacity: 0.78 })),
    confidenceMaterials: {
      A: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ map: confTexA, roughness: 0.72, metalness: 0.0 }))),
      B: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ map: confTexB, roughness: 0.72, metalness: 0.0 }))),
      C: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ map: confTexC, roughness: 0.72, metalness: 0.0 }))),
      D: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ map: confTexD, roughness: 0.72, metalness: 0.0 }))),
      null: trackMat(enhanceAtmosphereOnly(new THREE.MeshStandardMaterial({ map: confTexN, roughness: 0.72, metalness: 0.0 }))),
    },
    setNormalIntensity: (intensity: number) => {
      const k = Math.max(0, Math.min(2, Number.isFinite(intensity) ? intensity : 1));
      for (const entry of baseNormalScales) {
        entry.mat.normalScale.set(entry.bx * k, entry.by * k);
      }
    },
    dispose: () => {
      detailNormals.dispose();
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };

  for (const m of materials) {
    if (m instanceof THREE.MeshStandardMaterial && m.normalMap) {
      baseNormalScales.push({ mat: m, bx: m.normalScale.x, by: m.normalScale.y });
    }
  }
  return kitObj;
  } finally {
    activeFastShader = prevFastShader;
  }
}

export function pickConfidenceMaterial(kit: MaterialKit, c: Confidence): THREE.MeshStandardMaterial {
  return kit.confidenceMaterials[c ?? 'null'];
}
