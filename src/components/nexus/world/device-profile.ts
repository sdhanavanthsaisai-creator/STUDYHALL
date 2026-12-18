// ─── Campus device profile ────────────────────────────────────────────────────
// One place that decides how heavy the voxel campus may render on this device.
// Phones (narrow viewport or a coarse pointer) get a lower pixel-ratio cap and
// fewer particles, so the frame budget stays playable and the battery lasts.

export interface WorldDeviceProfile {
  /** Viewport is phone-sized (below the md breakpoint). */
  compact: boolean;
  /** Primary input is touch (phone, tablet, WebView). */
  touch: boolean;
  /** Highest device pixel ratio the canvas may use. */
  dpr: number;
  /** Particle pool multiplier, 0.25–1. */
  particleScale: number;
}

export function computeDeviceProfile(input: {
  width: number;
  coarsePointer: boolean;
  devicePixelRatio: number;
}): WorldDeviceProfile {
  const compact = input.width < 768;
  const touch = input.coarsePointer;
  const light = compact || touch;
  const ratio = Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0
    ? input.devicePixelRatio
    : 1;
  return {
    compact,
    touch,
    // Phones may run up to 1.5x; AdaptiveQuality steps down toward 1.0x when
  // frame time rises so the campus stays smooth and cool.
  dpr: light ? Math.min(ratio, 1.5) : Math.min(ratio, 1.5),
    particleScale: light ? 0.5 : 1,
  };
}

let cached: WorldDeviceProfile | null = null;

/** The active profile, read once per page from the real browser window. */
export function worldDeviceProfile(): WorldDeviceProfile {
  if (cached) return cached;
  if (typeof window === 'undefined') {
    return computeDeviceProfile({ width: 1280, coarsePointer: false, devicePixelRatio: 1 });
  }
  let coarse = false;
  try {
    coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  } catch { /* matchMedia unavailable — treat as a fine pointer */ }
  cached = computeDeviceProfile({
    width: window.innerWidth,
    coarsePointer: coarse,
    devicePixelRatio: window.devicePixelRatio || 1,
  });
  return cached;
}
