'use client';

// ─── Ephemeral world UI state ─────────────────────────────────────────────────
// Everything here lives only while the campus is mounted (or in memory between
// mode switches): open building overlay, camera mode, auto-walk targets. Study
// data itself is NEVER stored here — it lives in the shared nexus stores both
// modes read, which is what makes mode switching state-preserving.

import { create } from 'zustand';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { useNexus, useUI } from '@/lib/nexus/store';

/** Non-reactive player transform — the canvas reads/writes this every frame. */
export const playerRef = { x: 0.5, y: 2.5, z: 10.5, yaw: Math.PI, moving: false, vy: 0 };
/** Non-reactive look angles — the player writes, the camera rig reads. */
export const viewRef = { yaw: Math.PI, pitch: 0.18 };

// ─── Multi-angle cinema camera ────────────────────────────────────────────────

export type CameraMode = 'follow' | 'first' | 'ots' | 'iso' | 'orbit';

/** Cycle order for the C key and the HUD pills. */
export const CAMERA_ORDER: CameraMode[] = ['follow', 'first', 'ots', 'iso', 'orbit'];

export const CAMERA_LABELS: Record<CameraMode, string> = {
  follow: 'Follow',
  first: 'First',
  ots: 'Shoulder',
  iso: 'Diorama',
  orbit: 'Cinema',
};

/** What interacting with each campus building opens (renderer-agnostic). */
export function interactBuilding(id: BuildingId): void {
  const world = useWorldUI.getState();
  switch (id) {
    case 'sanctum':
      // The real BYOK AI Coach drawer — the Sanctum Mentor persona leads.
      useUI.getState().setAiOpen(true);
      window.dispatchEvent(new CustomEvent('nexus:ai-station', { detail: { station: 'sanctum' } }));
      break;
    case 'pavilion':
      world.setHangoutOpen(true);
      break;
    case 'tower':
      // The clock tower panel rides on the HUD pomodoro pill.
      window.dispatchEvent(new CustomEvent('nexus:world-open-tower'));
      break;
    case 'boutique':
      world.setShopOpen(true);
      break;
    case 'observatory':
    case 'guildhall':
    case 'workshop':
    case 'vault':
      world.setOpenBuilding(id);
      useNexus.getState().discoverEgg(
        id === 'observatory' ? 'reports'
          : id === 'guildhall' ? 'timetable'
          : id === 'workshop' ? 'habits'
          : 'notes',
      );
      break;
    default:
      break;
  }
}

/** The building the player currently stands near (null when far from doors). */
export interface WorldUIState {
  openBuilding: BuildingId | null;
  /** Nearest interactive structure; set by the world, read by the HUD prompt. */
  nearBuilding: BuildingId | null;
  camera: CameraMode;
  /** Minimap click-to-walk route (A* waypoints, consumed in order). */
  walkPath: { x: number; z: number }[] | null;
  /** True when WebGL is unavailable and the 2.5D fallback must render. */
  webglFailed: boolean;
  /** Multiplayer room, joined via invite code. Null = solo campus. */
  roomCode: string | null;
  inviteOpen: boolean;
  hangoutOpen: boolean;
  /** Style Boutique / wardrobe shop modal. */
  shopOpen: boolean;
  /** Photo-mode HUD hide (toggle with H). */
  hudHidden: boolean;
  /** Bumped each time a remote hangout event arrives — drives particles. */
  hangoutTick: { at: number; kind: string; x: number; z: number } | null;
  setOpenBuilding: (b: BuildingId | null) => void;
  setNearBuilding: (b: BuildingId | null) => void;
  setCamera: (c: CameraMode) => void;
  cycleCamera: (dir?: 1 | -1) => void;
  /** V key: instant swap between first-person and the last external view. */
  quickToggleCamera: () => void;
  setWalkPath: (p: WorldUIState['walkPath']) => void;
  markWebglFailed: () => void;
  setRoomCode: (code: string | null) => void;
  setInviteOpen: (v: boolean) => void;
  setHangoutOpen: (v: boolean) => void;
  setShopOpen: (v: boolean) => void;
  setHudHidden: (v: boolean) => void;
  pushHangoutEvent: (kind: string, x?: number, z?: number) => void;
}

export const useWorldUI = create<WorldUIState>((set) => ({
  openBuilding: null,
  nearBuilding: null,
  camera: 'follow',
  walkPath: null,
  webglFailed: false,
  roomCode: null,
  inviteOpen: false,
  hangoutOpen: false,
  shopOpen: false,
  hudHidden: false,
  hangoutTick: null,
  setOpenBuilding: (b) => set({ openBuilding: b, nearBuilding: b }),
  setNearBuilding: (b) => set((s) => (s.nearBuilding === b ? s : { nearBuilding: b })),
  setCamera: (c) => set({ camera: c }),
  cycleCamera: (dir = 1) => set((s) => {
    const i = CAMERA_ORDER.indexOf(s.camera);
    const next = CAMERA_ORDER[(i + dir + CAMERA_ORDER.length) % CAMERA_ORDER.length];
    return { camera: next };
  }),
  quickToggleCamera: () => set((s) => ({ camera: s.camera === 'first' ? 'follow' : 'first' })),
  setWalkPath: (p) => set({ walkPath: p }),
  markWebglFailed: () => set({ webglFailed: true }),
  setRoomCode: (code) => set({ roomCode: code }),
  setInviteOpen: (v) => set({ inviteOpen: v }),
  setHangoutOpen: (v) => set({ hangoutOpen: v }),
  setShopOpen: (v) => set({ shopOpen: v }),
  setHudHidden: (v) => set((s) => ({ hudHidden: s.hudHidden === v ? s.hudHidden : v })),
  pushHangoutEvent: (kind, x = 0, z = 0) => set({ hangoutTick: { at: Date.now(), kind, x, z } }),
}));
