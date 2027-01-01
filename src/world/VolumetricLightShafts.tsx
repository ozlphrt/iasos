import { getLightingPresetConfig } from './sunDirection.ts';
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';
import {
  CIVIC_ROT_Y,
  civicLocalToWorld,
  rotatePointAround,
  VILLA_ROT_Y,
} from './civicTransform.ts';
import { AGORA_METRICS } from './agoraGeometry.ts';
import { BOULEUTERION_METRICS } from './bouleuterionGeometry.ts';
import { MOSAICS_HOUSE_METRICS } from './MosaicsHouseComplex.tsx';
import { THEATRE_METRICS } from './TheatreComplex.tsx';
import { sampleTerrainHeight } from './terrain.ts';
import {
  buildVolumetricShaftsGeometry,
  computeEffectiveGodRaysConfig,
  type ClipPlane,
  type LightApertureSpec,
} from './godRaysMath.ts';

interface VolumetricLightShaftsProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
}

const SHAFT_VERT = /* glsl */ `
  attribute vec3 aBeamCoord; // (u in [-1,1], v in [-1,1], t in [0,1])
  attribute vec4 aBeamMeta;  // (lengthM, intensityScale, seed, dappled)

  varying vec3 vWPos;
  varying vec3 vWNorm;
  varying vec3 vBeamCoord;
  varying vec4 vBeamMeta;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWPos = wp.xyz;
    vWNorm = normalize(mat3(modelMatrix) * normal);
    vBeamCoord = aBeamCoord;
    vBeamMeta = aBeamMeta;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uSunDir;
  uniform float uIntensity;
  uniform float uBeamSoftness;
  uniform float uDensity;
  uniform float uFalloff;
  uniform float uMaxDistance;
  uniform float uNoiseOctaves;

  varying vec3 vWPos;
  varying vec3 vWNorm;
  varying vec3 vBeamCoord;
  varying vec4 vBeamMeta;

  float gHash3(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
  }
  float gNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(gHash3(i + vec3(0.0, 0.0, 0.0)), gHash3(i + vec3(1.0, 0.0, 0.0)), u.x),
        mix(gHash3(i + vec3(0.0, 1.0, 0.0)), gHash3(i + vec3(1.0, 1.0, 0.0)), u.x),
        u.y
      ),
      mix(
        mix(gHash3(i + vec3(0.0, 0.0, 1.0)), gHash3(i + vec3(1.0, 0.0, 1.0)), u.x),
        mix(gHash3(i + vec3(0.0, 1.0, 1.0)), gHash3(i + vec3(1.0, 1.0, 1.0)), u.x),
        u.y
      ),
      u.z
    );
  }

  void main() {
    float camDist = length(cameraPosition - vWPos);
    if (camDist > uMaxDistance) discard;

    vec3 viewToCam = (cameraPosition - vWPos) / max(camDist, 1e-4);
    float lengthM = max(vBeamMeta.x, 0.5);
    float apScale = vBeamMeta.y;
    float seed = vBeamMeta.z;
    float dappled = vBeamMeta.w;

    float t = clamp(vBeamCoord.z, 0.0, 1.0);
    // Soft cross-section feathering fading smoothly to 0 strictly before quad perimeter (no hard edges!)
    float edgeX = 1.0 - smoothstep(0.04, 0.96, abs(vBeamCoord.x));
    float edgeY = 1.0 - smoothstep(0.04, 0.96, abs(vBeamCoord.y));
    float softExp = mix(0.85, 2.8, clamp((uBeamSoftness - 0.2) / 2.2, 0.0, 1.0));
    float radialFade = pow(clamp(edgeX * edgeY, 0.0, 1.0), softExp);

    // Circular soft falloff for dappled olive-grove canopy shafts
    float circ = length(vBeamCoord.xy);
    float canopyShape = pow(clamp(1.0 - smoothstep(0.08, 0.96, circ), 0.0, 1.0), softExp);
    float beamShape = mix(radialFade, canopyShape, dappled);

    // Smooth grazing Fresnel fade all the way down to 0 (prevents sharp polygon seam cut lines)
    float nDotV = abs(dot(normalize(vWNorm), viewToCam));
    float grazeFade = pow(smoothstep(0.02, 0.55, nDotV), mix(0.85, 1.7, clamp(uBeamSoftness * 0.5, 0.0, 1.0)));

    // Aperture onset & floor/wall soft contact fade (zero hard cut lines!)
    float onsetFade = smoothstep(0.0, 0.16, t);
    float contactFade = 1.0 - smoothstep(0.68, 0.98, t);
    float distAlong = t * lengthM;
    float extFade = exp(-distAlong * 0.055 * uFalloff);

    // Camera distance fades (gentle immersion inside beams + maxDistance cutoff)
    float nearFade = smoothstep(0.75, 2.6, camDist);
    float farFade = 1.0 - smoothstep(uMaxDistance * 0.62, uMaxDistance, camDist);

    // Animated world-space 3D atmospheric dust/haze density variation
    vec3 drift = vec3(uTime * 0.14, uTime * 0.05, -uTime * 0.10);
    float n0 = gNoise3(vWPos * 0.19 + drift + seed * 0.37);
    float haze = n0;
    if (uNoiseOctaves > 1.5) {
      float n1 = gNoise3(vWPos * 0.46 - drift * 1.4 + seed * 1.13);
      haze = n0 * 0.64 + n1 * 0.36;
    }
    float dappleMod = mix(
      0.72 + 0.56 * haze,
      0.42 + 0.92 * smoothstep(0.28, 0.78, haze),
      dappled
    );

    // Henyey-Greenstein Mie forward scattering (glows warmly toward sun, subtle looking away)
    vec3 viewDir = -viewToCam;
    float cosTheta = clamp(dot(viewDir, normalize(uSunDir)), -1.0, 1.0);
    float g = 0.66;
    float hg = (1.0 - g * g) / pow(max(0.06, 1.0 + g * g - 2.0 * g * cosTheta), 1.5);
    float phase = clamp(0.46 + hg * 0.16, 0.42, 1.55);

    float alpha =
      beamShape *
      grazeFade *
      onsetFade *
      contactFade *
      extFade *
      nearFade *
      farFade *
      dappleMod *
      phase *
      apScale *
      uDensity *
      uIntensity;

    // Gentle soft cap preserves crisp marble & architectural contrast (zero washout)
    alpha = clamp(alpha, 0.0, 0.30);
    if (alpha < 0.0015) discard;
    gl_FragColor = vec4(uColor * alpha, 1.0);
  }
`;

