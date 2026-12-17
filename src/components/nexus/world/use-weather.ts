'use client';

// ─── Resolved weather hook ────────────────────────────────────────────────────
// Shared by the 3D sky/particles and the HUD weather pill. Auto mode refreshes
// on a 30s clock poll (matching useIslandLook) and recomputes when the Pomodoro
// phase, streak or settings change. Custom mode pins the chosen preset.

import { useEffect, useMemo, useState } from 'react';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { computeStreak } from '@/lib/nexus/utils';
import {
  resolveWeather, WEATHER_PRESETS, type WeatherDef, type WeatherMode, type WeatherPreset,
} from '@/lib/nexus/weather-system';
import { islandLookForDate } from './island-look';

function useWeatherClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const id = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return now;
}

export interface ResolvedWeatherView {
  preset: WeatherPreset;
  mode: WeatherMode;
  autoPreset: WeatherPreset;
  def: WeatherDef;
  autoDef: WeatherDef;
}

export function useResolvedWeather(): ResolvedWeatherView {
  const weatherMode = useNexus((s) => s.settings.weatherMode);
  const customWeather = useNexus((s) => s.settings.customWeather);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const pomoPhase = useIsland((s) => s.pomo.phase);
  const now = useWeatherClock();
  const look = useMemo(() => islandLookForDate(now), [now]);
  const streak = useMemo(() => computeStreak(dailyLogs).current, [dailyLogs]);
  const resolved = useMemo(
    () => resolveWeather(
      { weatherMode, customWeather },
      { hour: look.hour, pomoPhase, streak, season: look.season },
    ),
    [weatherMode, customWeather, look.hour, look.season, pomoPhase, streak],
  );
  return useMemo(
    () => ({
      ...resolved,
      def: WEATHER_PRESETS[resolved.preset],
      autoDef: WEATHER_PRESETS[resolved.autoPreset],
    }),
    [resolved],
  );
}
