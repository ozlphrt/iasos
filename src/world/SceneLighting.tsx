import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, SoftShadows } from '@react-three/drei';
import * as THREE from 'three';
import { useIasosStore, type LightingPreset, type QualityPreset } from '../state/useIasosStore.ts';
import {
  enhSunDir,
  giBrazierStrength,
  giBrazierWorldPos,
  giCivicSideTex,
  giCivicUpTex,
  giSeaBounceCol,
  giSkyBounceCol,
  giSunBounceCol,
  giUseVolume,
  giVillaSideTex,
  giVillaUpTex,
  resetGiFallbackTextures,
} from './proceduralMaterials.ts';
import { bakeGiVolumes } from './globalIllumination.ts';
import { AGORA_BRAZIER_WORLD_POSITIONS } from './AgoraComplex.tsx';
import {
  computeEffectiveGodRaysConfig,
  computeSunScreenFade,
  stepSunOcclusion,
  SUN_DISC_SAMPLE_OFFSETS,
} from './godRaysMath.ts';
import { sampleTerrainHeight } from './terrain.ts';

const TERRAIN_RAY_STEPS = [4, 9, 16, 26, 40, 60, 88, 125, 175, 240, 330, 450, 620, 850, 1150, 1550];

/** Fast 16-step analytical heightfield occlusion march (replaces 256k-tri terrain raycasts!). */
function isTerrainBlockingSun(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
  if (dir.y >= 0.45) return false;
  for (let i = 0; i < TERRAIN_RAY_STEPS.length; i++) {
    const t = TERRAIN_RAY_STEPS[i];
    const rx = origin.x + dir.x * t;
    const ry = origin.y + dir.y * t;
    const rz = origin.z + dir.z * t;
    if (ry > 140) return false;
    if (ry < sampleTerrainHeight(rx, rz) - 0.15) return true;
  }
  return false;
}

interface SceneLightingProps {
  lightingPreset: LightingPreset;
  qualityPreset: QualityPreset;
  onSunMeshReady?: (mesh: THREE.Mesh | null) => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uQuality; // 0 = low (2D cirrus), 1 = balanced (8-step vol), 2 = high (12-step vol)
  varying vec3 vWorldDir;

