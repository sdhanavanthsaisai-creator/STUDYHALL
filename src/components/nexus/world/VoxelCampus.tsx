'use client';

// ─── VoxelCampus — the StudyCraft island ──────────────────────────────────────
// One R3F Canvas hosting the whole campus: instanced voxel world, day/night and
// break lighting, the player, remote peers, particles and the tower billboard.
// Performance contract: ~20 draw calls for the static world, no shadows, dpr
// capped at 1.5, rendering paused whenever an overlay is open or the tab hides.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import type { CampusState } from '@/lib/nexus/campus-evolution';
import type { NexusData } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { clickTone } from '@/lib/nexus/feedback';
import { economyFlags } from '@/lib/nexus/wardrobe-catalog';
import { generateWorld, setActiveWorld, type WorldGeometry } from './voxel-world';
import { AnalyticsHologram, CampusLights, CampusSky, ClockBillboard, SpiritTree, Water, WorldBlocks } from './voxel-scene';
import { FireworksAndBursts, Fireflies, StreakFlame } from './voxel-effects';
import { VoxelPlayer } from './voxel-player';
import { RemoteAvatars } from './voxel-avatars';
import { CameraRig } from './CameraRig';
import { inputBus, resetInput } from './input-bus';
import { useWorldUI, type WorldUIState } from './world-store';
import type { StudyRoomApi } from '@/lib/nexus/world-multiplayer';
import { BUILDINGS } from './world-layout';
import { worldDeviceProfile } from './device-profile';

/**
 * Adaptive resolution: watch the real frame rate for two seconds and step the
 * pixel ratio down on slow phones (never below 0.75) or back up when there is
 * headroom (never above the device cap). Keeps the campus playable on weak
 * GPUs without a settings toggle.
 */
function AdaptiveQuality({ maxDpr }: { maxDpr: number }) {
  const sample = useRef({ time: 0, frames: 0, cooldown: 3 });
  useFrame((state, rawDt) => {
    const s = sample.current;
    const dt = Math.min(rawDt, 0.25);
    s.time += dt;
    s.frames += 1;
    s.cooldown = Math.max(0, s.cooldown - dt);
    if (s.time < 2) return;
    const fps = s.frames / s.time;
    s.time = 0;
    s.frames = 0;
    if (s.cooldown > 0) return;
    const cur = state.viewport.dpr;
    if (fps < 38 && cur > 0.76) {
      state.setDpr(Math.max(0.75, cur - 0.25));
      s.cooldown = 4;
    } else if (fps > 56 && cur < maxDpr - 0.01) {
      state.setDpr(Math.min(maxDpr, cur + 0.25));
      s.cooldown = 6;
    }
  });
  return null;
}


export type { WorldUIState };

function useCampusWorld(): { world: WorldGeometry; campus: CampusState } {
  // Select only the slices the campus tiers depend on. The expensive geometry
  // rebuild is guarded by a module-level cache keyed on the tier signature, so
  // editing a task never regenerates the island — only a tier-up does.
  const sessions = useNexus((s) => s.sessions);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const tasks = useNexus((s) => s.tasks);
  const habits = useNexus((s) => s.habits);
  const habitRecords = useNexus((s) => s.habitRecords);
  const easterEggs = useNexus((s) => s.easterEggs);
  const onboarding = useNexus((s) => s.onboarding);
  const wardrobeOwned = useNexus((s) => s.wardrobe.owned.length);

  const campus = useMemo(
    () => deriveCampusState({ sessions, dailyLogs, tasks, habits, habitRecords, easterEggs, onboarding, wardrobe: { owned: Array.from({ length: wardrobeOwned }) } } as unknown as NexusData),
    [sessions, dailyLogs, tasks, habits, habitRecords, easterEggs, onboarding, wardrobeOwned],
  );

  const signature = `${Object.values(campus.buildings).map((b) => b.tier).join('')}|${campus.trophies.length}|${campus.lanternCount}|${campus.streakFlameLevel}|${campus.expansions.map((e) => (e.unlocked ? 1 : 0)).join('')}`;
  const world = cachedWorld(signature, campus);
  // Publish the live geometry so off-canvas consumers (minimap A*) can use it.
  useEffect(() => { setActiveWorld(world); }, [world]);
  return { world, campus };
}

/** Latest-only geometry cache: pure, deterministic, one entry. */
let worldCache: { key: string; value: WorldGeometry } | null = null;
function cachedWorld(key: string, campus: CampusState): WorldGeometry {
  if (worldCache?.key === key) return worldCache.value;
  const value = generateWorld(campus);
  worldCache = { key, value };
  return value;
}

