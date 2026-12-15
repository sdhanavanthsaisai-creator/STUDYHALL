'use client';

import * as echarts from 'echarts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNexus } from '@/lib/nexus/store';
import { cn } from '@/lib/utils';
import { chartTheme, type ChartThemeInfo } from '@/lib/nexus/chart-theme';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';

export type { ChartThemeInfo };

/**
 * Theme-aware colours for chart options.
 *
 * `chartTheme` answers light or dark from the mood list. On top of that, the
 * real card stock is read from the document once the theme has painted, so a
 * tinted mood (cream, navy, graphite) gets its own chart surface instead of a
 * guessed black or white. Canvas cannot resolve a `var()`, hence the literal.
 */
export function useChartTheme(): ChartThemeInfo {
  const theme = useNexus((s) => s.settings.theme);
  const [surface, setSurface] = useState<string | null>(null);

  useEffect(() => {
    // A microtask runs after the whole commit, so the root element already
    // carries the new `data-theme` when the card colour is read.
    queueMicrotask(() => {
      const card = getComputedStyle(document.documentElement).getPropertyValue('--card').trim();
      setSurface(card || null);
    });
  }, [theme]);

  // Memoised by value: every chart uses this object in its own `useMemo` deps,
  // so a new identity on each render would rebuild every chart option.
  return useMemo(() => {
    const base = chartTheme(theme);
    return surface ? { ...base, bg: surface } : base;
  }, [theme, surface]);
}

export function baseTooltip(theme: ChartThemeInfo) {
  return {
    backgroundColor: theme.bg,
    borderColor: theme.split,
    textStyle: { color: theme.text, fontSize: 12 },
    extraCssText: 'backdrop-filter: blur(8px); border-radius: 999px; box-shadow: 0 8px 24px rgba(0,0,0,0.35);',
  };
}

export interface EChartProps {
  option: echarts.EChartsOption;
  height?: number | string;
  className?: string;
  group?: string;
  onClick?: (params: echarts.ECElementEvent) => void;
}

/** Thin, resilient ECharts wrapper with auto-resize + dispose. */
export function EChart({ option, height = 280, className, onClick }: EChartProps) {
  // Charts animate every series by default, and each tab switch mounts them
  // again. Only `full` gets that motion: `calm`, `off` and a reduced-motion
  // phone (which reads as `off`) draw the data at rest. `animationDurationUpdate`
  // also drives the dataZoom glide, so a zero there makes the slider jump to
  // the new window instead of sliding to it.
  const motion = useEffectiveMotion();
  const animate = motion === 'full';
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const clickRef = useRef(onClick);

  useEffect(() => {
    clickRef.current = onClick;
  }, [onClick]);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const chart = echarts.init(host, undefined, { renderer: 'canvas' });
    chartRef.current = chart;

    // Match the canvas to the live container box. ECharts keeps its own fixed
    // pixel width, so folding a phone, rotating a tablet or resizing the window
    // would otherwise leave a canvas wider than the card and scroll the page.
    let frame = 0;
    const fit = () => {
      frame = 0;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!width || !height) return;
      if (chart.getWidth() === width && chart.getHeight() === height) return;
      chart.resize({ width, height });
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(fit);
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    schedule();

    chart.on('click', (p) => clickRef.current?.(p));
    return () => {
      window.cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(
      animate
        ? option
        : {
            ...option,
            animation: false,
            animationDuration: 0,
            animationDurationUpdate: 0,
            animationEasingUpdate: 'linear',
          },
      true,
    );
  }, [option, animate]);

  // `nxs-chart` caps the canvas: ECharts writes an inline pixel width on it, and
  // after the window narrows that stale width used to widen the whole card and
  // give the pane a horizontal scrollbar.
  return <div ref={ref} className={cn('nxs-chart', className)} style={{ width: '100%', height }} aria-hidden="true" />;
}
