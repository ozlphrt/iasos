import * as THREE from 'three';
import { getLightingPresetConfig } from './sunDirection.ts';
import type { LightingPreset } from '../state/useIasosStore.ts';

/**
 * Shared atmospheric aerial-perspective uniforms (updated live without shader rebuilds).
 * Combines height-exponential Aegean coastal haze, Mie forward sun scattering, and a
 * soft backlit rim-wrap factor so midground/far hills, trees, and architecture separate
 * into natural atmospheric depth planes with ~0 ms shader overhead.
 */
export const atmoDensity = { value: 1.0 };
export const atmoFogFarColor = { value: new THREE.Color('#bfa295') };
export const atmoFogSunColor = { value: new THREE.Color('#f5be80') };
export const atmoValleyColor = { value: new THREE.Color('#d9b596') };
export const atmoSunDir = { value: new THREE.Vector3(-190, 62, 120).normalize() };
export const atmoLightWrap = { value: 1.0 };

/**
 * Soft-saturates the Settings `atmosphericDensity` slider (0..6) so default 1.0 stays
 * natural coastal haze (~1.0), 0.0 is crystal clear, and high values never white-out.
 */
export function computeEffectiveAtmoDensity(rawDensity: number): number {
  const safe = Number.isFinite(rawDensity) ? Math.max(0, rawDensity) : 1.0;
  return 1.85 * (1 - Math.exp(-safe * 0.78));
}

export function syncAtmospherePreset(
  lightingPreset: LightingPreset,
  rawDensity = 1.0
): void {
  const eff = computeEffectiveAtmoDensity(rawDensity);
  atmoDensity.value = eff;
  atmoLightWrap.value = Math.max(0, Math.min(1.5, 0.35 + eff * 0.65));

  const cfg = getLightingPresetConfig(lightingPreset);
  atmoSunDir.value.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]).normalize();
  if (lightingPreset === 'late_afternoon') {
    atmoFogFarColor.value.set('#bfa295');
    atmoFogSunColor.value.set('#f5be80');
    atmoValleyColor.value.set('#d9b596');
  } else if (lightingPreset === 'sunrise') {
    atmoFogFarColor.value.set('#c49894');
    atmoFogSunColor.value.set('#ffb982');
    atmoValleyColor.value.set('#e0b398');
  } else if (lightingPreset === 'full_moon') {
    atmoFogFarColor.value.set('#14243d');
    atmoFogSunColor.value.set('#466794');
    atmoValleyColor.value.set('#1b304f');
  } else {
    atmoFogFarColor.value.set('#a8c2d8');
    atmoFogSunColor.value.set('#f5ead6');
    atmoValleyColor.value.set('#c9dbe8');
  }
}

export function bindAtmosphereUniforms(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uAtmoDensity = atmoDensity;
  shader.uniforms.uAtmoFogFarColor = atmoFogFarColor;
  shader.uniforms.uAtmoFogSunColor = atmoFogSunColor;
  shader.uniforms.uAtmoValleyColor = atmoValleyColor;
  shader.uniforms.uAtmoSunDir = atmoSunDir;
  shader.uniforms.uAtmoLightWrap = atmoLightWrap;
}

export const GLSL_ATMO_UNIFORMS = /* glsl */ `
uniform float uAtmoDensity;
uniform vec3 uAtmoFogFarColor;
uniform vec3 uAtmoFogSunColor;
uniform vec3 uAtmoValleyColor;
uniform vec3 uAtmoSunDir;
uniform float uAtmoLightWrap;
`;

/**
 * Fragment chunk replacing `#include <fog_fragment>` with height-exponential Aegean aerial
 * perspective, low coastal valley mist veil, Mie sun in-scattering, and subtle shadow lift.
 */
export function buildAtmoFogFragmentChunk(worldPosVar: string): string {
  return /* glsl */ `{
  vec3 _atVec = ${worldPosVar} - cameraPosition;
  float _atDist = length(_atVec);
  if (_atDist > 48.0 && uAtmoDensity > 0.001) {
    vec3 _atRay = _atVec / _atDist;
    float _atD = _atDist - 48.0;
    float _atHAvg = max(0.0, 0.5 * (cameraPosition.y + ${worldPosVar}.y));
    float _atHeightFactor = 0.62 + 0.38 * exp(-_atHAvg * 0.025);
    float _atBase = 1.0 - exp(-_atD * 0.00145 * _atHeightFactor * uAtmoDensity);
    float _atValley = exp(-max(0.0, ${worldPosVar}.y - 1.5) * 0.068) * (1.0 - exp(-_atD * 0.0022 * uAtmoDensity)) * 0.18;
    float _atSunDot = max(dot(_atRay, normalize(uAtmoSunDir)), 0.0);
    float _atMie = pow(_atSunDot, 5.0) * 0.65 + pow(_atSunDot, 1.8) * 0.35;
    float _atWrap = (1.0 - smoothstep(-0.05, 0.35, _atRay.y)) * pow(_atSunDot, 4.0) * 0.16 * uAtmoDensity;
    float _atFogAmt = clamp(_atBase + _atValley + _atWrap * smoothstep(45.0, 260.0, _atDist), 0.0, 0.90);
    vec3 _atBaseCol = mix(uAtmoFogFarColor, uAtmoValleyColor, clamp(_atValley * 2.2, 0.0, 0.72));
    vec3 _atCol = mix(_atBaseCol, uAtmoFogSunColor, clamp(_atMie * 0.78, 0.0, 0.92));
    // Gentle distance micro-contrast compression preserves distant hillside tree depth without snowball bleaching
    float _atSoft = smoothstep(130.0, 440.0, _atDist) * clamp(uAtmoDensity, 0.0, 1.25);
    float _atLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(_atLum), _atCol, 0.34), _atSoft * 0.10);
    // Gentle shadow-black lift across midground silhouettes so distant trunks/rocks soften into air
    float _atLift = smoothstep(65.0, 340.0, _atDist) * 0.032 * uAtmoDensity;
    gl_FragColor.rgb = max(gl_FragColor.rgb, _atBaseCol * _atLift);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, _atCol, _atFogAmt);
  }
}`;
}
