'use client';

// ─── Ephemeral world UI state ─────────────────────────────────────────────────
// Everything here lives only while the campus is mounted (or in memory between
// mode switches): open building overlay, camera mode, auto-walk targets. Study
// data itself is NEVER stored here — it lives in the shared nexus stores both
// modes read, which is what makes mode switching state-preserving.

import { create } from 'zustand';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import type { DecorationType } from '@/lib/nexus/sanctuary-expansion';
import { useNexus, useUI } from '@/lib/nexus/store';
import type { WorldShaderPreset } from './shader-preset';
import { resetInput } from './input-bus';

/** Non-reactive player transform — the canvas reads/writes this every frame. */
export const playerRef = { x: 0.5, y: 2.5, z: 10.5, yaw: Math.PI, moving: false, vy: 0, rolling: false, rollingSince: 0, seated: false, seatId: null as string | null };
/** Non-reactive look angles — the player writes, the camera rig reads. */
export const viewRef = { yaw: Math.PI, pitch: 0.18, orbitYaw: 0, orbitPitch: 0.24 };

// ─── Multi-angle cinema camera ────────────────────────────────────────────────

export type CameraMode = 'follow' | 'first' | 'ots' | 'iso' | 'orbit';

/** Quick camera presets offered in the in-game settings panel. */
export type CameraPreset = 'third' | 'close' | 'wide' | 'first';

export const CAMERA_PRESET_LABELS: Record<CameraPreset, string> = {
  third: '3rd Person',
  close: 'Close',
  wide: 'Wide',
  first: '1st Person',
};

/** Which section of the in-game settings panel is open (null = closed). */
export type SettingsPanel = 'game' | 'camera' | null;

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
  // Pause movement input cleanly while the topic overlay opens.
  resetInput();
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
  /** Nearest interior seat the player can sit on (null when out of range). */
  nearSeatId: string | null;
  /** Seat the player is currently sitting on (null while standing). */
  seatedSeatId: string | null;
  /** Focus subject picker popover; locks movement while open. */
  focusPickerOpen: boolean;
  camera: CameraMode;
  /** Quick preset picked from the camera settings popover. */
  cameraPreset: CameraPreset;
  /** Touch-look / drag-look sensitivity multiplier (0.4–2). */
  lookSensitivity: number;
  /** In-game settings panel: null when closed. */
  settingsPanel: SettingsPanel;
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
  /** Show the optional on-screen Jump / Roll action buttons on touch screens. */
  touchActions: boolean;
  setTouchActions: (v: boolean) => void;
  /** Sanctuary Build Mode (B): elevated camera + drag-and-drop placement. */
  buildMode: boolean;
  /** Armed decoration type; null means the builder is only inspecting. */
  buildItem: DecorationType | null;
  /** Placed decoration currently picked up for moving (null = none). */
  movingDecorationId: string | null;
  buildRotation: 0 | 1 | 2 | 3;
  /** Why the current ghost cell is blocked ('' when valid). */
  buildHint: string;
  /** Visual preset for the voxel world: classic or realistic lighting/shadows. */
  shader: WorldShaderPreset;
  /** Emote wheel visibility. */
  emoteOpen: boolean;
  /** Running character emote (id + start timestamp). */
  emote: { id: string; start: number } | null;
  /** Bumped by Reset View / Center on Character. */
  resetTick: number;
  /** Bumped each time a remote hangout event arrives — drives particles. */
  hangoutTick: { at: number; kind: string; x: number; z: number } | null;
  /** Full Sanctuary Map modal visibility. */
  mapOpen: boolean;
  /** Clock Tower (Focus Timer) panel visibility. */
  towerOpen: boolean;
  setTowerOpen: (v: boolean) => void;
  /** One-shot Fast Travel request consumed by the player controller. */
  fastTravel: { x: number; z: number; tick: number } | null;
  setMapOpen: (v: boolean) => void;
  /** Teleport the player to a shrine entrance (consumed by VoxelPlayer). */
  fastTravelTo: (x: number, z: number) => void;
  clearFastTravel: (tick: number) => void;
  setOpenBuilding: (b: BuildingId | null) => void;
  setNearBuilding: (b: BuildingId | null) => void;
  setNearSeat: (id: string | null) => void;
  /** Sit on an interactive seat inside a shrine or pavilion. */
  sit: (seatId: string) => void;
  /** Stand back up onto the safe floor cell beside the seat. */
  standUp: () => void;
  setFocusPickerOpen: (v: boolean) => void;
  setCamera: (c: CameraMode) => void;
  setCameraPreset: (p: CameraPreset) => void;
  setLookSensitivity: (v: number) => void;
  setSettingsPanel: (p: SettingsPanel) => void;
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
  setShader: (s: WorldShaderPreset) => void;
  setBuildMode: (v: boolean) => void;
  setBuildItem: (t: DecorationType | null) => void;
  /** Pick up a placed decoration; its rotation becomes the ghost rotation. */
  beginMoveDecoration: (id: string, rotation: 0 | 1 | 2 | 3) => void;
  /** Put the picked decoration back where it was. */
  cancelMoveDecoration: () => void;
  rotateBuildItem: () => void;
  setBuildHint: (hint: string) => void;
  setEmoteOpen: (v: boolean) => void;
  playEmote: (id: string) => void;
  clearEmote: () => void;
  resetView: () => void;
  pushHangoutEvent: (kind: string, x?: number, z?: number) => void;
}

