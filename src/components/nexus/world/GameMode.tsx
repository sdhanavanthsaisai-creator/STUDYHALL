'use client';

// ─── Game Mode orchestrator ───────────────────────────────────────────────────
// The single component the app shell lazy-loads when workspaceMode === 'game'.
// Decides between the full 3D voxel campus and the 2.5D isometric fallback,
// owns the optional study-room lifecycle (URL ?room=, invite modal, leave), and
// wires realtime pomodoro sync + presence status into the shared island store.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import { Smartphone } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { clickTone } from '@/lib/nexus/feedback';
import {
  campusMilestoneKeys, cumulativeFocusHours, deriveCampusState,
} from '@/lib/nexus/campus-evolution';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { resolveAvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import {
  joinStudyRoom, leaveStudyRoom, useStudyRoom, DEMO_ROOM,
  type PomodoroSyncEvent, type StudyRoom, type PeerPose,
} from '@/lib/nexus/world-multiplayer';
import {
  loadPlayerName, normalizeRoomCode, savePlayerName, useMultiplayerRoom,
} from '@/lib/multiplayer';
import { useWorldUI } from './world-store';
import { celebrationBurst } from './voxel-effects';
import { isDemoModeActive } from '@/lib/nexus/demo-mode';
import WorldHud from './WorldHud';
import WardrobeShopModal from './WardrobeShopModal';
import IsometricFallbackMap from './IsometricFallbackMap';
import { useMobileLandscape, useScreenWakeLock } from './useMobileLandscape';
import { haptics } from '@/lib/nexus/haptics';

const VoxelCampus = dynamic(() => import('./VoxelCampus'), {
  ssr: false,
  loading: () => <div className="grid-bg absolute inset-0 bg-background" aria-hidden="true" />,
});

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function GameMode() {
  const motionLevel = useEffectiveMotion();
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const profile = useNexus((s) => s.profile);
  const webglFailed = useWorldUI((s) => s.webglFailed);
  const roomCode = useWorldUI((s) => s.roomCode);
  const setRoomCode = useWorldUI((s) => s.setRoomCode);
  const shopOpen = useWorldUI((s) => s.shopOpen);
  const setShopOpen = useWorldUI((s) => s.setShopOpen);
  const pressSounds = useNexus((s) => s.settings.pressSounds);
  const wardrobeEquipped = useNexus((s) => s.wardrobe.equipped);
  const wardrobeSkinId = useNexus((s) => s.wardrobe.skinId);
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const sessions = useNexus((s) => s.sessions);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);

  const [room, setRoom] = useState<StudyRoom | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);

  // ── Live world multiplayer (Supabase Realtime, one shared channel per room) ──
  // GameMode only mounts in the browser (URL-gated), so lazy init can read localStorage.
  const [mpName, setMpName] = useState<string>(() => loadPlayerName());
  const [mpRoom, setMpRoom] = useState<string | null>(null);
  const mpMeta = useMemo(() => ({ name: mpName, skinId: wardrobeSkinId }), [mpName, wardrobeSkinId]);
  const realtime = useMultiplayerRoom(mpRoom, mpMeta);

  const mpNameChange = useCallback((name: string) => {
    setMpName(name);
    savePlayerName(name);
  }, []);
  const mpJoin = useCallback((raw: string) => {
    const clean = normalizeRoomCode(raw);
    if (!clean) return;
    setMpRoom(clean);
    const url = new URL(window.location.href);
    url.searchParams.set('room', clean);
    window.history.replaceState(null, '', url);
  }, []);
  const mpLeave = useCallback(() => {
    setMpRoom(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
  }, []);
  // Probe once per mount, not per render.
  const [glOk] = useState(webglAvailable);

  // Landscape-first mobile immersion: fullscreen/orientation lock release on
  // App Mode switch, plus the Rotate Your Phone guard for portrait touch users.
  const { isTouch, showRotateGuard, continueInPortrait } = useMobileLandscape(true);
  // Keep the screen awake only while a focus timer is actually running.
  const pomoPhase = useIsland((s) => s.pomo.phase);
  const pomoPaused = useIsland((s) => s.pomo.pausedRemainingMs !== null);
  useScreenWakeLock(pomoPhase === 'focus' && !pomoPaused);

  // Lock page scrolling while the game shell owns the viewport.
  useEffect(() => {
    document.documentElement.dataset.gameMode = 'true';
    return () => { delete document.documentElement.dataset.gameMode; };
  }, []);

  const calmMode = motionLevel === 'off' || reduce3d;
  const use3D = !calmMode && !webglFailed && glOk;
  const fallbackReason: 'motion' | 'webgl' = calmMode ? 'motion' : 'webgl';

  // Who am I (for host checks)?
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let alive = true;
    void client.auth.getUser().then(({ data }) => {
      if (alive) setMyUserId(data.user?.id ?? null);
    });
    return () => { alive = false; };
  }, []);

  // ── Realtime room ──
  const onPomodoroSync = useCallback((event: PomodoroSyncEvent) => {
    const island = useIsland.getState();
    switch (event.kind) {
      case 'start_focus':
        island.setPomo({
          phase: 'focus', cycles: 0, endsAt: event.endsAt, pausedRemainingMs: null,
          phaseStartedAt: event.endsAt - event.durationMin * 60000, subjectId: event.subjectId,
        });
        break;
      case 'start_break':
        island.setPomo({
          phase: event.durationMin >= 10 ? 'longBreak' : 'break',
          endsAt: event.endsAt, pausedRemainingMs: null,
          phaseStartedAt: event.endsAt - event.durationMin * 60000,
        });
        break;
      case 'pause':
        island.pausePomodoro();
        break;
      case 'resume':
        island.setPomo({ endsAt: event.endsAt, pausedRemainingMs: null });
        break;
      case 'reset':
        island.stopPomodoro();
        break;
      default:
        break;
    }
  }, []);

  // Non-sensitive showcase summary: levels, hours, plot count and equipped look.
  const sanctuarySummary = useMemo(() => ({
    buildingLevels,
    totalFocusHours: cumulativeFocusHours({ sessions, dailyLogs } as Parameters<typeof cumulativeFocusHours>[0]),
    unlockedPlotsCount: Math.min(5, 1 + unlockedTerraces.length),
    equippedAvatarConfig: resolveAvatarConfig(wardrobeEquipped),
  }), [buildingLevels, sessions, dailyLogs, unlockedTerraces, wardrobeEquipped]);

  const demoActive = isDemoModeActive();
  const multiplayer = useStudyRoom({
    room,
    displayName: profile.name || 'Student',
    avatarPreset: 'oak',
    avatarConfig: resolveAvatarConfig(wardrobeEquipped),
    sanctuary: sanctuarySummary,
    enabled: room !== null,
    demo: demoActive,
    onPomodoroSync,
  });

  // ── Living Campus celebrations ──
  // Entering the campus after real study progress pushed a building to a new
  // stage (or unlocked an expansion wing) fires the golden celebration once.
  const celebratedRef = useRef(false);
  useEffect(() => {
    if (celebratedRef.current) return; // once per campus entry
    celebratedRef.current = true;
    const state = useNexus.getState();
    const campus = deriveCampusState(state);
    const milestones = campusMilestoneKeys(campus);
    const fresh = milestones.filter((k) => !state.campusCelebrated.includes(k));
    if (fresh.length === 0) return;
    state.claimCampusMilestones(fresh);
    const names: string[] = [];
    fresh.forEach((key) => {
      if (key.startsWith('b:')) {
        const [, id, tier] = key.split(':');
        const b = campus.buildings[id as keyof typeof campus.buildings];
        if (b && Number(tier) >= 2) names.push(`${b.name} → ${b.stageName}`);
      } else if (key.startsWith('x:')) {
        const exp = campus.expansions.find((e) => `x:${e.id}` === key);
        if (exp) names.push(`${exp.name} unlocked`);
      }
    });
    // Give the canvas a beat to mount, then celebrate.
    const t = window.setTimeout(() => {
      celebrationBurst();
      if (pressSounds) {
        clickTone('success');
        window.setTimeout(() => clickTone('glass'), 200);
        window.setTimeout(() => clickTone('success'), 420);
      }
      toast.success('The campus grew while you studied', {
        description: names.slice(0, 3).join(' · ') + (names.length > 3 ? ` +${names.length - 3} more` : ''),
      });
    }, 900);
    return () => window.clearTimeout(t);
  }, []);

  // ── Presence: status + anime avatar + pose ──
  const apiRef = useRef(multiplayer);
  useEffect(() => {
    apiRef.current = multiplayer;
    const unsubIsland = useIsland.subscribe((s, prev) => {
      if (s.pomo.phase === prev.pomo.phase) return;
      const status = s.pomo.phase === 'focus' ? 'focusing' : s.pomo.phase === 'idle' ? 'exploring' : 'break';
      apiRef.current?.broadcastStatus(status, null);
    });
    const unsubWorld = useWorldUI.subscribe((s, prev) => {
      if (s.emote?.start !== prev.emote?.start) {
        apiRef.current?.broadcastEmote(s.emote?.id ?? null);
      }
      if (s.buildMode !== prev.buildMode) {
        const phase = useIsland.getState().pomo.phase;
        const status = s.buildMode ? 'building'
          : phase === 'focus' ? 'focusing'
          : phase === 'idle' ? 'exploring'
          : 'break';
        apiRef.current?.broadcastStatus(status, s.openBuilding);
        return;
      }
      if (s.openBuilding === prev.openBuilding) return;
      apiRef.current?.broadcastStatus(s.openBuilding ? 'in_building' : 'exploring', s.openBuilding);
    });
    return () => { unsubIsland(); unsubWorld(); };
  }, [multiplayer]);

  // Re-announce the equipped look whenever the wardrobe changes (also covers
  // the very first announce after joining a room). Bundled .mcpack skins ride
  // presence as a catalog id; custom imports stay local (presenceSkinId
  // strips them so peers see the procedural fallback).
  useEffect(() => {
    const phase = useIsland.getState().pomo.phase;
    const pose: PeerPose = phase === 'focus' ? 'studying'
      : (phase === 'break' || phase === 'longBreak') && useWorldUI.getState().hangoutOpen ? 'singing'
      : 'idle';
    if (room) apiRef.current?.broadcastAvatar(resolveAvatarConfig(wardrobeEquipped), pose, wardrobeSkinId);
  }, [wardrobeEquipped, wardrobeSkinId, room]);

  // Re-announce the non-sensitive sanctuary summary when shrines or hours change.
  useEffect(() => {
    if (room) apiRef.current?.broadcastSanctuary(sanctuarySummary);
  }, [sanctuarySummary, room]);

  // Join from the invite modal (custom event keeps the modal dumb).
  useEffect(() => {
    const onJoined = (e: Event) => {
      const detail = (e as CustomEvent<StudyRoom>).detail;
      if (!detail) return;
      setRoom(detail);
      setRoomCode(detail.room_code);
      const url = new URL(window.location.href);
      url.searchParams.set('room', detail.room_code);
      window.history.replaceState(null, '', url);
      toast.success(`Joined ${detail.name}`, { description: `Room ${detail.room_code} — share the code with friends.` });
    };
    window.addEventListener('nexus:world-room-joined', onJoined);
    return () => window.removeEventListener('nexus:world-room-joined', onJoined);
  }, [setRoomCode]);

  // Auto-join from an invite link (?room=NEX-402).
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('room');
    if (!code || room) return;
    // Live rooms (`shrine-1` style) are joined from the Multiplayer panel — only
    // the legacy NEX-### cloud study rooms auto-join here.
    if (!/^NEX-\d{3}$/i.test(code)) return;
    let alive = true;
    if (isDemoModeActive() && code.toUpperCase() === DEMO_ROOM.room_code) {
      void Promise.resolve().then(() => {
        if (!alive) return;
        setRoom(DEMO_ROOM);
        setRoomCode(DEMO_ROOM.room_code);
      });
      return () => { alive = false; };
    }
    void (async () => {
      const res = await joinStudyRoom(code, useNexus.getState().profile.name || 'Student', 'oak');
      if (!alive) return;
      if ('error' in res) {
        toast.error('Could not join the room', { description: res.error });
        url.searchParams.delete('room');
        window.history.replaceState(null, '', url);
        return;
      }
      setRoom(res);
      setRoomCode(res.room_code);
    })();
    return () => { alive = false; };
  }, [room, setRoomCode]);

  const leaveRoom = useCallback(() => {
    if (room && !room.id.startsWith('demo-')) void leaveStudyRoom(room.id);
    setRoom(null);
    setRoomCode(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
  }, [room, setRoomCode]);

  // Emotes are instant: push the local emote id the moment it starts.
  useEffect(() => {
    return useWorldUI.subscribe((s, prev) => {
      if (s.emote?.start !== prev.emote?.start && s.emote?.id) {
        realtime.broadcastEmote(s.emote.id);
      }
    });
  }, [realtime.broadcastEmote]);

  const isHost = useMemo(
    () => room == null || myUserId == null || room.host_user_id === myUserId,
    [room, myUserId],
  );

  // Late joiners adopt the room's durable timer (drift-free from timer_started_at).
  useEffect(() => {
    if (!room || room.timer_phase === 'idle' || !room.timer_started_at) return;
    const island = useIsland.getState();
    if (island.pomo.phase !== 'idle') return; // don't stomp a local run
    const durationSec = room.timer_phase === 'focus' ? room.timer_duration_sec : room.break_duration_sec;
    const startedAt = new Date(room.timer_started_at).getTime();
    onPomodoroSync({
      kind: room.timer_phase === 'focus' ? 'start_focus' : 'start_break',
      endsAt: startedAt + durationSec * 1000,
      durationMin: Math.round(durationSec / 60),
      subjectId: null,
      from: 'room',
    } as PomodoroSyncEvent);
  }, [room, onPomodoroSync]);

  return (
    <div
      className="game-shell absolute inset-0 touch-none overflow-hidden overscroll-none select-none bg-background"
      data-touch={isTouch ? 'true' : undefined}
    >
      {use3D ? (
        <>
          <VoxelCampus multiplayer={room ? multiplayer : null} realtime={realtime} />
          <WorldHud
            multiplayer={room ? multiplayer : null}
            room={room}
            isHost={isHost}
            onLeaveRoom={leaveRoom}
            realtime={realtime}
            mpRoom={mpRoom}
            mpName={mpName}
            onMpNameChange={mpNameChange}
            onMpJoin={mpJoin}
            onMpLeave={mpLeave}
          />
        </>
      ) : (
        <IsometricFallbackMap reason={fallbackReason} />
      )}
      <WardrobeShopModal open={shopOpen} onClose={() => setShopOpen(false)} />

      {/* Portrait rotation guard (iOS Safari & browsers that ignore orientation lock). */}
      {showRotateGuard && (
        <div
          data-testid="rotate-guard"
          role="dialog"
          aria-modal="true"
          aria-label="Rotate your phone"
          className="fixed inset-0 z-[120] grid place-items-center bg-background/75 px-6 backdrop-blur-2xl"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 1.5rem)',
            paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.5rem)',
            touchAction: 'manipulation',
          }}
        >
          <div className="glass-strong w-full max-w-xs rounded-3xl border border-foreground/15 p-6 text-center shadow-2xl">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-foreground/10 bg-foreground/[0.06]">
              <Smartphone className="rotate-phone-hint h-8 w-8 text-foreground" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-black tracking-tight">Rotate your phone</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Turn your phone sideways for the full landscape Sanctuary view. The controls sit under both thumbs.
            </p>
            <button
              type="button"
              data-testid="continue-portrait-btn"
              onClick={() => { haptics.orientation(); continueInPortrait(); }}
              className="mt-5 inline-flex h-11 items-center justify-center rounded-full border border-foreground/15 px-4 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/10"
            >
              Continue in Portrait
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
