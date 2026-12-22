'use client';

// ─── VoxelCampus — the StudyCraft island ──────────────────────────────────────
// One R3F Canvas hosting the whole campus: instanced voxel world, day/night and
// break lighting, the player, remote peers, particles and the tower billboard.
// Performance contract: ~20 draw calls for the static world, Classic has no
// shadows, Realistic caps dpr/shadow maps on phones, rendering pauses whenever
// an overlay is open or the tab hides.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { deriveCampusState } from '@/lib/nexus/campus-evolution';
import type { CampusState } from '@/lib/nexus/campus-evolution';
import type { NexusData } from '@/lib/nexus/types';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { clickTone } from '@/lib/nexus/feedback';
import { economyFlags } from '@/lib/nexus/wardrobe-catalog';
import { findPath, generateWorld, setActiveWorld, type WorldGeometry, type WorldLayoutOptions } from './voxel-world';
import { AnalyticsHologram, CampusLights, CampusSky, ClockBillboard, PlazaCherryTree, ShrinePlaques, SnowCaps, SpiritTree, Water, WindClock, WorldBlocks } from './voxel-scene';
import AmbientEffects from './AmbientEffects';
import { computeStreak } from '@/lib/nexus/utils';
import { FireworksAndBursts, Fireflies, SakuraPetals, StreakFlame, WalkMarker } from './voxel-effects';
import { BuildGhost } from './BuildGhost';
import SanctuaryBuilder from './SanctuaryBuilder';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { VoxelPlayer } from './voxel-player';
import { RemoteAvatars } from './voxel-avatars';
import { CameraRig } from './CameraRig';
import { inputBus, resetInput } from './input-bus';
import { playerRef, useWorldUI, type WorldUIState } from './world-store';
import type { StudyRoomApi } from '@/lib/nexus/world-multiplayer';
import type { MultiplayerRoomApi } from '@/lib/multiplayer';
import { RemotePlayers } from './RemotePlayers';
import { BUILDINGS } from './world-layout';
import { worldDeviceProfile } from './device-profile';
import { useIslandLook } from './use-island-look';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { resolveWorldShaderTuning } from './shader-preset';
import SakuraRoadEffects from './SakuraRoadEffects';
import { WeatherParticles } from './WeatherParticles';
import RainEffects, { rainEffectsActive } from './RainEffects';
import { BuildingLevelCrests, SettingsShrineOrnaments } from './BuildingShowcase';
import { useResolvedWeather } from './use-weather';
import TouchGestureLayer from './TouchGestureLayer';
import SeatInteraction from './SeatInteraction';
import ReservedAdBanners from './ReservedAdBanners';
import { PhotoCaptureBridge } from './WorldPhoto';
import { RealisticBloom } from './RealisticBloom';

/**
 * Warm ground ring + lantern glow on the steps of the nearest building door.
 * It marks the 5 m topic-access zone. With motion calmed the glow stays steady.
 */
function ProximityDoorGlow({ animate }: { animate: boolean }) {
  const nearBuilding = useWorldUI((s) => s.nearBuilding);
  const hidden = useWorldUI((s) => s.openBuilding !== null || s.mapOpen || s.hudHidden);
  const ringRef = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  useFrame((state) => {
    if (!nearBuilding || hidden) return;
    const pulse = animate ? 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 2.2) : 0.5;
    const mat = ringRef.current?.material as THREE.MeshBasicMaterial | undefined;
    if (mat) mat.opacity = 0.2 + pulse * 0.22;
    if (lightRef.current) lightRef.current.intensity = 0.55 + pulse * 0.5;
  });
  if (!nearBuilding || hidden) return null;
  const b = BUILDINGS[nearBuilding];
  return (
    <group position={[b.door.x, b.ground + 0.08, b.door.z]}>
      <mesh ref={ringRef} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[1.3, 1.7, 40]} />
        <meshBasicMaterial color="#ffd89a" transparent opacity={0.35} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <pointLight ref={lightRef} position={[0, 0.9, 0]} color="#ffcf8a" intensity={0.8} distance={5} decay={2} />
    </group>
  );
}

/**
 * Adaptive resolution: watch a rolling average of real frame times and gently
 * step the WebGL pixel ratio on mobile between 1.0x and the device cap (up to
 * 1.5x). Slow frames lower the ratio to keep play smooth and cool; steady fast
 * frames raise it again. Desktop keeps the existing lower floor.
 */