export const useWorldUI = create<WorldUIState>((set) => ({
  openBuilding: null,
  nearBuilding: null,
  nearSeatId: null,
  seatedSeatId: null,
  focusPickerOpen: false,
  camera: 'follow',
  cameraPreset: 'third',
  lookSensitivity: 1,
  settingsPanel: null,
  walkPath: null,
  webglFailed: false,
  roomCode: null,
  inviteOpen: false,
  hangoutOpen: false,
  shopOpen: false,
  hudHidden: false,
  touchActions: true,
  shader: 'realistic',
  buildMode: false,
  buildItem: null,
  movingDecorationId: null,
  buildRotation: 0,
  buildHint: '',
  emoteOpen: false,
  emote: null,
  resetTick: 0,
  hangoutTick: null,
  mapOpen: false,
  towerOpen: false,
  fastTravel: null,
  setTowerOpen: (v) => set((s) => (s.towerOpen === v ? s : { towerOpen: v })),
  setMapOpen: (v) => set((s) => ({
    mapOpen: v,
    ...(v ? {
      towerOpen: false,
      openBuilding: null,
      buildMode: false,
      buildItem: null,
      movingDecorationId: null,
      emoteOpen: false,
      fastTravel: null,
      focusPickerOpen: false,
    } : {}),
  })),
  fastTravelTo: (x, z) => set((s) => ({
    fastTravel: { x, z, tick: (s.fastTravel?.tick ?? 0) + 1 },
    walkPath: null,
  })),
  clearFastTravel: (tick) => set((s) => (s.fastTravel?.tick === tick ? { fastTravel: null } : s)),
  setOpenBuilding: (b) => set((s) => ({
    openBuilding: b,
    // Keep the last proximity state when an overlay closes so the prompt returns at once.
    nearBuilding: b ?? s.nearBuilding,
    ...(b ? { buildMode: false, buildItem: null, focusPickerOpen: false, walkPath: null, towerOpen: false } : {}),
  })),
  setNearBuilding: (b) => set((s) => (s.nearBuilding === b ? s : { nearBuilding: b })),
  setNearSeat: (id) => set((s) => (s.nearSeatId === id ? s : { nearSeatId: id })),
  sit: (seatId) => set({
    seatedSeatId: seatId,
    nearSeatId: null,
    walkPath: null,
    emoteOpen: false,
    emote: null,
    buildMode: false,
    openBuilding: null,
    focusPickerOpen: false,
    mapOpen: false,
    towerOpen: false,
  }),
  standUp: () => set((s) => (s.seatedSeatId ? { seatedSeatId: null } : s)),
  setFocusPickerOpen: (v) => set((s) => ({
    focusPickerOpen: s.focusPickerOpen === v ? s.focusPickerOpen : v,
    ...(v ? { openBuilding: null, buildMode: false, mapOpen: false, emoteOpen: false, walkPath: null } : {}),
  })),
  setCamera: (c) => set((s) => ({
    camera: c,
    cameraPreset: c === 'first' ? 'first' : c === 'ots' ? 'close' : s.cameraPreset === 'first' ? 'third' : s.cameraPreset,
  })),
  setCameraPreset: (preset) => set({
    cameraPreset: preset,
    camera: preset === 'first' ? 'first' : preset === 'close' ? 'ots' : 'follow',
  }),
  setLookSensitivity: (v) => set({
    lookSensitivity: Number.isFinite(v) ? Math.min(2, Math.max(0.4, Math.round(v * 10) / 10)) : 1,
  }),
  setSettingsPanel: (panel) => set((s) => ({ settingsPanel: panel, ...(panel ? { openBuilding: null, mapOpen: false, emoteOpen: false, towerOpen: false } : {}) })),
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
  setTouchActions: (v) => set({ touchActions: v }),
  setShader: (shader) => set({ shader }),
  setBuildMode: (v) => set((s) => ({
    buildMode: v,
    buildItem: v ? s.buildItem : null,
    movingDecorationId: null,
    buildHint: '',
    openBuilding: v ? null : s.openBuilding,
    walkPath: v ? null : s.walkPath,
    ...(v ? { mapOpen: false, focusPickerOpen: false, towerOpen: false } : {}),
  })),
  setBuildItem: (t) => set({ buildItem: t, movingDecorationId: null, buildHint: '' }),
  beginMoveDecoration: (id, rotation) => set({ movingDecorationId: id, buildItem: null, buildRotation: rotation, buildHint: '' }),
  cancelMoveDecoration: () => set((s) => (s.movingDecorationId ? { movingDecorationId: null, buildHint: '' } : s)),
  rotateBuildItem: () => set((s) => ({ buildRotation: ((s.buildRotation + 1) % 4) as 0 | 1 | 2 | 3 })),
  setBuildHint: (hint) => set((s) => (s.buildHint === hint ? s : { buildHint: hint })),
  setEmoteOpen: (v) => set({ emoteOpen: v }),
  playEmote: (id) => set({ emote: { id, start: performance.now() }, emoteOpen: false }),
  clearEmote: () => set((s) => (s.emote ? { emote: null } : s)),
  resetView: () => set((s) => ({ resetTick: s.resetTick + 1 })),
  pushHangoutEvent: (kind, x = 0, z = 0) => set({ hangoutTick: { at: Date.now(), kind, x, z } }),
}));
