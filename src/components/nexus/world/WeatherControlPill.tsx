'use client';

// ─── HUD weather pill ─────────────────────────────────────────────────────────
// Compact top-right control: shows the active preset + Auto/Custom mode and
// opens a one-tap picker. Persists through useNexus.setSetting, so the chosen
// mode/preset survives reloads and syncs with the cloud snapshot. The picker
// renders in a portal above the HUD so mobile action buttons never cover it.

import { useEffect, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudFog, CloudRain, CloudSun, Flower2, Moon, Snowflake, Sun } from 'lucide-react';
import { useNexus } from '@/lib/nexus/store';
import { clickTone } from '@/lib/nexus/feedback';
import { WEATHER_PRESETS, WEATHER_PRESET_ORDER, type WeatherPreset } from '@/lib/nexus/weather-system';
import { useResolvedWeather } from './use-weather';

type WeatherIcon = ComponentType<{ className?: string }>;

const WEATHER_ICONS: Record<WeatherPreset, WeatherIcon> = {
  sakura_breeze: Flower2,
  golden_sunset: Sun,
  lofi_rain: CloudRain,
  misty_morning: CloudFog,
  starlit_night: Moon,
  winter_snow: Snowflake,
};

interface MenuPosition {
  top: number;
  right: number;
  width: number;
  maxHeight: number;
}

export default function WeatherControlPill() {
  const { preset, mode, def, autoDef } = useResolvedWeather();
  const customWeather = useNexus((s) => s.settings.customWeather);
  const setSetting = useNexus((s) => s.setSetting);
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 24);
      const right = Math.max(12, window.innerWidth - rect.right);
      const top = rect.bottom + 8;
      setMenuPos({
        top,
        right,
        width,
        maxHeight: Math.max(200, window.innerHeight - top - 16),
      });
    };
    place();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
    } else {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) {
        const top = rect.bottom + 8;
        setMenuPos({
          top,
          right: Math.max(12, window.innerWidth - rect.right),
          width: Math.min(320, window.innerWidth - 24),
          maxHeight: Math.max(200, window.innerHeight - top - 16),
        });
      }
      setOpen(true);
    }
    clickTone('wood');
  };

  const chooseAuto = () => {
    setSetting({ weatherMode: 'auto' });
    setOpen(false);
    clickTone('wood');
  };

  const choosePreset = (id: WeatherPreset) => {
    setSetting({ weatherMode: 'custom', customWeather: id });
    setOpen(false);
    clickTone('glass');
  };

  const ActiveIcon = WEATHER_ICONS[preset];
  const menu = open && menuPos && typeof document !== 'undefined' ? createPortal(
    <AnimatePresence>
      <motion.div
        ref={menuRef}
        role="dialog"
        aria-label="Weather selector"
        data-testid="weather-menu"
        initial={{ opacity: 0, y: -6, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -6, scale: 0.98 }}
        transition={{ duration: 0.14 }}
        style={{
          position: 'fixed',
          top: menuPos.top,
          right: menuPos.right,
          width: menuPos.width,
          maxHeight: menuPos.maxHeight,
          zIndex: 90,
        }}
        className="glass-strong overflow-y-auto rounded-2xl border border-foreground/15 bg-background/90 p-2.5 text-left shadow-2xl"
      >
        <div className="mb-1.5 flex items-center justify-between px-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Sanctuary weather</p>
          <span className="text-[10px] text-muted-foreground">{def.label}</span>
        </div>

        <button
          type="button"
          data-testid="weather-option-auto"
          onClick={chooseAuto}
          aria-pressed={mode === 'auto'}
          className={`flex min-h-[48px] w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${mode === 'auto' ? 'border-foreground/25 bg-foreground/[0.08]' : 'border-transparent hover:bg-foreground/[0.06]'}`}
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-foreground/10">
            <CloudSun className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              Auto
              {mode === 'auto' && <Check className="h-3 w-3" />}
            </span>
            <span className="block truncate text-[10px] text-muted-foreground">
              Now: {autoDef.label} · {autoDef.autoHint}
            </span>
          </span>
        </button>

        <div className="my-2 flex items-center gap-2 px-1 text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
          <span className="h-px flex-1 bg-foreground/10" />
          Custom presets
          <span className="h-px flex-1 bg-foreground/10" />
        </div>

        <div className="flex flex-col gap-1">
          {WEATHER_PRESET_ORDER.map((id) => {
            const presetDef = WEATHER_PRESETS[id];
            const RowIcon = WEATHER_ICONS[id];
            const selected = mode === 'custom' && customWeather === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`weather-option-${id}`}
                onClick={() => choosePreset(id)}
                aria-pressed={selected}
                className={`flex min-h-[48px] w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors ${selected ? 'border-foreground/25 bg-foreground/[0.08]' : 'border-transparent hover:bg-foreground/[0.06]'}`}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-foreground/10">
                  <RowIcon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    {presetDef.label}
                    {selected && <Check className="h-3 w-3 shrink-0" />}
                  </span>
                  <span className="block text-[10px] leading-snug text-muted-foreground">{presetDef.blurb}</span>
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-1.5 px-1 text-[9px] leading-snug text-muted-foreground">
          Auto chooses from the local clock, focus timer and season. A custom preset stays until you switch back to Auto.
        </p>
      </motion.div>
    </AnimatePresence>,
    document.body,
  ) : null;

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="weather-pill"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Weather: ${def.label} (${mode === 'auto' ? 'Auto' : 'Custom'}). Open weather selector.`}
        title={`Weather — ${def.label} · ${mode === 'auto' ? 'Auto' : 'Custom'}`}
        className="glass-strong flex h-11 items-center gap-1.5 rounded-full border border-foreground/12 px-3 text-[11px] font-semibold"
      >
        <ActiveIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="max-w-[7.5rem] truncate sm:max-w-[8rem]">{def.label}</span>
        <span className="rounded-full bg-foreground/10 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-muted-foreground">
          {mode === 'auto' ? 'Auto' : 'Custom'}
        </span>
      </button>
      {menu}
    </div>
  );
}
