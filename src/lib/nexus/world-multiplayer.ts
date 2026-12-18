'use client';

// ─── Study-world multiplayer (Supabase Realtime) ──────────────────────────────
// Privacy-first synchronized study worlds. Rooms live in Postgres (see the
// 20261213_study_world_rooms.sql migration); presence and fast events ride
// Supabase Realtime channels, so nothing here writes rows per keystroke.
//
// Hard privacy boundary: the ONLY fields that ever leave this device through
// this module are display name, avatar preset, coarse status, position, and
// the shared room timer. Tasks, notes, analytics and BYOK provider keys never
// cross this file — they are not read, not broadcast, and never stored in
// study_rooms / study_room_members.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase';
import { sanitizeAvatarConfig, type AvatarConfig } from './wardrobe-catalog';
import { presenceSkinId } from './skin-catalog';
import { withBuildingLevels, UPGRADE_BUILDING_IDS } from './building-upgrades';
import type { BuildingId } from './campus-evolution';

// ─── Wire types (mirrors the migration) ───────────────────────────────────────

export type RoomTimerPhase = 'focus' | 'break' | 'idle';

export interface StudyRoom {
  id: string;
  room_code: string;
  host_user_id: string;
  name: string;
  timer_phase: RoomTimerPhase;
  timer_duration_sec: number;
  break_duration_sec: number;
  timer_started_at: string | null;
  is_public: boolean;
  created_at: string;
}

// ─── Presence & broadcast payloads ────────────────────────────────────────────

export type MemberStatus = 'focusing' | 'break' | 'exploring' | 'in_building' | 'building';
/** Coarse pose peers see: never finer-grained than cosmetic state. */
export type PeerPose = 'idle' | 'walking' | 'studying' | 'singing';

/** Non-sensitive sanctuary showcase data shared over presence. */
export interface SanctuarySummary {
  buildingLevels?: Partial<Record<BuildingId, number>>;
  totalFocusHours?: number;
  unlockedPlotsCount?: number;
  equippedAvatarConfig?: AvatarConfig;
}

export interface WorldPresence {
  /** Non-sensitive sanctuary summary (levels, hours, plot count, equipped look). */
  buildingLevels?: Partial<Record<BuildingId, number>>;
  totalFocusHours?: number;
  unlockedPlotsCount?: number;
  equippedAvatarConfig?: AvatarConfig;
  /** Presence key — the auth user id ('self' only for the local player). */
  user_id: string;
  display_name: string;
  avatar_preset: string;
  status: MemberStatus;
  active_building: string | null;
  /** Cosmetics — catalog ids only, sanitized against the wardrobe catalog. */
  characterId?: string;
  outfitId?: string;
  hairId?: string;
  hairColorId?: string;
  accessoryId?: string;
  /**
   * Equipped Bedrock skin — ONLY bundled catalog ids ever reach the wire
   * (custom imports stay device-local; peers fall back to the procedural
   * avatar, and no binary blobs ever ride Realtime).
   */
  skinId?: string;
  pose?: PeerPose;
  /** Last emote id from the fixed 8-emote catalog (cosmetic only). */
  activeEmote?: string | null;
  /** Interior seat the peer is sitting on (catalog id only, null when standing). */
  seatId?: string | null;
  isSeated?: boolean;
  /** Last broadcast position + yaw — remote clients lerp, never snap. */
  x?: number; y?: number; z?: number; yaw?: number;
}

export type PomodoroSyncEvent =
  | { kind: 'start_focus'; endsAt: number; durationMin: number; subjectId: string | null; from: string }
  | { kind: 'start_break'; endsAt: number; durationMin: number; from: string }
  | { kind: 'pause'; from: string }
  | { kind: 'resume'; endsAt: number; from: string }
  | { kind: 'reset'; from: string };

/** `Omit` distributes over the union so every variant keeps its own fields. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type PomodoroSyncInput = DistributiveOmit<PomodoroSyncEvent, 'from'>;

export interface HangoutEvent {
  kind: 'reaction' | 'note' | 'lyric' | 'chat';
  from: string;
  name: string;
  /** Pre-sanitized, ≤160 chars for chat; a short token otherwise. */
  value?: string;
  at: number;
}

export interface ChatBubble {
  id: number;
  name: string;
  text: string;
  at: number;
}

// ─── Room API (Postgres, guarded by the migration's RLS) ─────────────────────

