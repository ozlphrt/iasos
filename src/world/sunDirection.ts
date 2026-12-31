import type { LightingPreset } from '../state/useIasosStore.ts';

// West-southwest, about 26° above the horizon. The clear preset retains its neutral sky.
export const DAYLIGHT_SUN: [number, number, number] = [-190, 103, 87];

export const LIGHTING_PRESET_ORDER: ReadonlyArray<LightingPreset> = [
  'sunrise',
  'daylight',
  'late_afternoon',
  'full_moon',
];

export interface LightingPresetConfig {
  id: LightingPreset;
  label: string;
  shortLabel: string;
  sunPos: [number, number, number];
  dirColor: string;
  dirIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  envIntensity: number;
  exposure: number;
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  bgColor: string;
  fogColor: string;
  probeIntensity: number;
  fireScale: number;
  interiorGlow: number;
  isNight: boolean;
}

const PRESET_CONFIGS: Record<LightingPreset, LightingPresetConfig> = {
  daylight: {
    id: 'daylight',
    label: 'Daylight',
    shortLabel: 'Day',
    sunPos: DAYLIGHT_SUN,
    dirColor: '#fff0d4',
    dirIntensity: 2.15,
    hemiSky: '#7db6eb',
    hemiGround: '#4a3a2a',
    hemiIntensity: 0.14,
    envIntensity: 0.2,
    exposure: 0.68,
    skyZenith: '#1d569b',
    skyMid: '#5394cf',
    skyHorizon: '#c8dfee',
    sunColor: '#fff0d2',
    bgColor: '#bad2e4',
    fogColor: '#bad2e4',
    probeIntensity: 0.14,
    fireScale: 0.35,
    interiorGlow: 0.0,
    isNight: false,
  },
  sunrise: {
    id: 'sunrise',
    label: 'Sunrise',
    shortLabel: 'Dawn',
    sunPos: [220, 38, -75],
    dirColor: '#ffc280',
    dirIntensity: 1.85,
    hemiSky: '#9fb2d4',
    hemiGround: '#4a342a',
    hemiIntensity: 0.15,
    envIntensity: 0.36,
    exposure: 0.86,
    skyZenith: '#2e4268',
    skyMid: '#a87d82',
    skyHorizon: '#f2b684',
    sunColor: '#ffba7c',
    bgColor: '#e2b18d',
    fogColor: '#e2b18d',
    probeIntensity: 0.14,
    fireScale: 0.85,
    interiorGlow: 0.55,
    isNight: false,
  },
  late_afternoon: {
    id: 'late_afternoon',
    label: 'Dusk (Default)',
    shortLabel: 'Dusk',
    sunPos: [-190, 62, 120],
    dirColor: '#ffcb8c',
    dirIntensity: 2.55,
    hemiSky: '#9bb8d6',
    hemiGround: '#4a3827',
    hemiIntensity: 0.12,
    envIntensity: 0.42,
    exposure: 0.84,
    skyZenith: '#284b7a',
    skyMid: '#7b94ad',
    skyHorizon: '#e8be92',
    sunColor: '#ffd294',
    bgColor: '#dbb592',
    fogColor: '#dbb592',
    probeIntensity: 0.12,
    fireScale: 1.15,
    interiorGlow: 0.82,
    isNight: false,
  },
  full_moon: {
    id: 'full_moon',
    label: 'Full Moon',
    shortLabel: 'Moon',
    sunPos: [135, 118, 165],
    dirColor: '#96bcf0',
    dirIntensity: 0.65,
    hemiSky: '#2d4872',
    hemiGround: '#121a28',
    hemiIntensity: 0.24,
    envIntensity: 0.28,
    exposure: 0.94,
    skyZenith: '#071024',
    skyMid: '#11213e',
    skyHorizon: '#1e3352',
    sunColor: '#dceaff',
    bgColor: '#13223a',
    fogColor: '#162844',
    probeIntensity: 0.16,
    fireScale: 1.95,
    interiorGlow: 1.0,
    isNight: true,
  },
};

export function getLightingPresetConfig(preset: LightingPreset): LightingPresetConfig {
  return PRESET_CONFIGS[preset] ?? PRESET_CONFIGS.late_afternoon;
}

export function normalizeLightingPreset(value: unknown): LightingPreset {
  if (value === 'daylight' || value === 'sunrise' || value === 'late_afternoon' || value === 'full_moon') {
    return value;
  }
  return 'late_afternoon';
}
