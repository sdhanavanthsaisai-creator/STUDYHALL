// ─── Sanctuary weather system ────────────────────────────────────────────────
// Pure data and rules for the Auto / Custom weather presets. No React and no
// renderer live here, so the store, the HUD pill, the 3D campus and tests all
// agree on what the sky should do for a given hour, Pomodoro phase and streak.

import type { SimSeason } from './sim-engine';

export type WeatherMode = 'auto' | 'custom';

export type WeatherPreset =
  | 'sakura_breeze'
  | 'golden_sunset'
  | 'lofi_rain'
  | 'misty_morning'
  | 'starlit_night'
  | 'winter_snow';

export type WeatherParticleKind = 'sakura' | 'rain' | 'fireflies' | 'snow' | 'mist' | 'none';

export interface WeatherSettings {
  weatherMode: WeatherMode;
  customWeather: WeatherPreset;
}

export interface WeatherDef {
  id: WeatherPreset;
  label: string;
  /** One-line mood for the picker. */
  blurb: string;
  /** Short line that explains when Auto chooses this preset. */
  autoHint: string;
  particles: WeatherParticleKind;
  /** Target horizon / fog colour. */
  sky: string;
  /** Target zenith colour for the Realistic sky dome. */
  skyTop: string;
  /** Directional sun/moon colour. */
  sun: string;
  /** Multiplier on the base directional light intensity. */
  sunScale: number;
  /** Hemisphere ambient colours + intensity multiplier. */
  hemiSky: string;
  hemiGround: string;
  hemiScale: number;
  /** Multipliers on the shader preset's fog near / far distances. */
  fogNearScale: number;
  fogFarScale: number;
  /** Minimum lantern / torch glow (0..1) so rainy or night scenes feel cosy. */
  lanternGlow: number;
  /** Extra star visibility (0..1). */
  stars: number;
  /** Sky dome glow strength around the sun/moon. */
  glow: number;
}

export const WEATHER_MODES: readonly WeatherMode[] = ['auto', 'custom'];

export const WEATHER_PRESET_ORDER: readonly WeatherPreset[] = [
  'sakura_breeze',
  'golden_sunset',
  'lofi_rain',
  'misty_morning',
  'starlit_night',
  'winter_snow',
];

export const WEATHER_DEFAULTS: WeatherSettings = {
  weatherMode: 'auto',
  customWeather: 'sakura_breeze',
};

export const WEATHER_PRESETS: Record<WeatherPreset, WeatherDef> = {
  sakura_breeze: {
    id: 'sakura_breeze',
    label: 'Sakura Breeze',
    blurb: 'Soft pink petals ride a bright, gentle daytime wind.',
    autoHint: 'Daytime · study momentum',
    particles: 'sakura',
    sky: '#e9c2d4',
    skyTop: '#6aa9e0',
    sun: '#fff1dc',
    sunScale: 1.08,
    hemiSky: '#fff0f6',
    hemiGround: '#6f7f58',
    hemiScale: 1.04,
    fogNearScale: 1,
    fogFarScale: 1.06,
    lanternGlow: 0,
    stars: 0,
    glow: 0.75,
  },
  golden_sunset: {
    id: 'golden_sunset',
    label: 'Golden Sunset',
    blurb: 'Amber horizon, long shadows and warm lantern light.',
    autoHint: '5–7 PM',
    particles: 'none',
    sky: '#ff9d5c',
    skyTop: '#5c4382',
    sun: '#ffb36b',
    sunScale: 1,
    hemiSky: '#ffd2ad',
    hemiGround: '#6d4b4f',
    hemiScale: 0.82,
    fogNearScale: 0.9,
    fogFarScale: 1,
    lanternGlow: 0.85,
    stars: 0.3,
    glow: 1.25,
  },
  lofi_rain: {
    id: 'lofi_rain',
    label: 'Lo-Fi Rain',
    blurb: 'Cool grey clouds, thin rain streaks and glowing lanterns.',
    autoHint: 'Deep-focus Pomodoro',
    particles: 'rain',
    sky: '#5d6b82',
    skyTop: '#2f3a4d',
    sun: '#a9c0e8',
    sunScale: 0.62,
    hemiSky: '#9aa9c4',
    hemiGround: '#3e4854',
    hemiScale: 0.75,
    fogNearScale: 0.55,
    fogFarScale: 0.78,
    lanternGlow: 0.55,
    stars: 0.15,
    glow: 0.25,
  },
  misty_morning: {
    id: 'misty_morning',
    label: 'Misty Morning',
    blurb: 'Pale dawn haze rolls low over the avenues and shrines.',
    autoHint: '6–10 AM',
    particles: 'mist',
    sky: '#cfd9df',
    skyTop: '#a9bccb',
    sun: '#fff0d6',
    sunScale: 0.78,
    hemiSky: '#e8eff2',
    hemiGround: '#6f7a74',
    hemiScale: 0.9,
    fogNearScale: 0.32,
    fogFarScale: 0.62,
    lanternGlow: 0.25,
    stars: 0,
    glow: 0.45,
  },
  starlit_night: {
    id: 'starlit_night',
    label: 'Starlit Firefly Night',
    blurb: 'Deep indigo sky, bright stars and drifting golden fireflies.',
    autoHint: 'Evening & night',
    particles: 'fireflies',
    sky: '#121a36',
    skyTop: '#070b1c',
    sun: '#9ab4ff',
    sunScale: 0.5,
    hemiSky: '#7b8ac9',
    hemiGround: '#1d2438',
    hemiScale: 0.62,
    fogNearScale: 0.85,
    fogFarScale: 0.95,
    lanternGlow: 1,
    stars: 1,
    glow: 0.3,
  },
  winter_snow: {
    id: 'winter_snow',
    label: 'Winter Snow',
    blurb: 'Pale silver blue sky with soft snowflakes drifting down.',
    autoHint: 'Winter daytime',
    particles: 'snow',
    sky: '#b9c9da',
    skyTop: '#7f95ad',
    sun: '#eef4ff',
    sunScale: 0.9,
    hemiSky: '#e4efff',
    hemiGround: '#9aa8b8',
    hemiScale: 0.95,
    fogNearScale: 0.62,
    fogFarScale: 0.82,
    lanternGlow: 0.4,
    stars: 0.1,
    glow: 0.4,
  },
};