const AVATAR_PRESETS = ['oak', 'stone', 'emerald', 'crystal'] as const;
export type AvatarPreset = (typeof AVATAR_PRESETS)[number];

export function makeRoomCode(): string {
  // `NEX-402` style: 3 letters + 3 digits — speakable over a call.
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 3; i += 1) s += abc[Math.floor(Math.random() * abc.length)];
  return `NEX-${Math.floor(100 + Math.random() * 900)}`;
}

/** Creates a room and joins it as host. Returns the room row on success. */
export async function createStudyRoom(input: {
  name: string; displayName: string; avatarPreset: string; isPublic?: boolean; durationMin?: number; breakMin?: number;
}): Promise<StudyRoom | { error: string }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Cloud study rooms need a configured account service.' };
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return { error: 'Sign in first — rooms are tied to your account.' };

  const { data, error } = await client
    .from('study_rooms')
    .insert({
      room_code: makeRoomCode(),
      host_user_id: auth.user.id,
      name: input.name.trim().slice(0, 60) || 'Study room',
      timer_phase: 'idle',
      timer_duration_sec: Math.max(300, Math.round((input.durationMin ?? 25) * 60)),
      break_duration_sec: Math.max(60, Math.round((input.breakMin ?? 5) * 60)),
      is_public: input.isPublic ?? false,
    })
    .select()
    .single();
  if (error || !data) return { error: error?.message ?? 'Could not create the room.' };

  const join = await joinStudyRoom(data.room_code, input.displayName, input.avatarPreset);
  if ('error' in join) return { error: join.error };
  return data as StudyRoom;
}

export async function joinStudyRoom(roomCode: string, displayName: string, avatarPreset: string): Promise<StudyRoom | { error: string }> {
  const client = getSupabaseClient();
  if (!client) return { error: 'Cloud study rooms need a configured account service.' };
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return { error: 'Sign in first — rooms are tied to your account.' };

  const code = roomCode.trim().toUpperCase();
  const { data: room, error: roomErr } = await client
    .from('study_rooms')
    .select('*')
    .eq('room_code', code)
    .maybeSingle();
  if (roomErr) return { error: roomErr.message };
  if (!room) return { error: `No room named ${code}.` };

  const { error: memberErr } = await client
    .from('study_room_members')
    .upsert({
      room_id: room.id,
      user_id: auth.user.id,
      display_name: displayName.trim().slice(0, 40) || 'Student',
      avatar_preset: AVATAR_PRESETS.includes(avatarPreset as AvatarPreset) ? avatarPreset : 'oak',
    });
  if (memberErr) return { error: memberErr.message };
  return room as StudyRoom;
}

export async function leaveStudyRoom(roomId: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return;
  await client.from('study_room_members').delete().eq('room_id', roomId).eq('user_id', auth.user.id);
}

/** Host-only durable timer state (late joiners read this row — drift-free). */
export async function setRoomTimer(input: {
  roomId: string; phase: RoomTimerPhase; startedAt: number | null; durationSec: number; breakSec?: number;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client
    .from('study_rooms')
    .update({
      timer_phase: input.phase,
      timer_started_at: input.startedAt ? new Date(input.startedAt).toISOString() : null,
      timer_duration_sec: Math.max(60, Math.round(input.durationSec)),
      ...(input.breakSec != null ? { break_duration_sec: Math.max(60, Math.round(input.breakSec)) } : {}),
    })
    .eq('id', input.roomId);
}

// ─── Sanitization ─────────────────────────────────────────────────────────────

/** The one and only sink for peer-supplied strings. */
export function sanitizePeerText(raw: string, max = 160): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ') // control characters
    .replace(/<[^>]*>/g, '')                        // tags, even though the renderer is text-only
    .trim()
    .slice(0, max);
}

// ─── The realtime hook ────────────────────────────────────────────────────────

export interface UseStudyRoomOptions {
  room: StudyRoom | null;
  displayName: string;
  avatarPreset: string;
  /** Equipped cosmetics — the ONLY look data ever broadcast. */
  avatarConfig?: AvatarConfig;
  /** Sanctuary showcase summary (levels, focus hours, plots, look). */
  sanctuary?: SanctuarySummary;
  /** False in solo mode: the campus then runs 100% locally with no network. */
  enabled: boolean;
  /** Demo mode: run a local room with a seeded friend, no network or sign-in. */
  demo?: boolean;
  onPomodoroSync?: (event: PomodoroSyncEvent) => void;
}

