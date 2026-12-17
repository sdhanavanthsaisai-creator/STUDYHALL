import { describe, expect, test } from 'bun:test';
import {
  autoWeatherFor, resolveWeather, WEATHER_DEFAULTS, WEATHER_PRESET_ORDER, WEATHER_PRESETS,
  weatherParticleCount, withWeatherDefaults,
} from '@/lib/nexus/weather-system';

const day = { hour: 12, pomoPhase: 'idle' as const, streak: 4, season: 'spring' as const };

describe('weather system', () => {
  test('every preset has a complete definition and unique id', () => {
    for (const id of WEATHER_PRESET_ORDER) {
      const def = WEATHER_PRESETS[id];
      expect(def.id).toBe(id);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.sky).toMatch(/^#[0-9a-f]{6}$/i);
      expect(def.skyTop).toMatch(/^#[0-9a-f]{6}$/i);
      expect(def.sun).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(WEATHER_PRESET_ORDER).size).toBe(WEATHER_PRESET_ORDER.length);
  });

  test('auto rules follow clock, Pomodoro focus and season', () => {
    expect(autoWeatherFor({ ...day, hour: 7 })).toBe('misty_morning');
    expect(autoWeatherFor({ ...day, hour: 9.9 })).toBe('misty_morning');
    expect(autoWeatherFor({ ...day, hour: 10 })).toBe('sakura_breeze');
    expect(autoWeatherFor({ ...day, hour: 13, streak: 0 })).toBe('sakura_breeze');
    expect(autoWeatherFor({ ...day, hour: 17.5 })).toBe('golden_sunset');
    expect(autoWeatherFor({ ...day, hour: 18.9 })).toBe('golden_sunset');
    expect(autoWeatherFor({ ...day, hour: 20 })).toBe('starlit_night');
    expect(autoWeatherFor({ ...day, hour: 2 })).toBe('starlit_night');
    expect(autoWeatherFor({ ...day, hour: 12, season: 'winter' })).toBe('winter_snow');
    // Active deep-focus always overrides the clock.
    expect(autoWeatherFor({ ...day, hour: 7, pomoPhase: 'focus' })).toBe('lofi_rain');
    expect(autoWeatherFor({ ...day, hour: 21, pomoPhase: 'focus' })).toBe('lofi_rain');
    expect(autoWeatherFor({ ...day, hour: 21, pomoPhase: 'break' })).toBe('starlit_night');
  });

  test('custom mode overrides auto; auto mode ignores custom', () => {
    const ctx = { ...day, hour: 20 };
    expect(resolveWeather({ weatherMode: 'auto', customWeather: 'winter_snow' }, ctx)).toEqual({
      preset: 'starlit_night', mode: 'auto', autoPreset: 'starlit_night',
    });
    expect(resolveWeather({ weatherMode: 'custom', customWeather: 'winter_snow' }, ctx)).toEqual({
      preset: 'winter_snow', mode: 'custom', autoPreset: 'starlit_night',
    });
  });

  test('defaults heal missing and invalid stored settings', () => {
    expect(withWeatherDefaults({})).toEqual(WEATHER_DEFAULTS);
    expect(withWeatherDefaults({ weatherMode: 'custom', customWeather: 'lofi_rain' })).toEqual({
      weatherMode: 'custom', customWeather: 'lofi_rain',
    });
    expect(withWeatherDefaults({ weatherMode: 'storm', customWeather: 'hail' } as never)).toEqual(WEATHER_DEFAULTS);
  });

  test('phone particle budgets stay light', () => {
    expect(weatherParticleCount('lofi_rain', true)).toBeLessThanOrEqual(48);
    expect(weatherParticleCount('winter_snow', true)).toBeLessThanOrEqual(48);
    expect(weatherParticleCount('sakura_breeze', true)).toBeLessThanOrEqual(30);
    expect(weatherParticleCount('lofi_rain', false)).toBeGreaterThan(weatherParticleCount('lofi_rain', true));
    expect(weatherParticleCount('misty_morning', false)).toBe(0);
  });
});
