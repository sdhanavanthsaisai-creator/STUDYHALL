import { describe, expect, test } from 'bun:test';
import { buildSeed } from '@/lib/nexus/seed';

// Simulate a browser's localStorage before the persisted store module loads.
const memory = new Map<string, string>();
const fakeStorage: Storage = {
  get length() { return memory.size; },
  clear: () => memory.clear(),
  getItem: (key) => memory.get(key) ?? null,
  key: (index) => Array.from(memory.keys())[index] ?? null,
  removeItem: (key) => { memory.delete(key); },
  setItem: (key, value) => { memory.set(key, String(value)); },
};
(globalThis as unknown as { localStorage: Storage }).localStorage = fakeStorage;

const { useNexus } = await import('@/lib/nexus/store');

describe('weather settings persistence', () => {
  test('custom weather writes the current schema and survives a rehydrate (reload)', async () => {
    memory.clear();
    useNexus.setState({ ...buildSeed(), _hydrated: true });
    useNexus.getState().setSetting({ weatherMode: 'custom', customWeather: 'lofi_rain' });

    const raw = memory.get('nexusos-data-v1');
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw!) as { version: number; state: { settings: { weatherMode: string; customWeather: string; geminiKey: string; openaiKey: string } } };
    expect(saved.version).toBe(14);
    expect(saved.state.settings.weatherMode).toBe('custom');
    expect(saved.state.settings.customWeather).toBe('lofi_rain');
    // BYOK keys still never reach storage.
    expect(saved.state.settings.geminiKey).toBe('');
    expect(saved.state.settings.openaiKey).toBe('');

    // Simulate a fresh boot: reset in-memory state to seed defaults (which
    // rewrites storage), restore the saved blob as a reload would see it, then
    // rehydrate from persisted storage.
    const savedBlob = raw!;
    useNexus.setState({ ...buildSeed(), _hydrated: false });
    expect(useNexus.getState().settings.weatherMode).toBe('auto');
    memory.set('nexusos-data-v1', savedBlob);
    await useNexus.persist.rehydrate();
    expect(useNexus.getState().settings.weatherMode).toBe('custom');
    expect(useNexus.getState().settings.customWeather).toBe('lofi_rain');

    // Back to Auto also persists.
    useNexus.getState().setSetting({ weatherMode: 'auto' });
    const autoBlob = memory.get('nexusos-data-v1')!;
    useNexus.setState({ ...buildSeed(), _hydrated: false });
    memory.set('nexusos-data-v1', autoBlob);
    await useNexus.persist.rehydrate();
    expect(useNexus.getState().settings.weatherMode).toBe('auto');
    expect(useNexus.getState().settings.customWeather).toBe('lofi_rain');
  });

  test('a pre-weather v12 save migrates to Auto with Sakura Breeze fallback', () => {
    const old = buildSeed();
    const settings = { ...old.settings } as Partial<typeof old.settings>;
    delete settings.weatherMode;
    delete settings.customWeather;
    const migrate = useNexus.persist.getOptions().migrate;
    expect(migrate).toBeTruthy();
    const migrated = migrate!({ ...old, settings }, 12) as typeof old;
    expect(migrated.settings.weatherMode).toBe('auto');
    expect(migrated.settings.customWeather).toBe('sakura_breeze');
  });
});