export interface StudyRoomApi {
  /** Presence map keyed by presence key (auth user id; 'self' for the player). */
  peers: Record<string, WorldPresence>;
  peerList: WorldPresence[];
  chat: ChatBubble[];
  connection: 'offline' | 'connecting' | 'live';
  broadcastMove: (x: number, y: number, z: number, yaw: number) => void;
  broadcastStatus: (status: MemberStatus, activeBuilding: string | null) => void;
  /** Re-announce the equipped look + current pose (called on wardrobe changes). */
  broadcastAvatar: (config: AvatarConfig, pose: PeerPose, skinId?: string | null) => void;
  /** Re-announce the non-sensitive sanctuary showcase summary. */
  broadcastSanctuary: (summary: SanctuarySummary) => void;
  /** Share the current emote id (or null to clear) — catalog ids only. */
  broadcastEmote: (emoteId: string | null) => void;
  broadcastPomodoro: (event: PomodoroSyncInput) => void;
  broadcastHangout: (event: Omit<HangoutEvent, 'from' | 'name' | 'at'>) => void;
  /** Share the seat the player sits on (seat id or null when standing). */
  broadcastSeat: (seatId: string | null, isSeated: boolean) => void;
}

const MOVE_HZ_MS = 100; // 10 Hz
const PEER_EMOTES = ['wave', 'cheer', 'bow', 'write', 'dance', 'clap', 'heart', 'stretch'] as const;
function sanitizeEmoteId(raw: unknown): string | null {
  return typeof raw === 'string' && (PEER_EMOTES as readonly string[]).includes(raw) ? raw : null;
}

function cleanSanctuary(raw: SanctuarySummary | undefined): SanctuarySummary {
  if (!raw) return {};
  const out: SanctuarySummary = {};
  if (raw.buildingLevels) {
    const full = withBuildingLevels(raw.buildingLevels);
    const levels: Partial<Record<BuildingId, number>> = {};
    for (const id of UPGRADE_BUILDING_IDS) levels[id] = full[id];
    out.buildingLevels = levels;
  }
  if (Number.isFinite(raw.totalFocusHours)) {
    out.totalFocusHours = Math.max(0, Math.round(Number(raw.totalFocusHours) * 10) / 10);
  }
  if (Number.isFinite(raw.unlockedPlotsCount)) {
    out.unlockedPlotsCount = Math.min(5, Math.max(1, Math.round(Number(raw.unlockedPlotsCount))));
  }
  out.equippedAvatarConfig = sanitizeAvatarConfig(raw.equippedAvatarConfig);
  return out;
}

/** Local-only demo room and seeded friend presence (no Supabase, no sign-in). */
export const DEMO_ROOM: StudyRoom = {
  id: 'demo-room',
  room_code: 'NEX-000',
  host_user_id: 'demo-self',
  name: 'Demo Study Room',
  timer_phase: 'idle',
  timer_duration_sec: 1500,
  break_duration_sec: 300,
  timer_started_at: null,
  is_public: false,
  created_at: '2026-01-01T00:00:00.000Z',
};

export const DEMO_PEER_ID = 'demo-peer-mika';

const DEMO_PEER_LOOK = sanitizeAvatarConfig({
  character: 'scholar',
  outfit: 'festival',
  hair: 'wavy',
  hairColor: 'sakura',
  accessory: 'scarf',
});

export const DEMO_PEER_PRESENCE: WorldPresence = {
  user_id: DEMO_PEER_ID,
  display_name: 'Mika Sato',
  avatar_preset: 'crystal',
  status: 'focusing',
  active_building: null,
  characterId: DEMO_PEER_LOOK.character,
  outfitId: DEMO_PEER_LOOK.outfit,
  hairId: DEMO_PEER_LOOK.hair,
  hairColorId: DEMO_PEER_LOOK.hairColor,
  accessoryId: DEMO_PEER_LOOK.accessory,
  pose: 'studying',
  buildingLevels: withBuildingLevels({
    observatory: 5, sanctum: 4, guildhall: 3, workshop: 5,
    vault: 2, boutique: 5, pavilion: 3, tower: 4,
  }),
  totalFocusHours: 63.5,
  unlockedPlotsCount: 4,
  equippedAvatarConfig: DEMO_PEER_LOOK,
  x: -4, y: 2.5, z: 7, yaw: 0.5,
};

