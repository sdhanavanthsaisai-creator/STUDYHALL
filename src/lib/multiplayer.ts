'use client';

// ─── Live Sanctuary multiplayer (Supabase Realtime) ───────────────────────────
// One shared channel per room: `world-room:<roomCode>`.
//
//  • Presence — slow-changing state ONLY: join/leave, player id, display name,
//    skin id and spawn point. `track()` runs once on subscribe and only again
//    when the name or skin changes, behind a hard timer guard that keeps us far
//    below Supabase's 5 presence calls / 30 s limit. Never called on movement.
//  • Broadcast — fast ephemeral state: `player_state` (x, y, z, rotY, anim) at
//    most 10 Hz with a movement dead-band, and `player_emote` immediately.
//  • No `postgres_changes` and no database rows: movement never touches Postgres.
//
// Privacy: the only fields that leave the device are the player id, display
// name, bundled skin catalog id, position/rotation, movement state and emote id.
// Custom skins and every study field stay local.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase';
import { presenceSkinId } from '@/lib/nexus/skin-catalog';

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'error';
export type MoveAnimState = 'idle' | 'walk' | 'run' | 'jump' | 'roll';

export const DEFAULT_ROOM_CODE = 'shrine-1';

const NAME_KEY = 'nexus.mp.name';
const ID_KEY = 'nexus.mp.playerId';
const ROOM_PREFILL_KEY = 'nexus.mp.roomPrefill';
const SPAWN_FALLBACK = { x: 0.5, y: 2.5, z: 10.5, rotY: Math.PI };

const MOVE_INTERVAL_MS = 100; // 10 Hz cap for outgoing position broadcasts
const MOVE_EPSILON = 0.02;    // units / radians — smaller changes are not sent
const TRACK_MIN_MS = 8000;    // one track per 8 s max → at most 4 per 30 s (limit is 5)
const REANNOUNCE_MIN_MS = 1000;

const ANIM_STATES: readonly MoveAnimState[] = ['idle', 'walk', 'run', 'jump', 'roll'];
const NO_PLAYERS: RemotePlayer[] = [];

export interface LocalPlayerMeta {
  name: string;
  skinId?: string | null;
}

export interface RemoteTarget {
  x: number;
  y: number;
  z: number;
  rotY: number;
  animState: MoveAnimState;
  updatedAt: number;
}

export interface RemotePlayer {
  id: string;
  name: string;
  skinId?: string;
  /** Running emote, stamped with the local receipt time. Null when none. */
  emote: { id: string; start: number } | null;
}

