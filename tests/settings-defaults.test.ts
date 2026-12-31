import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('restores only explicitly saved preferences and respects URL overrides', async () => {
  const data = new Map<string, string>();
  const location = { search: '' };
  vi.stubGlobal('window', {
    location,
    localStorage: { getItem: data.get.bind(data), setItem: data.set.bind(data) },
  });
  const { useIasosStore, saveSettingsDefaults } = await import('../src/state/useIasosStore.ts');
  const state = useIasosStore.getState();
  state.setShowSettings(true);
  state.setLightingPreset('daylight');
  state.setQualityPreset('high');
  state.updateSettings({ fov: 78 });
  state.updateTextureParams({ weathering: 0.75 });
  state.updateAgora('walls', { weathering: 1.35 });
  expect(saveSettingsDefaults()).toBe(true);
  state.updateSettings({ fov: 60 });
  state.setLightingPreset('late_afternoon');
  location.search = '?gi=off';
  vi.resetModules();
  const restored = (await import('../src/state/useIasosStore.ts')).useIasosStore.getState();
  expect(restored).toMatchObject({
    settings: { fov: 78 }, lightingPreset: 'daylight', qualityPreset: 'high',
    textureParams: { weathering: 0.75 }, giEnabled: false, showSettings: false,
    agoraFinishes: { walls: { weathering: 1.35 }, paving: { weathering: 1 } },
  });
});

it('reports unavailable storage without crashing', async () => {
  vi.stubGlobal('window', { location: { search: '' }, localStorage: null });
  const { saveSettingsDefaults } = await import('../src/state/useIasosStore.ts');
  expect(saveSettingsDefaults()).toBe(false);
});

it('exports valid JSON settings snapshot with 3x upper slider ranges preserved', async () => {
  vi.stubGlobal('window', { location: { search: '' }, localStorage: null });
  const { useIasosStore, formatSettingsSnapshotJson } = await import('../src/state/useIasosStore.ts');
  const st = useIasosStore.getState();
  st.setGiIntensity(4.2);
  st.updateNormalParams({ normalIntensity: 5.5 });
  st.updateTextureParams({ weathering: 4.0 });
  const parsed = JSON.parse(formatSettingsSnapshotJson());
  expect(parsed.giIntensity).toBeCloseTo(4.2, 2);
  expect(parsed.normalParams.normalIntensity).toBeCloseTo(5.5, 2);
  expect(parsed.textureParams.weathering).toBeCloseTo(4.0, 2);
});

it('defaults vegetation and terrain rocks to on, persists toggles, and honors URL overrides', async () => {
  const data = new Map<string, string>();
  const location = { search: '' };
  vi.stubGlobal('window', {
    location,
    localStorage: { getItem: data.get.bind(data), setItem: data.set.bind(data) },
  });
  const { useIasosStore, saveSettingsDefaults } = await import('../src/state/useIasosStore.ts');
  const st = useIasosStore.getState();
  expect(st.showVegetation).toBe(true);
  expect(st.showTerrainRocks).toBe(true);

  st.setShowVegetation(false);
  st.setShowTerrainRocks(false);
  expect(saveSettingsDefaults()).toBe(true);

  vi.resetModules();
  const restored = (await import('../src/state/useIasosStore.ts')).useIasosStore.getState();
  expect(restored.showVegetation).toBe(false);
  expect(restored.showTerrainRocks).toBe(false);

  location.search = '?veg=on&rocks=on';
  vi.resetModules();
  const enabled = (await import('../src/state/useIasosStore.ts')).useIasosStore.getState();
  expect(enabled.showVegetation).toBe(true);
  expect(enabled.showTerrainRocks).toBe(true);

  location.search = '?veg=off&rocks=off';
  vi.resetModules();
  const overridden = (await import('../src/state/useIasosStore.ts')).useIasosStore.getState();
  expect(overridden.showVegetation).toBe(false);
  expect(overridden.showTerrainRocks).toBe(false);
});

it('clears legacy saved defaults (v1-v4) so the new Dawn default takes effect automatically', async () => {
  const data = new Map<string, string>([
    ['iasos150ce.defaults.v4', JSON.stringify({ lightingPreset: 'late_afternoon' })],
    ['iasos150ce.defaults.v1', JSON.stringify({ lightingPreset: 'daylight' })],
  ]);
  vi.stubGlobal('window', {
    location: { search: '' },
    localStorage: {
      getItem: data.get.bind(data),
      setItem: data.set.bind(data),
      removeItem: data.delete.bind(data),
    },
  });
  const { useIasosStore } = await import('../src/state/useIasosStore.ts');
  expect(useIasosStore.getState().lightingPreset).toBe('sunrise');
  expect(data.has('iasos150ce.defaults.v4')).toBe(false);
  expect(data.has('iasos150ce.defaults.v1')).toBe(false);
});