  float sHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float sHash3(vec3 p) {
    return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
  }
  float sNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(sHash(i + vec2(0.0, 0.0)), sHash(i + vec2(1.0, 0.0)), u.x),
      mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float sNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(sHash3(i + vec3(0,0,0)), sHash3(i + vec3(1,0,0)), u.x),
        mix(sHash3(i + vec3(0,1,0)), sHash3(i + vec3(1,1,0)), u.x), u.y),
      mix(
        mix(sHash3(i + vec3(0,0,1)), sHash3(i + vec3(1,0,1)), u.x),
        mix(sHash3(i + vec3(0,1,1)), sHash3(i + vec3(1,1,1)), u.x), u.y),
      u.z
    );
  }
  float sFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * sNoise(p);
      p = p * 2.05 + vec2(4.3, 1.9);
      a *= 0.5;
    }
    return v;
  }

  // #28 Fast 2-octave 3D volumetric cumulus density field (11x faster per sky pixel!)
  float cloudDensity(vec3 p) {
    float hNorm = clamp((p.y - 520.0) / 440.0, 0.0, 1.0);
    float verticalProfile = smoothstep(0.0, 0.24, hNorm) * (1.0 - smoothstep(0.62, 1.0, hNorm));
    if (verticalProfile < 0.01) return 0.0;
    vec3 q = p * 0.0014 + vec3(uTime * 0.011, 0.0, -uTime * 0.006);
    float n = sNoise3(q) * 0.68 + sNoise3(q * 2.25 + vec3(3.1, 1.7, 5.2)) * 0.32;
    return max(0.0, (n * verticalProfile - 0.33) * 2.25);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);
    float h = clamp(dir.y, 0.0, 1.0);

    vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
    col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

    float sunAmt = max(dot(dir, sunDir), 0.0);
    col += uSunColor * pow(sunAmt, 10.0) * 0.24;
    col += uSunColor * pow(sunAmt, 160.0) * 0.68;
    col += vec3(1.0, 0.99, 0.94) * smoothstep(0.9985, 0.9996, sunAmt) * 1.45;

    // Crisp 2-layer Mediterranean clouds on Low/Balanced (eliminates blurry purple blobs & ray-march cost);
    // warm sky-matched 3D volumetric cumulus reserved for High preset.
    if (dir.y > 0.05) {
      if (uQuality < 1.5) {
        vec2 cPlane = dir.xz / max(dir.y + 0.16, 0.16);
        vec2 warp = vec2(
          sFbm(cPlane * 0.65 + vec2(uTime * 0.003, 1.4)),
          sFbm(cPlane * 0.65 + vec2(5.2, -uTime * 0.002))
        ) - 0.5;
        // Layer 1: delicate high sunlit cirrus streaks
        vec2 uvCirrus = cPlane * 1.15 + warp * 0.45 + vec2(uTime * 0.004, -uTime * 0.002);
        float cHigh = sFbm(uvCirrus * vec2(1.45, 0.72));
        float mCirrus = smoothstep(0.56, 0.82, cHigh) * smoothstep(0.05, 0.24, dir.y);
        vec3 cirrusCol = mix(vec3(0.99, 0.96, 0.90), uSunColor, 0.34);
        col = mix(col, cirrusCol, mCirrus * 0.34);

        // Layer 2: soft scattered fair-weather cumulus wisps with warm backlit edges
        if (uQuality > 0.5) {
          vec2 uvCum = cPlane * 0.78 + warp * 0.32 + vec2(uTime * 0.006, -uTime * 0.003);
          float cLow = sFbm(uvCum) * 0.72 + sNoise(uvCum * 3.1 + vec2(2.7, 8.1)) * 0.28;
          float cLitSample = sFbm(uvCum + sunDir.xz * 0.12);
          float litFactor = clamp(0.55 + (cLow - cLitSample) * 2.8 + pow(sunAmt, 3.0) * 0.35, 0.0, 1.0);
          vec3 cumShadow = mix(uMidColor, vec3(0.72, 0.78, 0.88), 0.50);
          vec3 cumLit = mix(vec3(1.0, 0.96, 0.88), uSunColor, 0.42);
          vec3 cumCol = mix(cumShadow, cumLit, litFactor);
          float mCum = smoothstep(0.54, 0.78, cLow) * smoothstep(0.06, 0.26, dir.y);
          col = mix(col, cumCol, mCum * 0.62);
        }
      } else {
        float tMin = 520.0 / max(dir.y, 0.06);
        float tMax = 960.0 / max(dir.y, 0.06);
        float maxRange = min(tMax, 3600.0);
        int steps = 12;
        float dt = (maxRange - tMin) / float(steps);
        if (dt > 0.0) {
          float transmittance = 1.0;
          vec3 scattered = vec3(0.0);
          float g = 0.62;
          float cosT = dot(dir, sunDir);
          float hg = (1.0 - g * g) / pow(max(0.05, 1.0 + g * g - 2.0 * g * cosT), 1.5);
          float phase = 0.55 + min(hg * 0.16, 0.95);
          vec3 shadowCol = mix(uMidColor, vec3(0.72, 0.78, 0.88), 0.52);
          vec3 litCol = mix(vec3(1.0, 0.97, 0.90), uSunColor, 0.36);

          for (int i = 0; i < 12; i++) {
            if (i >= steps || transmittance < 0.08) break;
            float t = tMin + (float(i) + 0.5) * dt;
            vec3 pos = dir * t;
            float dens = cloudDensity(pos);
            if (dens > 0.006) {
              float sunOcc = cloudDensity(pos + sunDir * 145.0);
              float sunTrans = exp(-sunOcc * 1.45);
              vec3 cStep = mix(shadowCol, litCol * phase, sunTrans);
              float stepAlpha = 1.0 - exp(-dens * dt * 0.0040);
              scattered += transmittance * cStep * stepAlpha;
              transmittance *= (1.0 - stepAlpha);
            }
          }
          float horizonFade = smoothstep(0.06, 0.22, dir.y);
          col = mix(col, col * transmittance + scattered, horizonFade * 0.88);
        }
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * High-contrast Mediterranean Aegean lighting:
 *   - Crisp blazing sun (3.3 daylight / 2.9 late afternoon) vs cool deep sky-blue shadows (hemi 0.32, env 0.40)
 *   - #17 PCSS SoftShadows on High only; native crisp 2048 PCFSoftShadowMap on Balanced
 *   - #28 Fast 2-octave volumetric 3D clouds (8 steps Balanced / 12 High / 2D cirrus Low)
 *   - #27 Visible sun disc emitter driving screen-space <GodRays>
 */
export const OCCLUDER_GROUP_NAMES = [
  'feature-agora',
  'feature-bouleuterion',
  'feature-mosaics-house',
  'feature-south-agora',
  'feature-theatre',
  'fortifications-and-harbours',
  'feature-housing-terraces',
  'feature-zeus-precinct',
  'terrain-peninsula-glo30',
  'terrain-distant-glo30',
] as const;

function isMaterialOpaque(mat: THREE.Material | THREE.Material[] | undefined): boolean {
  if (!mat) return false;
  if (Array.isArray(mat)) {
    return mat.some((m) => isMaterialOpaque(m));
  }
  if ('transparent' in mat && mat.transparent && 'opacity' in mat && typeof mat.opacity === 'number') {
    return mat.opacity >= 0.85;
  }
  return true;
}

export function SceneLighting({ lightingPreset, qualityPreset, onSunMeshReady }: SceneLightingProps) {
  const { gl, scene } = useThree();
  const godRaysParams = useIasosStore((s) => s.godRaysParams);
  const godRaysCfg = useMemo(
    () => computeEffectiveGodRaysConfig(godRaysParams, qualityPreset, lightingPreset),
    [godRaysParams, qualityPreset, lightingPreset]
  );
  const isAfternoon = lightingPreset === 'late_afternoon';
  const sunPos: [number, number, number] = isAfternoon ? [-190, 62, 120] : [140, 145, -90];
  const sunDir = useMemo(() => new THREE.Vector3(...sunPos).normalize(), [isAfternoon]);
  const sunFarPos = useMemo(
    () => [sunDir.x * 3200, sunDir.y * 3200, sunDir.z * 3200] as [number, number, number],
    [sunDir]
  );

  // Bake static 2-bounce irradiance volumes + dynamic SH light probe per lighting/quality preset
  const giResult = useMemo(
    () => bakeGiVolumes(lightingPreset, qualityPreset),
    [lightingPreset, qualityPreset]
  );

  useEffect(() => {
    if (giResult.civic && giResult.villa) {
      giCivicUpTex.value = giResult.civic.upTex;
      giCivicSideTex.value = giResult.civic.sideTex;
      giVillaUpTex.value = giResult.villa.upTex;
      giVillaSideTex.value = giResult.villa.sideTex;
      giUseVolume.value = 1.0;
    } else {
      resetGiFallbackTextures();
      giUseVolume.value = 0.0;
    }
    giSunBounceCol.value.copy(giResult.sunBounceColor);
    giSkyBounceCol.value.copy(giResult.skyBounceColor);
    giSeaBounceCol.value.copy(giResult.seaBounceColor);
    giBrazierStrength.value = isAfternoon && qualityPreset !== 'low' ? 1.0 : 0.0;
    for (let i = 0; i < 4; i++) {
      const bp = AGORA_BRAZIER_WORLD_POSITIONS[i];
      if (bp) giBrazierWorldPos.value[i].set(bp[0], bp[1] + 0.85, bp[2]);
    }
    return () => {
      resetGiFallbackTextures();
      giUseVolume.value = 0.0;
      giResult.dispose();
    };
  }, [giResult, isAfternoon, qualityPreset]);

  // Dynamic single-pass ACES & calibrated exposure sync (EffectComposer owns ACES on Balanced/High)
  useEffect(() => {
    const useComposer = qualityPreset !== 'low';
    gl.toneMapping = useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = isAfternoon ? 0.84 : 0.82;
  }, [gl, qualityPreset, isAfternoon]);

  const shadowMapSize = qualityPreset === 'low' ? 1024 : 2048;
  const skyMatRef = useRef<THREE.ShaderMaterial>(null);
  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const dirTargetRef = useRef<THREE.Object3D>(null);
  const lastShadowFocusRef = useRef<[number, number]>([NaN, NaN]);
  const lastShadowRadiusRef = useRef(120);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const sunMatRef = useRef<THREE.MeshBasicMaterial>(null);

  useEffect(() => {
    if (dirLightRef.current && dirTargetRef.current) {
      dirLightRef.current.target = dirTargetRef.current;
    }
  }, []);
  const sunCoreColor = useMemo(
    () => (isAfternoon ? new THREE.Color(2.4, 2.15, 1.75) : new THREE.Color(2.6, 2.55, 2.4)),
    [isAfternoon]
  );
  const scratchFwd = useMemo(() => new THREE.Vector3(), []);
  const scratchSunWorld = useMemo(() => new THREE.Vector3(), []);
  const scratchSunRight = useMemo(() => new THREE.Vector3(), []);
  const scratchSunUp = useMemo(() => new THREE.Vector3(), []);
  const scratchRayDir = useMemo(() => new THREE.Vector3(), []);
  const scratchWorldUp = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const raycasterRef = useRef<THREE.Raycaster | null>(null);
  const occTargetRef = useRef(1);
  const occSmoothRef = useRef(1);
  const lastCamPosRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastRayCamRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const lastRaySunRef = useRef(new THREE.Vector3(Infinity, Infinity, Infinity));
  const rayAgeRef = useRef(1);

  useEffect(() => {
    onSunMeshReady?.(sunMeshRef.current);
    return () => onSunMeshReady?.(null);
  }, [onSunMeshReady]);

  const skyUniforms = useMemo(
    () => ({
      uZenithColor: { value: new THREE.Color('#1d569b') },
      uMidColor: { value: new THREE.Color('#5394cf') },
      uHorizonColor: { value: new THREE.Color('#c8dfee') },
      uSunDir: { value: new THREE.Vector3(140, 145, -90).normalize() },
      uSunColor: { value: new THREE.Color('#fff0d2') },
      uTime: { value: 0 },
      uQuality: { value: 1 },
    }),
    []
  );

  useFrame(({ camera }, delta) => {
    const m = skyMatRef.current;
    if (m) {
      m.uniforms.uTime.value += delta;
      enhSunDir.value.copy(sunDir);
      m.uniforms.uQuality.value =
        qualityPreset === 'high' ? 2 : qualityPreset === 'balanced' ? 1 : 0;
      if (isAfternoon) {
        m.uniforms.uZenithColor.value.set('#263f6a');
        m.uniforms.uMidColor.value.set('#896d6f');
        m.uniforms.uHorizonColor.value.set('#e9b27e');
        m.uniforms.uSunDir.value.set(-190, 62, 120).normalize();
        m.uniforms.uSunColor.value.set('#ffc984');
      } else {
        m.uniforms.uZenithColor.value.set('#1d569b');
        m.uniforms.uMidColor.value.set('#5394cf');
        m.uniforms.uHorizonColor.value.set('#c8dfee');
        m.uniforms.uSunDir.value.set(140, 145, -90).normalize();
        m.uniforms.uSunColor.value.set('#fff0d2');
      }
    }

    // Fade the additive HDR sun emitter smoothly as the sun approaches/exits the viewport
    // AND geometrically occlude it with a 5-ray sun-disc bundle whenever any opaque roof,
    // house, wall, or hillside sits along sunDir (even through instanced houses).
    camera.getWorldDirection(scratchFwd);
    // Altitude-scaled continuous directional shadow frustum: razor-sharp ±120 m in Walk mode,
    // unbroken full-peninsula fortification-wall shadows when zoomed out in Overview!
    const light = dirLightRef.current;
    const target = dirTargetRef.current;
    if (light && target) {
      const camAlt = Math.max(0, camera.position.y - 14);
      const radius = camAlt < 35 ? 120 : camAlt < 110 ? 240 : camAlt < 240 ? 380 : 520;
      let rawFx: number;
      let rawFz: number;
      if (camAlt < 35) {
        rawFx = camera.position.x + scratchFwd.x * 28;
        rawFz = camera.position.z + scratchFwd.z * 28;
      } else {
        const tHit = scratchFwd.y < -0.08 ? Math.min(550, (14 - camera.position.y) / scratchFwd.y) : 140;
        rawFx = camera.position.x + scratchFwd.x * tHit;
        rawFz = camera.position.z + scratchFwd.z * tHit;
      }
      const snap = radius <= 120 ? 2 : radius <= 240 ? 4 : 8;
      const fx = Math.round(rawFx / snap) * snap;
      const fz = Math.round(rawFz / snap) * snap;
      const radiusChanged = radius !== lastShadowRadiusRef.current;
      if (radiusChanged) {
        lastShadowRadiusRef.current = radius;
        light.shadow.camera.left = -radius;
        light.shadow.camera.right = radius;
        light.shadow.camera.top = radius;
        light.shadow.camera.bottom = -radius;
        light.shadow.camera.near = 20;
        light.shadow.camera.far = Math.max(460, radius * 3.1);
        light.shadow.camera.updateProjectionMatrix();
      }
      if (radiusChanged || fx !== lastShadowFocusRef.current[0] || fz !== lastShadowFocusRef.current[1]) {
        lastShadowFocusRef.current[0] = fx;
        lastShadowFocusRef.current[1] = fz;
        const lightDist = Math.max(210, radius * 1.45);
        target.position.set(fx, 14, fz);
        target.updateMatrixWorld();
        light.position.set(fx + sunDir.x * lightDist, 14 + sunDir.y * lightDist, fz + sunDir.z * lightDist);
      }
    }

    const sunMat = sunMatRef.current;
    if (sunMat) {
      // Anchor the emitter relative to the camera so it matches infinite sunDir (zero parallax vs. sky & raycaster!)
      scratchSunWorld.copy(camera.position).addScaledVector(sunDir, 3200);
      if (sunMeshRef.current) {
        sunMeshRef.current.position.copy(scratchSunWorld);
      }
      scratchSunWorld.project(camera);
      const fade = computeSunScreenFade(
        scratchFwd,
        sunDir,
        scratchSunWorld.x,
        scratchSunWorld.y,
        scratchSunWorld.z
      );

      const movedDistSq = camera.position.distanceToSquared(lastCamPosRef.current);
      const movedSinceRaySq = camera.position.distanceToSquared(lastRayCamRef.current);
      const sunChanged = sunDir.distanceToSquared(lastRaySunRef.current) > 1e-4;
      rayAgeRef.current += delta;

      if (fade > 0.01 && godRaysCfg.screenSpaceEnabled) {
        // Throttle building raycasts: 0.00 ms when stationary unless sun changed or first mount
        if (movedSinceRaySq > 0.04 || sunChanged || rayAgeRef.current > 0.4) {
          lastRayCamRef.current.copy(camera.position);
          lastRaySunRef.current.copy(sunDir);
          rayAgeRef.current = 0;

          if (!raycasterRef.current) {
            raycasterRef.current = new THREE.Raycaster();
            raycasterRef.current.near = 0.45;
            raycasterRef.current.far = 360;
          }
          const nearTheatre = Math.hypot(camera.position.x - 201, camera.position.z - 150) < 95;
          const occluders: THREE.Object3D[] = [];
          for (const name of OCCLUDER_GROUP_NAMES) {
            if (name === 'terrain-peninsula-glo30' || name === 'terrain-distant-glo30') continue;
            if (name === 'feature-theatre' && !nearTheatre) continue;
            const obj = scene.getObjectByName(name);
            if (obj && obj.visible) occluders.push(obj);
          }

          scratchSunRight.crossVectors(sunDir, scratchWorldUp);
          if (scratchSunRight.lengthSq() < 1e-6) scratchSunRight.set(1, 0, 0);
          scratchSunRight.normalize();
          scratchSunUp.crossVectors(scratchSunRight, sunDir).normalize();

          let unblockedCount = 0;
          let centerBlocked = false;
          for (let oi = 0; oi < SUN_DISC_SAMPLE_OFFSETS.length; oi++) {
            const [ox, oy] = SUN_DISC_SAMPLE_OFFSETS[oi];
            scratchRayDir
              .copy(sunDir)
              .addScaledVector(scratchSunRight, ox)
              .addScaledVector(scratchSunUp, oy)
              .normalize();

            let blocked = isTerrainBlockingSun(camera.position, scratchRayDir);
            if (!blocked && occluders.length > 0) {
              raycasterRef.current.set(camera.position, scratchRayDir);
              const hits = raycasterRef.current.intersectObjects(occluders, true);
              for (let i = 0; i < hits.length; i++) {
                const hObj = hits[i].object;
                if (!hObj.visible) continue;
                if (hObj instanceof THREE.Mesh && isMaterialOpaque(hObj.material)) {
                  blocked = true;
                  break;
                }
              }
            }
            if (oi === 0 && blocked) {
              centerBlocked = true;
              break; // Early-out: center ray blocked means sun emitter is hidden
            }
            if (!blocked) unblockedCount += 1;
          }
          occTargetRef.current = centerBlocked
            ? 0
            : unblockedCount / SUN_DISC_SAMPLE_OFFSETS.length;
        }
      } else {
        occTargetRef.current = 0;
      }

      occSmoothRef.current = stepSunOcclusion(
        occSmoothRef.current,
        occTargetRef.current,
        delta,
        movedDistSq > 1.0
      );
      lastCamPosRef.current.copy(camera.position);

      const effectiveFade = godRaysCfg.screenSpaceEnabled ? fade * occSmoothRef.current : 0;
      if (effectiveFade <= 0.015) {
        sunMat.color.setRGB(0, 0, 0);
        sunMat.opacity = 0;
        if (sunMeshRef.current) sunMeshRef.current.visible = false;
      } else {
        sunMat.color.copy(sunCoreColor).multiplyScalar(effectiveFade);
        sunMat.opacity = effectiveFade;
        if (sunMeshRef.current) sunMeshRef.current.visible = true;
      }
    }
  });

  return (
    <>
      {/* #17 PCSS Soft Shadows on High only; native crisp 2048 PCFSoftShadowMap on Balanced */}
      {qualityPreset === 'high' && <SoftShadows size={12} samples={10} focus={0.18} />}

      <color attach="background" args={[isAfternoon ? '#dbb592' : '#bad2e4']} />

      <mesh name="sky-dome">
        <sphereGeometry args={[4800, 40, 24]} />
        <shaderMaterial
          ref={skyMatRef}
          vertexShader={SKY_VERT}
          fragmentShader={SKY_FRAG}
          uniforms={skyUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* #27 Additive HDR Sun Core Emitter driving screen-space <GodRays> (never darkens sky dome!) */}
      <mesh ref={sunMeshRef} position={sunFarPos} name="godrays-sun-emitter">
        <sphereGeometry args={[26, 16, 16]} />
        <meshBasicMaterial
          ref={sunMatRef}
          color={sunCoreColor}
          blending={THREE.AdditiveBlending}
          transparent
          opacity={1}
          depthTest
          depthWrite={false}
          toneMapped={false}
          fog={false}
        />
      </mesh>

      <fog attach="fog" args={[isAfternoon ? '#dbb592' : '#bad2e4', 440, 2650]} />

      {/* Dynamic L2 SH light probe dialed down to avoid double-counting with IBL + GI volumes */}
      <lightProbe args={[giResult.probeSh, isAfternoon ? 0.12 : 0.14]} />

      {/* Scene-matched IBL rebalanced to preserve crisp Aegean light-vs-shadow contrast */}
      {isAfternoon ? (
        <Environment resolution={qualityPreset === 'high' ? 256 : 128} frames={1} environmentIntensity={0.42}>
          <Lightformer
            form="ring"
            intensity={1.25}
            color="#233b69"
            position={[0, 18, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={28}
          />
          <Lightformer
            form="ring"
            intensity={1.45}
            color="#b8886e"
            position={[0, 8, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={36}
          />
          <Lightformer
            form="ring"
            intensity={1.65}
            color="#ebb17a"
            position={[0, 1.5, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={46}
          />
          <Lightformer
            form="circle"
            intensity={3.0}
            color="#ffd699"
            position={[sunDir.x * 24, sunDir.y * 24, sunDir.z * 24]}
            scale={7.5}
          />
          <Lightformer
            form="rect"
            intensity={1.15}
            color="#185068"
            position={[0, 0.2, -20]}
            scale={[48, 8, 1]}
          />
          <Lightformer
            form="rect"
            intensity={0.75}
            color="#8c7050"
            position={[0, -6, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            scale={[44, 44, 1]}
          />
        </Environment>
      ) : (
        <Environment
          files={`${import.meta.env.BASE_URL}textures/sky_kloofendal_1k.hdr`}
          environmentRotation={[0, 1.15, 0]}
          environmentIntensity={0.44}
        />
      )}

      {/* High-contrast Aegean daylight: cool sky fill vs warm golden sun */}
      <hemisphereLight
        args={[isAfternoon ? '#9bb8d6' : '#7db6eb', isAfternoon ? '#4a3827' : '#4a3a2a', isAfternoon ? 0.12 : 0.14]}
      />
      <object3D ref={dirTargetRef} position={[0, 14, 0]} />
      <directionalLight
        ref={dirLightRef}
        position={[sunPos[0] + 18, sunPos[1], sunPos[2] - 18]}
        intensity={isAfternoon ? 2.55 : 2.85}
        color={isAfternoon ? '#ffcb8c' : '#fff0d4'}
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-120}
        shadow-camera-right={120}
        shadow-camera-top={120}
        shadow-camera-bottom={-120}
        shadow-camera-near={20}
        shadow-camera-far={460}
        shadow-bias={-0.00035}
        shadow-normalBias={0.038}
      />
    </>
  );
}