function rotDirY(dx: number, dz: number, rotY: number): [number, number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [dx * c + dz * s, 0, -dx * s + dz * c];
}

function makeCivicPlane(lx: number, ly: number, lz: number, nx: number, ny: number, nz: number): ClipPlane {
  const w = civicLocalToWorld(lx, lz);
  const rn = rotDirY(nx, nz, CIVIC_ROT_Y);
  return { point: [w.x, ly, w.z], normal: [rn[0], ny, rn[2]] };
}

function makeVillaPlane(lx: number, ly: number, lz: number, nx: number, ny: number, nz: number): ClipPlane {
  const m = MOSAICS_HOUSE_METRICS;
  const w = rotatePointAround(m.cx + lx, m.cz + lz, m.cx, m.cz, VILLA_ROT_Y);
  const rn = rotDirY(nx, nz, VILLA_ROT_Y);
  return { point: [w.x, ly, w.z], normal: [rn[0], ny, rn[2]] };
}

/** Builds exact world-space architectural & canopy apertures matching measured monuments. */
function buildIasosLightApertures(): LightApertureSpec[] {
  const apertures: LightApertureSpec[] = [];
  const am = AGORA_METRICS;
  const bm = BOULEUTERION_METRICS;
  const vm = MOSAICS_HOUSE_METRICS;
  const tm = THEATRE_METRICS;

  const agoraFloorY = am.baseY + 0.22; // 4.72 m
  const stoaBeamY = am.baseY + 2.38;   // center of 3.85 m colonnade bay opening

  // Shared inward-facing stoa wall clip planes (guarantee ZERO bleed past back walls!)
  const eastBackWall = makeCivicPlane(am.outerMaxX - 0.45, agoraFloorY, am.centerZ, -1, 0, 0);
  const westBackWall = makeCivicPlane(am.outerMinX + 0.45, agoraFloorY, am.centerZ, 1, 0, 0);
  const northBackWall = makeCivicPlane(am.centerX, agoraFloorY, am.outerMinZ + 0.45, 0, 0, 1);
  const southBackWall = makeCivicPlane(am.centerX, agoraFloorY, am.outerMaxZ - 0.45, 0, 0, -1);

  const pushCivicAperture = (
    id: string,
    lx: number,
    ly: number,
    lz: number,
    uDx: number,
    uDz: number,
    width: number,
    height: number,
    inX: number,
    inY: number,
    inZ: number,
    floorY: number,
    maxLength: number,
    intensityScale: number,
    clipPlanes: ClipPlane[],
    seed: number
  ) => {
    const w = civicLocalToWorld(lx, lz);
    const inW = rotDirY(inX, inZ, CIVIC_ROT_Y);
    apertures.push({
      id,
      center: [w.x, ly, w.z],
      uAxis: rotDirY(uDx, uDz, CIVIC_ROT_Y),
      vAxis: [0, 1, 0],
      width,
      height,
      inwardNormal: [inW[0], inY, inW[2]],
      floorY,
      maxLength,
      intensityScale,
      dappled: 0,
      clipPlanes,
      seed,
    });
  };

  // 1. East Stoa Colonnade Bays (7 spaced bays — glowing diagonal shafts in Late Afternoon!)
  const bayZs = [-56, -45, -34, -18, -7, 4, 10];
  bayZs.forEach((bz, i) => {
    pushCivicAperture(
      `east-stoa-bay-${i}`,
      am.courtMaxX, stoaBeamY, bz,
      0, 1, 2.75, 3.85,
      1, 0, 0,
      agoraFloorY, 18.0, 0.96,
      [eastBackWall, northBackWall, southBackWall],
      10 + i * 3.1
    );
  });

  // 2. West Stoa Colonnade Bays (7 spaced bays — active in Clear Daylight!)
  bayZs.forEach((bz, i) => {
    pushCivicAperture(
      `west-stoa-bay-${i}`,
      am.courtMinX, stoaBeamY, bz,
      0, 1, 2.75, 3.85,
      -1, 0, 0,
      agoraFloorY, 18.0, 0.96,
      [westBackWall, northBackWall, southBackWall],
      30 + i * 3.1
    );
  });

  // 3. West & East Agora Portals (sunlight streaming cleanly across the open marble plaza)
  pushCivicAperture(
    'west-agora-portal',
    am.outerMinX + 0.5, am.baseY + 2.55, am.centerZ,
    0, 1, 5.4, 4.1,
    1, 0, 0,
    agoraFloorY, 24.0, 1.15,
    [eastBackWall, northBackWall, southBackWall],
    55.2
  );
  pushCivicAperture(
    'east-agora-portal',
    am.outerMaxX - 0.5, am.baseY + 2.55, am.centerZ,
    0, 1, 5.4, 4.1,
    -1, 0, 0,
    agoraFloorY, 24.0, 1.15,
    [westBackWall, northBackWall, southBackWall],
    59.4
  );

  // 4. North & South Stoa Colonnade Bays
  [-6, 5, 18, 30, 41].forEach((bx, i) => {
    pushCivicAperture(
      `north-stoa-bay-${i}`,
      bx, stoaBeamY, am.courtMinZ,
      1, 0, 2.95, 3.85,
      0, 0, -1,
      agoraFloorY, 18.0, 0.72,
      [northBackWall, eastBackWall, westBackWall],
      70 + i * 2.7
    );
    pushCivicAperture(
      `south-stoa-bay-${i}`,
      bx, stoaBeamY, am.courtMaxZ,
      1, 0, 2.95, 3.85,
      0, 0, 1,
      agoraFloorY, 18.0, 0.72,
      [southBackWall, eastBackWall, westBackWall],
      90 + i * 2.7
    );
  });

  // 5. Bouleuterion open-sky council hall eave rims (clipped strictly to interior walls!)
  const boulFloorY = bm.baseY + 0.21;
  const boulWestWall = makeCivicPlane(-bm.facadeWidthK * 0.5 + 0.45, boulFloorY, 37.5, 1, 0, 0);
  const boulEastWall = makeCivicPlane(bm.facadeWidthK * 0.5 - 0.45, boulFloorY, 37.5, -1, 0, 0);
  const boulBackWall = makeCivicPlane(0, boulFloorY, bm.backZ - 0.45, 0, 0, -1);
  const boulFrontWall = makeCivicPlane(0, boulFloorY, bm.facadeZ + 0.45, 0, 0, 1);

  [32.5, 37.5, 42.5].forEach((bz, i) => {
    pushCivicAperture(
      `boul-rim-w-${i}`,
      -9.8, bm.baseY + 4.35, bz,
      0, 1, 3.8, 3.2,
      1, -0.35, 0,
      boulFloorY, 18.0, 0.90,
      [boulEastWall, boulBackWall, boulFrontWall],
      110 + i * 4.3
    );
    pushCivicAperture(
      `boul-rim-e-${i}`,
      9.8, bm.baseY + 4.35, bz,
      0, 1, 3.8, 3.2,
      -1, -0.35, 0,
      boulFloorY, 18.0, 0.90,
      [boulWestWall, boulBackWall, boulFrontWall],
      125 + i * 4.3
    );
  });

  // 6. Villa I (House of the Mosaics) East & West Peristyle Portico Bays
  const villaFloorY = vm.baseY + 0.20;
  const villaEastWall = makeVillaPlane(vm.maxXLocal - 0.35, villaFloorY, 9.0, -1, 0, 0);
  const villaWestWall = makeVillaPlane(vm.minXLocal + 0.35, villaFloorY, 9.0, 1, 0, 0);
  const villaSouthWall = makeVillaPlane(0, villaFloorY, vm.southZLocal - 0.35, 0, 0, -1);
  const villaNorthWall = makeVillaPlane(0, villaFloorY, 2.2, 0, 0, 1);

  [4.8, 8.6, 12.2].forEach((lz, i) => {
    const we = rotatePointAround(vm.cx + 5.05, vm.cz + lz, vm.cx, vm.cz, VILLA_ROT_Y);
    const inE = rotDirY(1, 0, VILLA_ROT_Y);
    apertures.push({
      id: `villa-east-bay-${i}`,
      center: [we.x, vm.baseY + 2.15, we.z],
      uAxis: rotDirY(0, 1, VILLA_ROT_Y),
      vAxis: [0, 1, 0],
      width: 2.8,
      height: 3.1,
      inwardNormal: [inE[0], 0, inE[2]],
      floorY: villaFloorY,
      maxLength: 10.5,
      intensityScale: 0.92,
      dappled: 0,
      clipPlanes: [villaEastWall, villaSouthWall, villaNorthWall],
      seed: 140 + i * 3.7,
    });

    const ww = rotatePointAround(vm.cx - 6.60, vm.cz + lz, vm.cx, vm.cz, VILLA_ROT_Y);
    const inW = rotDirY(-1, 0, VILLA_ROT_Y);
    apertures.push({
      id: `villa-west-bay-${i}`,
      center: [ww.x, vm.baseY + 2.15, ww.z],
      uAxis: rotDirY(0, 1, VILLA_ROT_Y),
      vAxis: [0, 1, 0],
      width: 2.8,
      height: 3.1,
      inwardNormal: [inW[0], 0, inW[2]],
      floorY: villaFloorY,
      maxLength: 10.5,
      intensityScale: 0.92,
      dappled: 0,
      clipPlanes: [villaWestWall, villaSouthWall, villaNorthWall],
      seed: 155 + i * 3.7,
    });
  });

  // 7. Theatre TH-03 Rear Uphill Entrance (5.230 m wide)
  {
    const thRotY = -Math.PI * 0.25;
    const rearLocalZ = 32.0 * 1.20;
    const wPos = rotatePointAround(tm.orchestraX, tm.orchestraZ + rearLocalZ, tm.orchestraX, tm.orchestraZ, thRotY);
    const inDir = rotDirY(0, -1, thRotY);
    apertures.push({
      id: 'theatre-rear-entrance',
      center: [wPos.x, tm.orchestraY + 12.35, wPos.z],
      uAxis: rotDirY(1, 0, thRotY),
      vAxis: [0, 1, 0],
      width: 4.8,
      height: 2.2,
      inwardNormal: [inDir[0], -0.2, inDir[2]],
      floorY: tm.orchestraY + 0.20,
      maxLength: 20.0,
      intensityScale: 0.65,
      dappled: 0,
      clipPlanes: [],
      seed: 181.3,
    });
  }

  // 8. Balik Pazari (Mainland Mausoleum) East Entry Portal (clipped strictly to courtyard walls & floor)
  {
    const bpOriginX = -112.0;
    const bpOriginZ = -261.0;
    const bpFloorY = 3.00;
    const bpWestWall: ClipPlane = { point: [bpOriginX - 19.3, bpFloorY, bpOriginZ], normal: [1, 0, 0] };
    const bpNorthWall: ClipPlane = { point: [bpOriginX, bpFloorY, bpOriginZ - 19.1], normal: [0, 0, 1] };
    const bpSouthWall: ClipPlane = { point: [bpOriginX, bpFloorY, bpOriginZ + 19.1], normal: [0, 0, -1] };
    apertures.push({
      id: 'balik-east-portal',
      center: [bpOriginX + 19.8, 5.10, bpOriginZ],
      uAxis: [0, 0, 1],
      vAxis: [0, 1, 0],
      width: 3.30,
      height: 3.90,
      inwardNormal: [-1, 0, 0],
      floorY: bpFloorY,
      maxLength: 20.0,
      intensityScale: 1.45,
      dappled: 0,
      clipPlanes: [bpWestWall, bpNorthWall, bpSouthWall],
      seed: 192.4,
    });
  }

  // 9. East Gate Archway (2.23 m wide historic gate opening, clipped to road floor & passage length)
  {
    const egFloorY = sampleTerrainHeight(286, 20.0) + 0.12;
    const egNorthJamb: ClipPlane = { point: [286, egFloorY, 18.9], normal: [0, 0, 1] };
    const egSouthJamb: ClipPlane = { point: [286, egFloorY, 21.1], normal: [0, 0, -1] };
    apertures.push({
      id: 'east-gate-arch-in',
      center: [286, egFloorY + 1.85, 20.0],
      uAxis: [0, 0, 1],
      vAxis: [0, 1, 0],
      width: 2.15,
      height: 3.45,
      inwardNormal: [-1, 0, 0],
      floorY: egFloorY,
      maxLength: 14.0,
      intensityScale: 1.05,
      dappled: 0,
      clipPlanes: [egNorthJamb, egSouthJamb],
      seed: 198.7,
    });
  }

  // 10. Dappled Olive-Grove Canopy Shafts (subtle warm shafts along hillside & civic approaches)
  const canopyPoints: ReadonlyArray<[number, number, number]> = [
    [138, 128, 19],
    [164, 178, 18],
    [102, 54, 17],
    [-46, 86, 16],
    [244, 118, 18],
  ];
  canopyPoints.forEach(([x, z, len], i) => {
    const gy = sampleTerrainHeight(x, z);
    apertures.push({
      id: `olive-canopy-${i}`,
      center: [x, gy + 6.2, z],
      uAxis: [1, 0, 0],
      vAxis: [0, 0, 1],
      width: 3.6,
      height: 3.6,
      inwardNormal: [0, -1, 0],
      floorY: gy,
      maxLength: len,
      intensityScale: 0.42,
      dappled: 1,
      clipPlanes: [],
      seed: 210 + i * 7.3,
    });
  });

  return apertures;
}

