'use client';

// ─── Demo mode flag ───────────────────────────────────────────────────────────
// AuthGate sets this while its local demo workspace is open. Demo mode stays
// off the network, so the study room falls back to a local simulated room with
// a seeded friend presence (useful for testing the friend showcase flow).

let active = false;

export function setDemoModeActive(value: boolean): void {
  active = value;
}

export function isDemoModeActive(): boolean {
  return active;
}