export interface MultiplayerRoomApi {
  /** Room currently joined (null when solo). */
  roomCode: string | null;
  connectionStatus: ConnectionStatus;
  /** False when the Supabase env vars are missing: offline single-player only. */
  available: boolean;
  /** Remote players in the room (presence order). Re-renders on emote events. */
  players: RemotePlayer[];
  /** Total players online in the room, including the local player (0 when offline). */
  playerCount: number;
  /**
   * Mutable per-player targets fed by 10 Hz broadcasts. Read inside useFrame
   * only — updating it never triggers a React render.
   */
  targets: Map<string, RemoteTarget>;
  /** Push the local transform. Internally throttled to 10 Hz + dead-band. */
  broadcastTransform: (pos: { x: number; y: number; z: number }, rotY: number, animState: MoveAnimState) => void;
  /** Send an emote at once. */
  broadcastEmote: (emoteId: string | null | undefined) => void;
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/** Room codes are short, lowercase slugs: `shrine-1`, `study-2`. */
export function normalizeRoomCode(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').slice(0, 24);
}

export function sanitizePlayerName(raw: string, max = 24): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeEmoteId(raw: unknown): string | null {
  return typeof raw === 'string' && /^[a-z]{1,16}$/.test(raw) ? raw : null;
}

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Wrap an angle difference into [-π, π]. */
export function shortestAngle(d: number): number {
  let a = d;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Presence tracks only need to differ in name or skin — never in position. */
function metaKey(p: { name: string; skinId?: string }): string {
  return `${p.name}\u0000${p.skinId ?? ''}`;
}

/** Rounded `player_state` payload, shared by live updates and re-announce. */
function transformPayload(
  id: string,
  t: { x: number; y: number; z: number; rotY: number; animState: MoveAnimState },
): Record<string, unknown> {
  return {
    id,
    x: round3(t.x),
    y: round3(t.y),
    z: round3(t.z),
    rotY: round3(shortestAngle(t.rotY)),
    anim: t.animState,
  };
}

/** Fire-and-forget broadcast; a closing channel must not cause an unhandled rejection. */
function sendEvent(channel: RealtimeChannel, event: string, payload: Record<string, unknown>): void {
  void channel.send({ type: 'broadcast', event, payload }).catch(() => {});
}

function defaultPlayerName(): string {
  return `Student-${Math.floor(1000 + Math.random() * 9000)}`;
}

// ─── Local identity & preferences (browser only, SSR-safe) ────────────────────

/**
 * Per-tab player id. sessionStorage (not localStorage) so two tabs on the same
 * browser are two separate players in the same room; a reload in one tab keeps
 * its id. Display name is shared across tabs through localStorage.
 */
export function getLocalPlayerId(): string {
  if (typeof window === 'undefined') return 'player';
  try {
    let id = window.sessionStorage.getItem(ID_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `p-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
      window.sessionStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return `p-${Math.random().toString(36).slice(2)}`;
  }
}

export function loadPlayerName(): string {
  if (typeof window === 'undefined') return 'Student';
  try {
    const saved = sanitizePlayerName(window.localStorage.getItem(NAME_KEY) ?? '');
    if (saved) return saved;
    const fresh = defaultPlayerName();
    window.localStorage.setItem(NAME_KEY, fresh);
    return fresh;
  } catch {
    return 'Student';
  }
}

/** Persists the display name in localStorage and returns the clean value. */
export function savePlayerName(raw: string): string {
  const clean = sanitizePlayerName(raw);
  if (typeof window === 'undefined' || !clean) return clean;
  try {
    window.localStorage.setItem(NAME_KEY, clean);
  } catch { /* storage unavailable — keep the in-memory name */ }
  return clean;
}

/**
 * Pre-fill for the room code input: `?room=<code>` in the URL wins, then the
 * last code used on this device, then the quick public room `shrine-1`.
 * Never joins a room by itself — the user still taps "Join / Create Room".
 */
export function loadRoomPrefill(): string {
  if (typeof window === 'undefined') return DEFAULT_ROOM_CODE;
  try {
    const fromUrl = new URL(window.location.href).searchParams.get('room');
    if (fromUrl) {
      const clean = normalizeRoomCode(fromUrl);
      if (clean) {
        window.localStorage.setItem(ROOM_PREFILL_KEY, clean);
        return clean;
      }
    }
    return normalizeRoomCode(window.localStorage.getItem(ROOM_PREFILL_KEY) ?? '') || DEFAULT_ROOM_CODE;
  } catch {
    return DEFAULT_ROOM_CODE;
  }
}

// ─── Presence payload reading ──────────────────────────────────────────────────

interface PresencePayload {
  playerId: string;
  name: string;
  skinId?: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

interface ParsedPresence {
  id: string;
  name: string;
  skinId?: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

function readPresence(raw: unknown, key?: string): ParsedPresence | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const pid = typeof r.playerId === 'string' ? r.playerId.slice(0, 64) : '';
  const id = pid || (key ?? '');
  if (!id) return null;
  const x = finite(r.x) ?? SPAWN_FALLBACK.x;
  const y = finite(r.y) ?? SPAWN_FALLBACK.y;
  const z = finite(r.z) ?? SPAWN_FALLBACK.z;
  const rotY = finite(r.rotY) ?? 0;
  return {
    id,
    name: sanitizePlayerName(typeof r.name === 'string' ? r.name : '') || 'Student',
    skinId: presenceSkinId(r.skinId),
    x: clamp(x, -200, 200),
    y: clamp(y, -20, 120),
    z: clamp(z, -200, 200),
    rotY,
  };
}

// ─── Hook ──────────────────────────────────────────────────────────────────────

export function useMultiplayerRoom(
  roomCode: string | null,
  localPlayerMeta: LocalPlayerMeta,
): MultiplayerRoomApi {
  const code = roomCode ? normalizeRoomCode(roomCode) : '';
  const [localId] = useState(() => getLocalPlayerId());
  // Players are tagged with their room code, so switching/leaving a room shows
  // an empty list at once without a synchronous setState inside the effect.
  const [playersState, setPlayersState] = useState<{ code: string; list: RemotePlayer[] }>({ code: '', list: NO_PLAYERS });
  const players = playersState.code === code ? playersState.list : NO_PLAYERS;
  const [available] = useState(() => typeof window !== 'undefined' && getSupabaseClient() !== null);
  // Connection state is tagged with its room code: a new code reads as
  // 'connecting' (or 'offline' when unconfigured) until the channel reports.
  const [connState, setConnState] = useState<{ code: string; status: ConnectionStatus }>({ code: '', status: 'offline' });
  const connectionStatus: ConnectionStatus = !code
    ? 'offline'
    : connState.code === code
      ? connState.status
      : available ? 'connecting' : 'offline';

  const channelRef = useRef<RealtimeChannel | null>(null);
  const connectedRef = useRef(false);
  // Stable mutable map: broadcasts mutate entries, never React state.
  const [targets] = useState<Map<string, RemoteTarget>>(() => new Map());
  const localLatestRef = useRef({ ...SPAWN_FALLBACK, animState: 'idle' as MoveAnimState });
  const lastSentAtRef = useRef(0);
  const lastSentStateRef = useRef<{ x: number; y: number; z: number; rotY: number; animState: MoveAnimState } | null>(null);
  const lastReannounceAtRef = useRef(0);
  const lastTrackAtRef = useRef(0);
  const lastTrackedMetaRef = useRef('');
  const trackTimerRef = useRef<number | null>(null);
  const removalRef = useRef<Promise<unknown> | null>(null);
  const metaRef = useRef<LocalPlayerMeta>(localPlayerMeta);

  const buildPresence = useCallback((): PresencePayload => {
    const meta = metaRef.current;
    const cur = localLatestRef.current;
    return {
      playerId: localId,
      name: sanitizePlayerName(meta.name ?? '') || 'Student',
      skinId: presenceSkinId(meta.skinId),
      x: round3(cur.x),
      y: round3(cur.y),
      z: round3(cur.z),
      rotY: round3(cur.rotY),
    };
  }, [localId]);

  /**
   * One presence track, now or as soon as the 8 s guard allows. Called on
   * subscribe and on name/skin changes only — never on movement. A change that
   * lands inside the guard window leaves one trailing timer that re-checks the
   * guard when it fires, so an early timer can never drop the update.
   */
  const requestTrack = useCallback(() => {
    if (!channelRef.current || !connectedRef.current) return;
    if (metaKey(buildPresence()) === lastTrackedMetaRef.current) return;
    if (trackTimerRef.current != null) window.clearTimeout(trackTimerRef.current);
    const fire = () => {
      trackTimerRef.current = null;
      const ch = channelRef.current;
      if (!ch || !connectedRef.current) return;
      const wait = TRACK_MIN_MS - (Date.now() - lastTrackAtRef.current);
      if (wait > 0) {
        trackTimerRef.current = window.setTimeout(fire, wait);
        return;
      }
      const payload = buildPresence();
      const key = metaKey(payload);
      if (key === lastTrackedMetaRef.current) return; // changed back while waiting
      lastTrackAtRef.current = Date.now();
      lastTrackedMetaRef.current = key;
      void ch.track(payload).catch(() => {});
    };
    trackTimerRef.current = window.setTimeout(
      fire,
      Math.max(0, TRACK_MIN_MS - (Date.now() - lastTrackAtRef.current)),
    );
  }, [buildPresence]);

  // Keep the latest local meta reachable from channel handlers.
  useEffect(() => {
    metaRef.current = localPlayerMeta;
    if (connectedRef.current) requestTrack();
  }, [localPlayerMeta, requestTrack]);

  const broadcastTransform = useCallback(
    (pos: { x: number; y: number; z: number }, rotY: number, animState: MoveAnimState) => {
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z) || !Number.isFinite(rotY)) return;
      const latest = localLatestRef.current;
      latest.x = pos.x;
      latest.y = pos.y;
      latest.z = pos.z;
      latest.rotY = rotY;
      latest.animState = ANIM_STATES.includes(animState) ? animState : 'idle';

      const ch = channelRef.current;
      if (!ch || !connectedRef.current) return;
      const now = performance.now();
      if (now - lastSentAtRef.current < MOVE_INTERVAL_MS) return; // 10 Hz max
      const sent = lastSentStateRef.current;
      if (
        sent &&
        sent.animState === latest.animState &&
        Math.abs(latest.x - sent.x) < MOVE_EPSILON &&
        Math.abs(latest.y - sent.y) < MOVE_EPSILON &&
        Math.abs(latest.z - sent.z) < MOVE_EPSILON &&
        Math.abs(shortestAngle(latest.rotY - sent.rotY)) < MOVE_EPSILON
      ) {
        return; // no visible change — stay silent
      }
      lastSentAtRef.current = now;
      lastSentStateRef.current = {
        x: latest.x, y: latest.y, z: latest.z, rotY: latest.rotY, animState: latest.animState,
      };
      sendEvent(ch, 'player_state', transformPayload(localId, latest));
    },
    [localId],
  );

  const broadcastEmote = useCallback(
    (emoteId: string | null | undefined) => {
      const ch = channelRef.current;
      const clean = sanitizeEmoteId(emoteId);
      if (!ch || !connectedRef.current || !clean) return;
      sendEvent(ch, 'player_emote', { id: localId, emote: clean, at: Date.now() });
    },
    [localId],
  );

  // Join / leave the shared room channel. `client.channel(topic)` reuses an
  // existing channel with the same topic, and `removeChannel()` is async. So a
  // new effect run waits for the previous removal before it creates and
  // subscribes the next channel (Strict Mode remount, fast room switch).
  useEffect(() => {
    targets.clear();
    lastSentAtRef.current = 0;
    lastSentStateRef.current = null;
    lastReannounceAtRef.current = 0;
    connectedRef.current = false;

    if (!code || typeof window === 'undefined') return;
    const client = getSupabaseClient();
    if (!client) return;
    lastTrackAtRef.current = 0;
    lastTrackedMetaRef.current = '';

    let disposed = false;
    let activeChannel: RealtimeChannel | null = null;

    const updatePlayers = (fn: (prev: RemotePlayer[]) => RemotePlayer[]) => {
      setPlayersState((state) => ({ code, list: fn(state.code === code ? state.list : NO_PLAYERS) }));
    };

    const start = () => {
      if (disposed) return;
      const channel = client.channel(`world-room:${code}`, {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: localId },
        },
      });
      activeChannel = channel;
      channelRef.current = channel;

      const reannounce = (force = false) => {
        if (!connectedRef.current || disposed) return;
        const now = performance.now();
        if (!force && now - lastReannounceAtRef.current < REANNOUNCE_MIN_MS) return;
        lastReannounceAtRef.current = now;
        sendEvent(channel, 'player_state', transformPayload(localId, localLatestRef.current));
      };

      const seedTarget = (id: string, p: ParsedPresence) => {
        if (!targets.has(id)) {
          targets.set(id, {
            x: p.x, y: p.y, z: p.z, rotY: p.rotY, animState: 'idle', updatedAt: Date.now(),
          });
        }
      };

      const onSync = () => {
        if (disposed) return;
        const state = channel.presenceState<Record<string, unknown>>();
        const next: RemotePlayer[] = [];
        Object.entries(state).forEach(([key, metas]) => {
          if (key === localId) return;
          const raw = Array.isArray(metas) ? metas[metas.length - 1] : metas;
          const p = readPresence(raw, key);
          if (!p) return;
          next.push({ id: key, name: p.name, skinId: p.skinId, emote: null });
          seedTarget(key, p);
        });
        // Prune targets for players that are no longer present.
        const present = new Set(next.map((p) => p.id));
        targets.forEach((_, id) => {
          if (!present.has(id)) targets.delete(id);
        });
        updatePlayers((prev) => {
          const emotes = new Map(prev.map((p) => [p.id, p.emote]));
          return next.map((p) => ({ ...p, emote: emotes.get(p.id) ?? null }));
        });
      };

      const onJoin = (payload: { key?: string; newPresences?: unknown[] }) => {
        if (disposed) return;
        const key = typeof payload?.key === 'string' ? payload.key : '';
        if (!key || key === localId) return;
        const list = Array.isArray(payload.newPresences) ? payload.newPresences : [];
        const p = readPresence(list[list.length - 1], key);
        if (!p) return;
        seedTarget(key, p);
        updatePlayers((prev) => {
          const existing = prev.find((x) => x.id === key);
          if (existing) {
            return prev.map((x) => (x.id === key ? { ...x, name: p.name, skinId: p.skinId } : x));
          }
          return [...prev, { id: key, name: p.name, skinId: p.skinId, emote: null }];
        });
        // A newcomer only has our spawn from presence — send our live position
        // once over broadcast so they do not see us at the spawn point.
        reannounce();
      };

      const onLeave = (payload: { key?: string }) => {
        if (disposed) return;
        const key = typeof payload?.key === 'string' ? payload.key : '';
        if (!key || key === localId) return;
        targets.delete(key); // prune at once
        updatePlayers((prev) => (prev.some((p) => p.id === key) ? prev.filter((p) => p.id !== key) : prev));
      };

      const onState = (payload: unknown) => {
        if (disposed) return;
        const p = payload as Partial<{ id: string; x: number; y: number; z: number; rotY: number; anim: string }> | null;
        if (!p) return;
        const id = typeof p.id === 'string' ? p.id : '';
        if (!id || id === localId) return;
        const x = finite(p.x);
        const y = finite(p.y);
        const z = finite(p.z);
        if (x == null || y == null || z == null) return;
        const rotY = finite(p.rotY) ?? 0;
        const animState = ANIM_STATES.includes(p.anim as MoveAnimState) ? (p.anim as MoveAnimState) : 'idle';
        // Mutate the target map only — no React render per frame.
        const existing = targets.get(id);
        if (existing) {
          existing.x = clamp(x, -200, 200);
          existing.y = clamp(y, -20, 120);
          existing.z = clamp(z, -200, 200);
          existing.rotY = rotY;
          existing.animState = animState;
          existing.updatedAt = Date.now();
        } else {
          targets.set(id, {
            x: clamp(x, -200, 200), y: clamp(y, -20, 120), z: clamp(z, -200, 200),
            rotY, animState, updatedAt: Date.now(),
          });
        }
      };

      const onEmote = (payload: unknown) => {
        if (disposed) return;
        const p = payload as Partial<{ id: string; emote: unknown }> | null;
        if (!p) return;
        const id = typeof p.id === 'string' ? p.id : '';
        const emote = sanitizeEmoteId(p.emote);
        if (!id || id === localId || !emote) return;
        const at = performance.now();
        updatePlayers((prev) => {
          if (!prev.some((x) => x.id === id)) return prev;
          return prev.map((x) => (x.id === id ? { ...x, emote: { id: emote, start: at } } : x));
        });
      };

      channel
        .on('presence', { event: 'sync' }, onSync)
        .on('presence', { event: 'join' }, onJoin)
        .on('presence', { event: 'leave' }, onLeave)
        .on('broadcast', { event: 'player_state' }, ({ payload }) => onState(payload))
        .on('broadcast', { event: 'player_emote' }, ({ payload }) => onEmote(payload))
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') {
            connectedRef.current = true;
            setConnState({ code, status: 'connected' });
            lastTrackedMetaRef.current = '';
            requestTrack();
            reannounce(true);
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            connectedRef.current = false;
            setConnState({ code, status: 'error' });
          } else if (status === 'CLOSED') {
            connectedRef.current = false;
          }
        });
    };

    const pendingRemoval = removalRef.current;
    if (pendingRemoval) {
      void pendingRemoval.then(() => {
        if (removalRef.current === pendingRemoval) removalRef.current = null;
        start();
      });
    } else {
      start();
    }

    return () => {
      disposed = true;
      connectedRef.current = false;
      if (trackTimerRef.current != null) {
        window.clearTimeout(trackTimerRef.current);
        trackTimerRef.current = null;
      }
      if (channelRef.current === activeChannel) channelRef.current = null;
      targets.clear();
      setPlayersState({ code: '', list: NO_PLAYERS });
      setConnState((s) => (s.code === code ? { code: '', status: 'offline' } : s));
      if (activeChannel) {
        removalRef.current = client.removeChannel(activeChannel).catch(() => null);
      }
    };
  }, [code, localId, requestTrack]);

  const playerCount = connectionStatus === 'connected' ? players.length + 1 : 0;

  // Dev-only handle for automated browser checks (never in a production build).
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || typeof window === 'undefined') return;
    const w = window as unknown as {
      __nexusMp?: {
        roomCode: string | null;
        connectionStatus: ConnectionStatus;
        playerCount: number;
        players: RemotePlayer[];
        targets: Map<string, RemoteTarget>;
      };
    };
    w.__nexusMp = { roomCode: code || null, connectionStatus, playerCount, players, targets };
    return () => {
      if (w.__nexusMp?.targets === targets) delete w.__nexusMp;
    };
  }, [code, connectionStatus, playerCount, players, targets]);

  return useMemo<MultiplayerRoomApi>(
    () => ({
      roomCode: code || null,
      connectionStatus,
      available,
      players,
      playerCount,
      targets: targets,
      broadcastTransform,
      broadcastEmote,
    }),
    [code, connectionStatus, available, players, playerCount, targets, broadcastTransform, broadcastEmote],
  );
}