export function VolumetricLightShafts({ lightingPreset, qualityPreset }: VolumetricLightShaftsProps) {
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const reducedMotion = useIasosStore((s) => s.settings.reducedMotion);
  const presetCfg = getLightingPresetConfig(lightingPreset);
  const isAfternoon = lightingPreset === 'late_afternoon';
  const isSunrise = lightingPreset === 'sunrise';
  const isNight = presetCfg.isNight;

  const cfg = useMemo(
    () => computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset),
    [godRaysParams, qualityPreset, lightingPreset]
  );

  const sunDir = useMemo(
    () => new THREE.Vector3(...presetCfg.sunPos).normalize(),
    [presetCfg.sunPos]
  );

  const apertures = useMemo(() => buildIasosLightApertures(), []);
  const built = useMemo(
    () => buildVolumetricShaftsGeometry(apertures, sunDir),
    [apertures, sunDir]
  );

  const matRef = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffd391') },
      uSunDir: { value: new THREE.Vector3(-190, 62, 120).normalize() },
      uIntensity: { value: 0.085 },
      uBeamSoftness: { value: 1.0 },
      uDensity: { value: 1.0 },
      uFalloff: { value: 1.0 },
      uMaxDistance: { value: 180.0 },
      uNoiseOctaves: { value: 2.0 },
    }),
    []
  );

  useEffect(() => () => built.geometry.dispose(), [built]);

  useFrame((_state, delta) => {
    const m = matRef.current;
    if (!m) return;
    if (!reducedMotion) m.uniforms.uTime.value += delta;
    m.uniforms.uColor.value.set(
      isNight ? '#8fb6eb' : isSunrise ? '#ffc494' : isAfternoon ? '#ffd391' : '#fff1d1'
    );
    m.uniforms.uSunDir.value.copy(sunDir);
    m.uniforms.uIntensity.value =
      (isSunrise ? 0.19 : isAfternoon ? 0.18 : 0.12) * godRaysParams.scatteringIntensity;
    m.uniforms.uBeamSoftness.value = godRaysParams.beamSoftness;
    m.uniforms.uDensity.value = godRaysParams.atmosphericDensity;
    m.uniforms.uFalloff.value = godRaysParams.falloff;
    m.uniforms.uMaxDistance.value = godRaysParams.maxDistance;
    m.uniforms.uNoiseOctaves.value = cfg.noiseOctaves;
  });

  if (!cfg.volumetricEnabled || built.activeShaftCount === 0) return null;

  return (
    <mesh
      name="volumetric-light-shafts"
      geometry={built.geometry}
      frustumCulled={false}
      renderOrder={4}
    >
      <shaderMaterial
        ref={matRef}
        vertexShader={SHAFT_VERT}
        fragmentShader={SHAFT_FRAG}
        uniforms={uniforms}
        transparent
        depthTest
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
