'use client';

// ─── Instant-play Multiplayer HUD panel ───────────────────────────────────────
// A compact pill under the top-right HUD row opens a fixed, scrollable panel:
// player name, room code + Join / Create Room, Copy Invite Link, live connection
// status + online count and Leave Room. The panel is fixed-positioned with a
// high z-index so it never clips or hides behind mobile HUD layers.

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, LogOut, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clickTone } from '@/lib/nexus/feedback';
import {
  DEFAULT_ROOM_CODE, loadRoomPrefill, normalizeRoomCode,
  type ConnectionStatus, type MultiplayerRoomApi,
} from '@/lib/multiplayer';

const STATUS_META: Record<ConnectionStatus, { label: string; dot: string; text: string }> = {
  connected: { label: 'Connected', dot: 'bg-emerald-400', text: 'text-emerald-500' },
  connecting: { label: 'Connecting', dot: 'bg-amber-400 animate-pulse', text: 'text-amber-500' },
  error: { label: 'Error', dot: 'bg-red-400', text: 'text-red-400' },
  offline: { label: 'Offline', dot: 'bg-zinc-400', text: 'text-muted-foreground' },
};

function fallbackCopy(text: string): void {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch { /* nothing else to try */ }
}

export interface MultiplayerPanelProps {
  controller: MultiplayerRoomApi;
  /** Room currently joined (null = solo). */
  roomCode: string | null;
  playerName: string;
  onNameChange: (name: string) => void;
  onJoin: (code: string) => void;
  onLeave: () => void;
}

export default function MultiplayerPanel({
  controller,
  roomCode,
  playerName,
  onNameChange,
  onJoin,
  onLeave,
}: MultiplayerPanelProps) {
  const [open, setOpen] = useState(false);
  // Pre-fill from ?room=<code> / last used room; typed edits override it, and
  // the joined room always wins once connected.
  const [prefill] = useState(() => loadRoomPrefill());
  const [codeEdit, setCodeEdit] = useState<string | null>(null);
  const codeDraft = codeEdit ?? roomCode ?? prefill;
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const status = controller.connectionStatus;
  const meta = STATUS_META[status];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => () => {
    if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
  }, []);

  const draft = normalizeRoomCode(codeDraft);
  const inviteCode = roomCode ?? draft ?? DEFAULT_ROOM_CODE;

  const copyInvite = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', inviteCode);
    const link = url.toString();
    const done = () => {
      setCopied(true);
      if (copyTimer.current != null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(link)
        .then(done)
        .catch(() => { fallbackCopy(link); done(); });
    } else {
      fallbackCopy(link);
      done();
    }
  };

  const joining = status === 'connecting' && Boolean(roomCode);

  return (
    <>
      <button
        type="button"
        data-hud
        data-testid="hud-multiplayer"
        onClick={() => { setOpen((v) => !v); clickTone('wood'); }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Open multiplayer"
        className="glass-strong pointer-events-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-foreground/15 px-3 text-[11px] font-semibold text-foreground shadow-lg transition-colors hover:bg-foreground/10"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
        <Users className="h-3.5 w-3.5" aria-hidden="true" />
        Multiplayer
        {status === 'connected' && (
          <span
            data-testid="hud-multiplayer-count"
            className="rounded-full bg-foreground/10 px-1.5 font-mono text-[10px] tabular-nums"
          >
            {controller.playerCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="pointer-events-auto fixed inset-0 z-[74]"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            data-hud
            data-testid="multiplayer-panel"
            role="dialog"
            aria-label="Multiplayer"
            className="glass-strong slim-scroll pointer-events-auto fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] top-[calc(env(safe-area-inset-top,0px)+6.25rem)] z-[75] max-h-[calc(100dvh-7rem)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-2xl border border-foreground/15 p-3 shadow-2xl md:right-3"
          >
            <div className="flex items-center gap-2 pb-2">
              <Users className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <h3 className="flex-1 text-sm font-black tracking-tight">Multiplayer</h3>
              <button
                type="button"
                onClick={() => { setOpen(false); clickTone('wood'); }}
                aria-label="Close multiplayer"
                className="grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground sm:h-8 sm:w-8"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Status + live online count */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-foreground/[0.06] px-3 py-2">
              <span data-testid="multiplayer-status" className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
                <span className={meta.text}>{meta.label}</span>
              </span>
              <span className="text-[11px] text-muted-foreground">
                Online Players ·{' '}
                <span data-testid="multiplayer-player-count" className="font-mono font-bold text-foreground">
                  {controller.playerCount}
                </span>
              </span>
            </div>
            {!controller.available && (
              <p className="mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-[11px] leading-snug text-amber-600 dark:text-amber-300">
                Online play is offline. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to enable live rooms.
              </p>
            )}

            {/* Player name */}
            <label
              htmlFor="mp-player-name"
              className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground"
            >
              Player Name
            </label>
            <Input
              id="mp-player-name"
              data-testid="multiplayer-name-input"
              value={playerName}
              onChange={(e) => onNameChange(e.target.value.slice(0, 24))}
              maxLength={24}
              placeholder="Your name"
              autoComplete="off"
              className="mt-1 h-11 rounded-xl text-xs sm:h-10"
            />

            {/* Room code */}
            <label
              htmlFor="mp-room-code"
              className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground"
            >
              Room Code
            </label>
            <Input
              id="mp-room-code"
              data-testid="multiplayer-room-input"
              value={codeDraft}
              onChange={(e) => setCodeEdit(e.target.value.slice(0, 24))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (draft) { setCodeEdit(null); onJoin(draft); clickTone('wood'); }
                }
              }}
              placeholder={DEFAULT_ROOM_CODE}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="mt-1 h-11 rounded-xl font-mono text-xs sm:h-10"
            />

            <div className="mt-2 flex flex-col gap-1.5">
              <Button
                type="button"
                data-testid="multiplayer-join-btn"
                className="h-11 w-full rounded-full text-xs sm:h-10"
                disabled={!draft || joining}
                onClick={() => { if (draft) { setCodeEdit(null); onJoin(draft); clickTone('wood'); } }}
              >
                {joining ? 'Joining…' : 'Join / Create Room'}
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="multiplayer-copy-link-btn"
                className="h-11 w-full rounded-full text-xs sm:h-10"
                disabled={!inviteCode}
                onClick={copyInvite}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Invite link copied' : 'Copy Invite Link'}
              </Button>
            </div>

            {/* Players in the room */}
            {roomCode && status === 'connected' && (
              <div className="mt-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  Room <span className="font-mono text-foreground">{roomCode}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1" data-testid="multiplayer-player-list">
                  <span className="rounded-full bg-foreground/10 px-2 py-0.5 text-[10px] font-semibold">
                    {(playerName || 'You').trim() || 'You'} · You
                  </span>
                  {controller.players.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              data-testid="multiplayer-leave-btn"
              className="mt-3 h-11 w-full rounded-full text-xs sm:h-10"
              disabled={!roomCode}
              onClick={() => { onLeave(); clickTone('wood'); }}
            >
              <LogOut className="h-3.5 w-3.5" /> Leave Room
            </Button>

            <p className="mt-2 text-[10px] leading-snug text-muted-foreground">
              Room {roomCode ?? (draft || DEFAULT_ROOM_CODE)}. Friends open your invite link and tap Join / Create Room.
              Only your name, skin, position and emotes are shared.
            </p>
          </div>
        </>
      )}
    </>
  );
}