export default function VoxelCampus({ multiplayer }: { multiplayer: StudyRoomApi | null }) {
  const { world, campus } = useCampusWorld();
  const device = useMemo(() => worldDeviceProfile(), []);
  const setNearBuilding = useWorldUI((s) => s.setNearBuilding);
  const markWebglFailed = useWorldUI((s) => s.markWebglFailed);
  const setSetting = useNexus((s) => s.setSetting);
  const pressSounds = useNexus((s) => s.settings.pressSounds);

  const pomoPhase = useIsland((s) => s.pomo.phase);
  const isBreak = pomoPhase === 'break' || pomoPhase === 'longBreak';

  const [hidden, setHidden] = useState(false);
  const overlayOpen = useWorldUI((s) => s.openBuilding !== null || s.hangoutOpen || s.inviteOpen || s.shopOpen);
  const hangoutTick = useWorldUI((s) => s.hangoutTick);
  const peers = multiplayer?.peerList ?? [];

  // Collective focus: 2+ members (self included) focusing together blooms
  // the Spirit Tree, lights the fireflies and doubles the cycle coin bonus.
  const peersFocusing = peers.filter((p) => p.status === 'focusing').length;
  const selfFocusing = pomoPhase === 'focus';
  const groupFocus = peersFocusing + (selfFocusing ? 1 : 0) >= 2;
  const wasGroupFocus = useRef(false);
  useEffect(() => {
    economyFlags.groupFocus = groupFocus;
    if (groupFocus && !wasGroupFocus.current && pressSounds) clickTone('success');
    wasGroupFocus.current = groupFocus;
  }, [groupFocus, pressSounds]);

  // Drive the pomodoro clock while the game surface owns the screen (the
  // Dynamic Island's driver is unmounted in game mode). completePhaseByClock
  // is guarded by `endsAt`, so driving it every second is idempotent.
  useEffect(() => {
    const id = window.setInterval(() => {
      useIsland.getState().completePhaseByClock(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Remote hangout events → pavilion particle bursts.
  useEffect(() => {
    if (!hangoutTick) return;
    window.dispatchEvent(new CustomEvent('nexus:world-burst', {
      detail: { x: BUILDINGS.pavilion.x, z: BUILDINGS.pavilion.z, kind: 'hangout' },
    }));
  }, [hangoutTick]);

  // Campus bell when a focus block gives way to the break hangout.
  const prevPhase = useRef(pomoPhase);
  useEffect(() => {
    if (prevPhase.current !== pomoPhase) {
      const enteringBreak = pomoPhase === 'break' || pomoPhase === 'longBreak';
      prevPhase.current = pomoPhase;
      if (enteringBreak && pressSounds) {
        clickTone('success');
        window.setTimeout(() => clickTone('glass'), 220);
      }
    }
  }, [pomoPhase, pressSounds]);

  // Wipe move input whenever an overlay opens so the avatar doesn't run on.
  useEffect(() => {
    if (overlayOpen) resetInput();
  }, [overlayOpen]);

  // Look-drag on the canvas (mouse + touch). The thumbstick is a DOM sibling,
  // so its pointer events never reach this handler. Only the first active
  // pointer turns the camera: a second thumb on the glass must not hijack it.
  // Wheel feeds the camera rig's iso/orbit zoom.
  const activePointer = useRef<number | null>(null);
  const lastPX = useRef(0);
  const lastPY = useRef(0);
  const canvasHandlers = useMemo(() => ({
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-hud]')) return;
      if (activePointer.current !== null && activePointer.current !== e.pointerId) return;
      activePointer.current = e.pointerId;
      lastPX.current = e.clientX;
      lastPY.current = e.clientY;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (activePointer.current !== e.pointerId) return;
      inputBus.lookDX += e.clientX - lastPX.current;
      inputBus.lookDY += e.clientY - lastPY.current;
      lastPX.current = e.clientX;
      lastPY.current = e.clientY;
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (activePointer.current !== e.pointerId) return;
      activePointer.current = null;
    },
    onPointerCancel: (e: React.PointerEvent) => {
      if (activePointer.current !== e.pointerId) return;
      activePointer.current = null;
    },
    onWheel: (e: React.WheelEvent) => {
      e.preventDefault();
      inputBus.wheelDelta += e.deltaY;
    },
  }), []);

  // Leaving Game Mode (or unmounting) must not leave keys, jump or a drag stuck.
  useEffect(() => () => {
    activePointer.current = null;
    resetInput();
  }, []);

  const frameloop: 'always' | 'never' = overlayOpen || hidden ? 'never' : 'always';

  const onPortalWarp = useMemo(() => () => {
    setSetting({ workspaceMode: 'app' });
  }, [setSetting]);

  return (
    <div
      className="absolute inset-0 touch-none select-none"
      onPointerDown={canvasHandlers.onPointerDown}
      onPointerMove={canvasHandlers.onPointerMove}
      onPointerUp={canvasHandlers.onPointerUp}
      onPointerCancel={canvasHandlers.onPointerCancel}
      onWheel={canvasHandlers.onWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Canvas
        dpr={[1, device.dpr]}
        camera={{ fov: 62, near: 0.1, far: 160, position: [4, 8, 14] }}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        frameloop={frameloop}
        onCreated={({ gl }) => {
          gl.setClearColor(new THREE.Color('#8fc3ea'));
          // Software WebGL (SwiftShader / llvmpipe — some low-end Android
          // WebViews) rasterizes on the CPU; halve the pixels so it stays
          // playable instead of slideshowing.
          try {
            const ctx = gl.getContext();
            const ext = ctx.getExtension('WEBGL_debug_renderer_info');
            const renderer = ext
              ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL))
              : '';
            if (/swiftshader|software|llvmpipe|basic render/i.test(renderer)) {
              gl.setPixelRatio(0.75);
            }
          } catch { /* renderer info unavailable — keep defaults */ }
        }}
        onError={() => markWebglFailed()}
      >
        <CampusSky phase={pomoPhase} />
        <CampusLights flameLevel={campus.streakFlameLevel} />
        <AdaptiveQuality maxDpr={device.dpr} />
        <CameraRig world={world} />
        <WorldBlocks world={world} />
        <Water />
        <ClockBillboard />
        <AnalyticsHologram bars={campus.analyticsBars} />
        <StreakFlame level={campus.streakFlameLevel} />
        <SpiritTree bloom={groupFocus} />
        <Fireflies intensity={groupFocus ? 1 : 0} />
        <FireworksAndBursts active={isBreak} />
        <VoxelPlayer
          world={world}
          onNearBuilding={setNearBuilding}
          onPortalWarp={onPortalWarp}
          onMoveBroadcast={multiplayer?.broadcastMove}
        />
        {peers.length > 0 && <RemoteAvatars peers={peers} world={world} />}
      </Canvas>
    </div>
  );
}