function AdaptiveQuality({ maxDpr, minDpr = 0.75 }: { maxDpr: number; minDpr?: number }) {
  const sample = useRef({ time: 0, frames: 0, cooldown: 2.5, avgFrameMs: 16.7 });
  const currentDpr = useThree((s) => s.viewport.dpr);
  const setDpr = useThree((s) => s.setDpr);
  // Switching to a heavier preset can lower the cap mid-session; clamp at once.
  useEffect(() => {
    if (currentDpr > maxDpr + 0.001) setDpr(maxDpr);
  }, [currentDpr, maxDpr, setDpr]);
  useFrame((state, rawDt) => {
    const s = sample.current;
    const dt = Math.min(rawDt, 0.25);
    s.time += dt;
    s.frames += 1;
    s.avgFrameMs = s.avgFrameMs * 0.9 + Math.min(rawDt * 1000, 250) * 0.1;
    s.cooldown = Math.max(0, s.cooldown - dt);
    if (s.time < 2) return;
    s.time = 0;
    s.frames = 0;
    if (s.cooldown > 0) return;
    const cur = state.viewport.dpr;
    const floor = Math.min(minDpr, maxDpr);
    const smooth = s.avgFrameMs < 24; // below ~42 fps
    const headroom = s.avgFrameMs < 17; // above ~59 fps
    if (!smooth && cur > floor + 0.01) {
      state.setDpr(Math.max(floor, Math.round((cur - 0.15) * 100) / 100));
      s.cooldown = 3.5;
    } else if (headroom && cur < maxDpr - 0.01) {
      state.setDpr(Math.min(maxDpr, Math.round((cur + 0.15) * 100) / 100));
      s.cooldown = 6;
    }
  });
  return null;
}

export type { WorldUIState };

/** Apply renderer-level preset values and return a restore function. Kept
 *  outside React so the compiler sees no direct mutation of a hook value. */
function applyRendererPreset(gl: THREE.WebGLRenderer, realistic: boolean, exposure: number): () => void {
  const prev = {
    toneMapping: gl.toneMapping,
    exposure: gl.toneMappingExposure,
    shadows: gl.shadowMap.enabled,
    type: gl.shadowMap.type,
  };
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = realistic ? exposure : 1;
  gl.shadowMap.enabled = realistic;
  gl.shadowMap.type = realistic ? THREE.PCFShadowMap : prev.type;
  if (realistic) gl.shadowMap.needsUpdate = true;
  return () => {
    gl.toneMapping = prev.toneMapping;
    gl.toneMappingExposure = prev.exposure;
    gl.shadowMap.enabled = prev.shadows;
    gl.shadowMap.type = prev.type;
  };
}

/** Owns the renderer-level parts of the Realistic preset: tone mapping,
 *  exposure and the shadow map. Restores the previous renderer state on
 *  unmount or when the user switches back to Classic. */
function ShaderAtmosphere({ realistic, exposure }: { realistic: boolean; exposure: number }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => applyRendererPreset(gl, realistic, exposure), [gl, realistic, exposure]);
  return null;
}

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

  // Synced building levels + player-placed layout: both redraw the architecture.
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const decorations = useSanctuary((s) => s.decorations);
  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);
  const layoutKey = JSON.stringify({ buildingLevels, decorations, unlockedTerraces });

  const signature = `${Object.values(campus.buildings).map((b) => b.tier).join('')}|${campus.trophies.length}|${campus.lanternCount}|${campus.streakFlameLevel}|${campus.expansions.map((e) => (e.unlocked ? 1 : 0)).join('')}|${layoutKey}`;
  const world = cachedWorld(signature, campus, { buildingLevels, decorations, unlockedTerraces });
  // Publish the live geometry so off-canvas consumers (minimap A*) can use it.
  useEffect(() => { setActiveWorld(world); }, [world]);
  return { world, campus };
}

/** Latest-only geometry cache: pure, deterministic, one entry. */
let worldCache: { key: string; value: WorldGeometry } | null = null;
function cachedWorld(key: string, campus: CampusState, layout: WorldLayoutOptions): WorldGeometry {
  if (worldCache?.key === key) return worldCache.value;
  const value = generateWorld(campus, layout);
  worldCache = { key, value };
  return value;
}