export function useStudyRoom(options: UseStudyRoomOptions): StudyRoomApi {
  const { room, displayName, avatarPreset, avatarConfig, sanctuary, enabled, demo = false, onPomodoroSync } = options;

  const [peers, setPeers] = useState<Record<string, WorldPresence>>({});
  const [chat, setChat] = useState<ChatBubble[]>([]);
  const [connection, setConnection] = useState<StudyRoomApi['connection']>('offline');
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastMoveRef = useRef(0);
  const presenceRef = useRef<WorldPresence | null>(null);
  const keyRef = useRef<string>('self');
  const pomoRef = useRef(onPomodoroSync);
  const metaRef = useRef({ displayName, avatarPreset, avatarConfig: sanitizeAvatarConfig(avatarConfig), sanctuary: cleanSanctuary(sanctuary) });

  // Keep the latest callbacks/metadata reachable from channel handlers without
  // re-subscribing (synced in an effect, per React's ref rules).
  useEffect(() => {
    pomoRef.current = onPomodoroSync;
    metaRef.current = { displayName, avatarPreset, avatarConfig: sanitizeAvatarConfig(avatarConfig), sanctuary: cleanSanctuary(sanctuary) };
  });

  const track = useCallback((patch: Partial<WorldPresence>) => {
    const ch = channelRef.current;
    const look = metaRef.current.avatarConfig;
    presenceRef.current = { ...(presenceRef.current ?? {
      user_id: keyRef.current, display_name: metaRef.current.displayName,
      avatar_preset: metaRef.current.avatarPreset, status: 'exploring', active_building: null,
      characterId: look.character, outfitId: look.outfit, hairId: look.hair,
      hairColorId: look.hairColor, accessoryId: look.accessory, pose: 'idle' as PeerPose,
      ...metaRef.current.sanctuary,
    }), ...patch };
    void ch?.track(presenceRef.current);
  }, []);

  const broadcastMove = useCallback((x: number, y: number, z: number, yaw: number) => {
    const ch = channelRef.current;
    if (!ch || Date.now() - lastMoveRef.current < MOVE_HZ_MS) return;
    lastMoveRef.current = Date.now();
    presenceRef.current = { ...(presenceRef.current as WorldPresence), x, y, z, yaw };
    void ch.send({ type: 'broadcast', event: 'avatar_move', payload: { from: keyRef.current, x, y, z, yaw } });
  }, []);

  const broadcastStatus = useCallback((status: MemberStatus, activeBuilding: string | null) => {
    track({ status, active_building: activeBuilding });
  }, [track]);

  // Seats are cosmetic state shared over presence: catalog seat ids only.
  const broadcastSeat = useCallback((seatId: string | null, isSeated: boolean) => {
    const clean = typeof seatId === 'string' ? seatId.replace(/[^a-z0-9-]/gi, '').slice(0, 32) : null;
    track({ seatId: clean, isSeated: Boolean(isSeated && clean), pose: isSeated && clean ? 'studying' : 'idle' });
  }, [track]);

  const broadcastAvatar = useCallback((config: AvatarConfig, pose: PeerPose, skinId?: string | null) => {
    const look = sanitizeAvatarConfig(config);
    track({
      characterId: look.character, outfitId: look.outfit, hairId: look.hair,
      hairColorId: look.hairColor, accessoryId: look.accessory, pose,
      skinId: presenceSkinId(skinId),
    });
  }, [track]);

  const broadcastSanctuary = useCallback((summary: SanctuarySummary) => {
    const clean = cleanSanctuary(summary);
    track(clean);
  }, [track]);

  const broadcastEmote = useCallback((emoteId: string | null) => {
    const id = sanitizeEmoteId(emoteId);
    track({ activeEmote: id });
    const ch = channelRef.current;
    if (!ch || !id) return;
    void ch.send({ type: 'broadcast', event: 'avatar_emote', payload: { from: keyRef.current, emote: id } });
  }, [track]);

  const broadcastPomodoro = useCallback((event: PomodoroSyncInput) => {
    const ch = channelRef.current;
    if (!ch) return;
    void ch.send({ type: 'broadcast', event: 'pomodoro_sync', payload: { ...event, from: keyRef.current } });
    // The durable row is what late joiners recover from; broadcast covers the
    // people already in the room. Host status is enforced by RLS — a non-host
    // update simply no-ops.
    if (room && keyRef.current === room.host_user_id) {
      const endsAt = 'endsAt' in event ? event.endsAt : null;
      const phase: RoomTimerPhase = event.kind === 'start_focus' ? 'focus'
        : event.kind === 'start_break' ? 'break'
        : event.kind === 'reset' ? 'idle'
        : room.timer_phase;
      const durationSec = event.kind === 'start_focus' || event.kind === 'start_break'
        ? event.durationMin * 60
        : room.timer_duration_sec;
      const startedAt = event.kind === 'resume'
        ? (endsAt ?? 0) - durationSec * 1000
        : event.kind === 'start_focus' || event.kind === 'start_break'
          ? (endsAt ?? Date.now()) - durationSec * 1000
          : null;
      void setRoomTimer({ roomId: room.id, phase, startedAt, durationSec });
    }
  }, [room]);

  const broadcastHangout = useCallback((event: Omit<HangoutEvent, 'from' | 'name' | 'at'>) => {
    const ch = channelRef.current;
    if (!ch) return;
    void ch.send({
      type: 'broadcast', event: 'break_hangout_event',
      payload: {
        ...event,
        value: event.value != null ? sanitizePeerText(event.value) : undefined,
        from: keyRef.current, name: metaRef.current.displayName, at: Date.now(),
      },
    });
  }, []);

  useEffect(() => {
    if (demo) {
      // Demo room: no network. Seed one friend so the roster and the friend
      // Sanctuary Showcase can be tested end to end.
      if (!enabled || !room) return () => {};
      keyRef.current = 'self';
      const meta = metaRef.current;
      const look = meta.avatarConfig;
      const self: WorldPresence = {
        user_id: 'self', display_name: meta.displayName, avatar_preset: meta.avatarPreset,
        status: 'exploring', active_building: null,
        characterId: look.character, outfitId: look.outfit, hairId: look.hair,
        hairColorId: look.hairColor, accessoryId: look.accessory, pose: 'idle',
        ...meta.sanctuary,
      };
      presenceRef.current = self;
      setPeers({ self, [DEMO_PEER_PRESENCE.user_id]: { ...DEMO_PEER_PRESENCE } });
      setConnection('live');
      return () => { presenceRef.current = null; setPeers({}); setChat([]); setConnection('offline'); };
    }
    const client = getSupabaseClient();
    if (!client || !enabled || !room) {
      // No setState in the effect body: the disabled case is derived at render.
      return () => {};
    }

    let disposed = false;
    let channel: RealtimeChannel | null = null;

    void (async () => {
      setConnection('connecting');
      const { data: auth } = await client.auth.getUser();
      if (disposed) return;
      keyRef.current = auth.user?.id ?? 'self';
      channel = client.channel(`room:${room.room_code}`, { config: { presence: { key: keyRef.current } } });
      channelRef.current = channel;

      channel
        .on('presence', { event: 'sync' }, () => {
          if (disposed) return;
          const state = channel!.presenceState<WorldPresence>();
          const next: Record<string, WorldPresence> = {};
          Object.entries(state).forEach(([key, entries]) => {
            const p = (entries[0] ?? null) as WorldPresence | null;
            if (!p) return;
            // Own presence is re-keyed to 'self' so every consumer (avatar
            // renderer, room count) can drop it without knowing the auth id.
            const isSelf = key === keyRef.current;
            // Cosmetics are clamped onto known catalog ids — unknown values
            // fall back to the default look instead of leaking anything.
            const look = sanitizeAvatarConfig({
              character: p.characterId,
              outfit: p.outfitId,
              hair: p.hairId,
              hairColor: p.hairColorId,
              accessory: p.accessoryId,
            } as Partial<AvatarConfig>);
            next[key] = {
              user_id: isSelf ? 'self' : key,
              display_name: sanitizePeerText(p.display_name ?? 'Student', 40),
              avatar_preset: AVATAR_PRESETS.includes(p.avatar_preset as AvatarPreset) ? p.avatar_preset : 'oak',
              status: (['focusing', 'break', 'exploring', 'in_building', 'building'] as const).includes(p.status as never)
                ? (p.status as MemberStatus) : 'exploring',
              active_building: typeof p.active_building === 'string' ? p.active_building : null,
              characterId: look.character,
              outfitId: look.outfit,
              hairId: look.hair,
              hairColorId: look.hairColor,
              accessoryId: look.accessory,
              skinId: presenceSkinId(p.skinId),
              pose: (['idle', 'walking', 'studying', 'singing'] as const).includes(p.pose as never)
                ? (p.pose as PeerPose) : 'idle',
              activeEmote: sanitizeEmoteId(p.activeEmote),
              seatId: typeof p.seatId === 'string' ? p.seatId.replace(/[^a-z0-9-]/gi, '').slice(0, 32) || null : null,
              isSeated: Boolean(p.isSeated),
              buildingLevels: p.buildingLevels && typeof p.buildingLevels === 'object'
                ? withBuildingLevels(p.buildingLevels) : undefined,
              totalFocusHours: Number.isFinite(p.totalFocusHours)
                ? Math.max(0, Math.round(Number(p.totalFocusHours) * 10) / 10) : undefined,
              unlockedPlotsCount: Number.isFinite(p.unlockedPlotsCount)
                ? Math.min(5, Math.max(1, Math.round(Number(p.unlockedPlotsCount)))) : undefined,
              equippedAvatarConfig: p.equippedAvatarConfig
                ? sanitizeAvatarConfig(p.equippedAvatarConfig) : look,
              x: typeof p.x === 'number' ? p.x : undefined,
              y: typeof p.y === 'number' ? p.y : undefined,
              z: typeof p.z === 'number' ? p.z : undefined,
              yaw: typeof p.yaw === 'number' ? p.yaw : undefined,
            };
          });
          setPeers(next);
          setConnection('live');
        })
        .on('broadcast', { event: 'avatar_move' }, ({ payload }) => {
          const p = payload as { from?: string; x: number; y: number; z: number; yaw: number };
          if (!p || typeof p.x !== 'number') return;
          setPeers((prev) => {
            const key = p.from ?? '';
            const base = prev[key];
            if (!base) return prev; // moves for someone presence hasn't announced yet
            return { ...prev, [key]: { ...base, x: p.x, y: p.y, z: p.z, yaw: p.yaw } };
          });
        })
        .on('broadcast', { event: 'avatar_emote' }, ({ payload }) => {
          const p = payload as { from?: string; emote?: unknown };
          const emote = sanitizeEmoteId(p?.emote);
          const key = p?.from ?? '';
          if (!key || !emote) return;
          setPeers((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], activeEmote: emote } } : prev));
        })
        .on('broadcast', { event: 'pomodoro_sync' }, ({ payload }) => {
          const p = payload as PomodoroSyncEvent;
          if (!p || !p.kind || p.from === keyRef.current) return;
          pomoRef.current?.(p);
        })
        .on('broadcast', { event: 'break_hangout_event' }, ({ payload }) => {
          const p = payload as HangoutEvent;
          if (!p || !p.kind || p.from === keyRef.current) return;
          if (p.kind === 'chat' && p.value) {
            const name = sanitizePeerText(p.name ?? 'Student', 40);
            const text = sanitizePeerText(p.value);
            const at = typeof p.at === 'number' ? p.at : Date.now();
            setChat((prev) => [...prev.slice(-40), { id: at + Math.random(), name, text, at }]);
          }
          window.dispatchEvent(new CustomEvent('nexus:world-hangout', { detail: p }));
        })
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') {
            presenceRef.current = null; // fresh announce with current meta
            track({ status: 'exploring', active_building: null });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setConnection('offline');
          }
        });
    })();

    return () => {
      disposed = true;
      channelRef.current = null;
      presenceRef.current = null;
      setPeers({});
      setChat([]);
      if (channel) void client.removeChannel(channel);
    };
  }, [room?.id, room?.room_code, enabled, track, demo]);

  // Solo mode is derived, not stored: with no room the campus is fully local.
  const live = Boolean(enabled && room);
  const peerList = useMemo(
    () => (live ? Object.values(peers).filter((p) => p.user_id !== 'self') : []),
    [peers, live],
  );

  return {
    peers: live ? peers : {},
    peerList,
    chat: live ? chat : [],
    connection: live ? connection : 'offline',
    broadcastMove,
    broadcastStatus,
    broadcastAvatar,
    broadcastSanctuary,
    broadcastEmote,
    broadcastPomodoro,
    broadcastHangout,
    broadcastSeat,
  };
}

/** Drift-free remaining seconds for a late joiner reading the room row. */
export function roomTimerRemaining(room: StudyRoom, now = Date.now()): number {
  if (room.timer_phase === 'idle' || !room.timer_started_at) return 0;
  const durationMs = (room.timer_phase === 'focus' ? room.timer_duration_sec : room.break_duration_sec) * 1000;
  const endsAt = new Date(room.timer_started_at).getTime() + durationMs;
  return Math.max(0, Math.round((endsAt - now) / 1000));
}