export function isWeatherMode(value: unknown): value is WeatherMode {
  return value === 'auto' || value === 'custom';
}

export function isWeatherPreset(value: unknown): value is WeatherPreset {
  return typeof value === 'string' && (WEATHER_PRESET_ORDER as readonly string[]).includes(value);
}

/** Fill missing or invalid weather settings without touching other fields. */
export function withWeatherDefaults<T extends Partial<WeatherSettings>>(settings: T): T & WeatherSettings {
  return {
    ...settings,
    weatherMode: isWeatherMode(settings.weatherMode) ? settings.weatherMode : WEATHER_DEFAULTS.weatherMode,
    customWeather: isWeatherPreset(settings.customWeather) ? settings.customWeather : WEATHER_DEFAULTS.customWeather,
  };
}

export interface AutoWeatherContext {
  /** Local clock hour, 0..24. */
  hour: number;
  pomoPhase: 'idle' | 'focus' | 'break' | 'longBreak';
  /** Current daily streak in days. */
  streak: number;
  /** Optional simulated season used to pick winter snow in daytime. */
  season?: SimSeason;
}

/**
 * Auto weather resolver.
 *   1. An active focus Pomodoro always brings Lo-Fi Rain (deep focus cue).
 *   2. 5–7 PM is Golden Sunset.
 *   3. 6–10 AM is Misty Morning.
 *   4. 7 PM–5 AM is Starlit Firefly Night.
 *   5. Winter daytime is Winter Snow.
 *   6. Every other daytime hour is Sakura Breeze (stronger with a live streak).
 */
export function autoWeatherFor(ctx: AutoWeatherContext): WeatherPreset {
  const raw = Number.isFinite(ctx.hour) ? ctx.hour : 12;
  const hour = ((raw % 24) + 24) % 24;
  if (ctx.pomoPhase === 'focus') return 'lofi_rain';
  if (hour >= 17 && hour < 19) return 'golden_sunset';
  if (hour >= 6 && hour < 10) return 'misty_morning';
  if (hour >= 19 || hour < 5) return 'starlit_night';
  if (ctx.season === 'winter') return 'winter_snow';
  return 'sakura_breeze';
}

export interface ResolvedWeather {
  preset: WeatherPreset;
  mode: WeatherMode;
  autoPreset: WeatherPreset;
}

/** Combine persisted settings with live context into the active preset. */
export function resolveWeather(
  settings: Partial<WeatherSettings> | null | undefined,
  ctx: AutoWeatherContext,
): ResolvedWeather {
  const safe = withWeatherDefaults(settings ?? {});
  const autoPreset = autoWeatherFor(ctx);
  return {
    preset: safe.weatherMode === 'custom' ? safe.customWeather : autoPreset,
    mode: safe.weatherMode,
    autoPreset,
  };
}

export function weatherParticleCount(preset: WeatherPreset, lightDevice: boolean): number {
  const light = lightDevice;
  switch (preset) {
    case 'lofi_rain': return light ? 42 : 130;
    case 'winter_snow': return light ? 42 : 120;
    case 'sakura_breeze': return light ? 26 : 64;
    case 'starlit_night': return light ? 12 : 24;
    default: return 0;
  }
}