export default function VoxelCampus({ multiplayer, realtime = null }: { multiplayer: StudyRoomApi | null; realtime?: MultiplayerRoomApi | null }) {
  const { world, campus } = useCampusWorld();
  const islandLook = useIslandLook();
  const device = useMemo(() => worldDeviceProfile(), []);
  const setNearBuilding = useWorldUI((s) => s.setNearBuilding);
  const markWebglFailed = useWorldUI((s) => s.markWebglFailed);
  const setSetting = useNexus((s) => s.setSetting);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const streak = useMemo(() => computeStreak(dailyLogs).current, [dailyLogs]);
  const nearBuilding = useWorldUI((s) => s.nearBuilding);
  const shaderMode = useWorldUI((s) => s.shader);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motionLevel = useEffectiveMotion();
  const tuning = useMemo(
    () => resolveWorldShaderTuning(shaderMode, device, reduce3d || motionLevel === 'off'),
    [shaderMode, device, reduce3d, motionLevel],
  );
  const realistic = tuning.realistic;

  const pomoPhase = useIsland((s) => s.pomo.phase);
  const isBreak = pomoPhase === 'break' || pomoPhase === 'longBreak';

  const [hidden, setHidden] = useState(false);
  const weather = useResolvedWeather();
  const weatherDef = weather.def;
  // Rain effects follow the same calm rules as WeatherParticles.
  const calmFx = reduce3d || motionLevel === 'off';
  const rainFx = rainEffectsActive(weather.preset, calmFx);
  // Snow landing rings only when 3D motion is on.
  const snowFx = weather.preset === 'winter_snow' && !calmFx && tuning.animate;
  // Water energy: fast storm scroll in rain, calm surface in golden sunset.
  const waterEnergy = weather.preset === 'lofi_rain' ? 1 : weather.preset === 'golden_sunset' ? 0.12 : weather.preset === 'misty_morning' ? 0.25 : 0.55;
  const lanternGlow = Math.min(1, Math.max(islandLook.lanternGlow, weatherDef.lanternGlow));
  const mapOpen = useWorldUI((s) => s.mapOpen);
  const overlayOpen = useWorldUI((s) => s.openBuilding !== null || s.hangoutOpen || s.inviteOpen || s.shopOpen || s.mapOpen);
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

  // Wipe move input whenever an overlay or Build Mode opens so the avatar
  // doesn't keep running while the player is editing the sanctuary.
  const buildMode = useWorldUI((s) => s.buildMode);
  useEffect(() => {
    if (overlayOpen || buildMode) resetInput();
  }, [overlayOpen, buildMode]);

  // Look-drag on the canvas (mouse + touch). The thumbstick is a DOM sibling,
  // so its pointer events never reach this handler. Only the first active
  // pointer turns the camera: a second thumb on the glass must not hijack it.
  // A short tap (no drag) is click-to-walk: raycast the ground, A* the roads.
  // Wheel feeds the camera rig's iso/orbit zoom. Build Mode owns taps instead.
  const activePointer = useRef<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; angle: number } | null>(null);
  // True once a second finger joins: releasing the remaining finger must not
  // become a click-to-walk tap.
  const tapBlocked = useRef(false);
  const lastPX = useRef(0);
  const lastPY = useRef(0);
  const downAt = useRef({ x: 0, y: 0 });
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef(world);
  useEffect(() => { worldRef.current = world; }, [world]);

  // Shared click-to-walk (desktop canvas taps + mobile gesture-layer taps).
  const tapToWalk = useCallback((clientX: number, clientY: number) => {
    const cam = cameraRef.current;
    const host = rootRef.current;
    if (!cam || !host) return;
    const rect = host.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, cam);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -3), hit)) return;
    const path = findPath(worldRef.current, playerRef.x, playerRef.z, hit.x, hit.z);
    useWorldUI.getState().setWalkPath(path && path.length > 0 ? path : [{ x: hit.x, z: hit.z }]);
    clickTone('glass');
  }, []);
  const canvasHandlers = useMemo(() => ({
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-hud]')) return;
      const pts = pointers.current;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      if (pts.size === 2) {
        // Two fingers: pinch zoom + twist. No single-pointer look while pinching.
        pinchRef.current = null;
        activePointer.current = null;
        tapBlocked.current = true;
        return;
      }
      if (pts.size > 2) return;
      activePointer.current = e.pointerId;
      lastPX.current = e.clientX;
      lastPY.current = e.clientY;
      downAt.current = { x: e.clientX, y: e.clientY };
      tapBlocked.current = false;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const pts = pointers.current;
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const ui = useWorldUI.getState();
      const mapMode = ui.buildMode || ui.camera === 'iso';
      if (pts.size === 2) {
        const [a, b] = Array.from(pts.values());
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const angle = Math.atan2(b!.y - a!.y, b!.x - a!.x);
        const last = pinchRef.current;
        if (last) {
          inputBus.pinchDelta += last.dist - dist; // positive = zoom out
          let da = angle - last.angle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          inputBus.twistDelta += da;
        }
        pinchRef.current = { dist, angle };
        return;
      }
      pinchRef.current = null;
      if (activePointer.current !== e.pointerId) return;
      if (mapMode) {
        // Sim map: drag / right-drag pans, right-drag or twist rotates.
        if ((e.buttons & 2) !== 0) inputBus.mapRotateDX += dx;
        else {
          inputBus.mapDX += dx;
          inputBus.mapDY += dy;
        }
        return;
      }
      inputBus.lookDX += dx;
      inputBus.lookDY += dy;
      lastPX.current = e.clientX;
      lastPY.current = e.clientY;
    },
    onPointerUp: (e: React.PointerEvent) => {
      const pts = pointers.current;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinchRef.current = null;
      if (activePointer.current !== e.pointerId) {
        // A pinching finger lifted while another stays down: hand control to
        // the remaining finger so the drag can continue after a pinch/twist.
        const rest = Array.from(pts.entries());
        if (rest.length === 1) {
          const [id, p] = rest[0]!;
          activePointer.current = id;
          lastPX.current = p.x;
          lastPY.current = p.y;
          downAt.current = { x: p.x, y: p.y };
        } else if (rest.length === 0) {
          tapBlocked.current = false;
        }
        return;
      }
      activePointer.current = null;
      const blockedTap = tapBlocked.current;
      if (pts.size === 0) tapBlocked.current = false;
      if (blockedTap || pts.size > 0) return;
      if (useWorldUI.getState().buildMode) return;
      // A long-press emote opened during the hold must not also click-to-walk.
      if (useWorldUI.getState().emoteOpen) return;
      if (Math.hypot(e.clientX - downAt.current.x, e.clientY - downAt.current.y) > 6) return;
      tapToWalk(e.clientX, e.clientY);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      const pts = pointers.current;
      pts.delete(e.pointerId);
      pinchRef.current = null;
      if (activePointer.current === e.pointerId) activePointer.current = null;
      const rest = Array.from(pts.entries());
      if (rest.length === 1) {
        const [id, p] = rest[0]!;
        activePointer.current = id;
        lastPX.current = p.x;
        lastPY.current = p.y;
        downAt.current = { x: p.x, y: p.y };
      } else if (rest.length === 0) {
        tapBlocked.current = false;
      }
    },
    onWheel: (e: React.WheelEvent) => {
      // The world surface is fixed and touch-action: none, so the wheel only zooms.
      inputBus.wheelDelta += e.deltaY;
    },
  }), [tapToWalk]);

  // Leaving Game Mode (or unmounting) must not leave keys, jump or a drag stuck.
  useEffect(() => () => {
    activePointer.current = null;
    pointers.current.clear();
    pinchRef.current = null;
    tapBlocked.current = false;
    resetInput();
  }, []);

  const frameloop: 'always' | 'never' = overlayOpen || mapOpen || hidden ? 'never' : 'always';

  const onPortalWarp = useMemo(() => () => {
    setSetting({ workspaceMode: 'app' });
  }, [setSetting]);

  return (
    <div
      ref={rootRef}
      data-testid="campus-playfield"
      className="absolute inset-0 touch-none select-none overflow-hidden"
      onPointerDown={canvasHandlers.onPointerDown}
      onPointerMove={canvasHandlers.onPointerMove}
      onPointerUp={canvasHandlers.onPointerUp}
      onPointerCancel={canvasHandlers.onPointerCancel}
      onWheel={canvasHandlers.onWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Canvas
        dpr={[1, tuning.maxDpr]}
        camera={{ fov: 62, near: 0.1, far: 260, position: [4, 8, 14] }}
        gl={{ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
        frameloop={frameloop}
        onCreated={({ gl, camera }) => {
          cameraRef.current = camera as THREE.PerspectiveCamera;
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
        <ShaderAtmosphere realistic={realistic} exposure={tuning.exposure} />
        <RealisticBloom realistic={realistic} light={device.compact || device.touch} />
        <CampusSky
          phase={pomoPhase}
          season={islandLook.season}
          simPhase={islandLook.phase}
          shader={shaderMode}
          shadowMapSize={tuning.shadowMapSize}
          fogNear={tuning.fogNear}
          fogFar={tuning.fogFar}
          weather={weatherDef}
        />
        <CampusLights
          flameLevel={campus.streakFlameLevel}
          lanternGlow={lanternGlow}
          shader={shaderMode}
          lanterns={world.lanterns}
          lanternLightCount={tuning.lanternLights}
          animate={tuning.animate}
        />
        <AdaptiveQuality maxDpr={tuning.maxDpr} minDpr={device.compact || device.touch ? 1 : 0.75} />
        <CameraRig world={world} />
        <WorldBlocks
          world={world}
          season={islandLook.season}
          lanternGlow={lanternGlow}
          realistic={realistic}
          highDetail={tuning.highDetailMaterials}
          wet={rainFx ? 1 : 0}
          wind={tuning.animate}
        />
        <SnowCaps world={world} active={weather.preset === 'winter_snow'} realistic={realistic} />
        <Water realistic={realistic} animate={tuning.animate} energy={waterEnergy} />
        <ClockBillboard />
        <ShrinePlaques />
        <ReservedAdBanners />
        <SeatInteraction />
        <BuildingLevelCrests />
        <SettingsShrineOrnaments />
        <SakuraPetals season={islandLook.season} />
        <SakuraRoadEffects />
        <WalkMarker />
        <BuildGhost />
        <AnalyticsHologram bars={campus.analyticsBars} />
        <StreakFlame level={campus.streakFlameLevel} />
        <SpiritTree bloom={groupFocus} season={islandLook.season} lanternGlow={lanternGlow} realistic={realistic} />
        <PlazaCherryTree animate={tuning.animate} lanternGlow={lanternGlow} snow={weather.preset === 'winter_snow'} />
        <Fireflies intensity={groupFocus || islandLook.phase === 'night' || weather.preset === 'starlit_night' ? 1 : 0} />
        <WeatherParticles preset={weather.preset} />
        <RainEffects
          active={rainFx}
          snow={snowFx}
          light={device.compact || device.touch}
          animate={tuning.animate}
          lanterns={world.lanterns}
          lanternGlow={lanternGlow}
        />
        <WindClock animate={tuning.animate} />
        <AmbientEffects
          preset={weather.preset}
          phase={islandLook.phase}
          season={islandLook.season}
          light={device.compact || device.touch}
          animate={tuning.animate}
          lanternGlow={lanternGlow}
          breakActive={isBreak}
          focusActive={selfFocusing}
          streak={streak}
          pressSounds={pressSounds}
          nearBuilding={nearBuilding}
        />
        <FireworksAndBursts active={isBreak} />
        <PhotoCaptureBridge />
        <ProximityDoorGlow animate={tuning.animate} />
        <VoxelPlayer
          world={world}
          onNearBuilding={setNearBuilding}
          onPortalWarp={onPortalWarp}
          onMoveBroadcast={multiplayer?.broadcastMove}
          onTransformBroadcast={realtime?.broadcastTransform}
          onSeatBroadcast={multiplayer?.broadcastSeat}
          lanternGlow={lanternGlow}
          realistic={realistic}
        />
        {peers.length > 0 && <RemoteAvatars peers={peers} world={world} realistic={realistic} />}
        {realtime && realtime.players.length > 0 && (
          <RemotePlayers players={realtime.players} targets={realtime.targets} world={world} realistic={realistic} />
        )}
      </Canvas>
      <TouchGestureLayer onTap={tapToWalk} />
      <SanctuaryBuilder campus={campus} />
      {/* Map modal lives in WorldHud (outside the canvas); frameloop pauses while open. */}
    </div>
  );
}
