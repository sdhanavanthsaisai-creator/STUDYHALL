'use client';

// ─── Equipped character showcase ──────────────────────────────────────────────
// Renders the equipped Bedrock .mcpack skin (or the default bundled skin) in
// a lightweight, lazy-loaded 3D stage. Under prefers-reduced-motion / reduce3d /
// calm motion it swaps to a clean static 2D portrait snapshot instead of
// starting WebGL.

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { enterGameModeWithLandscape } from '@/components/nexus/world/useMobileLandscape';
import dynamic from 'next/dynamic';
import { ArrowUpRight, Flame, Sparkles } from 'lucide-react';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { resolveAvatarSkin, useEquippedSkin, bundledSkinById, type AvatarSkin } from '@/lib/nexus/skin-catalog';
import { defaultSkinId } from '@/lib/nexus/wardrobe-catalog';
import { cumulativeFocusHours } from '@/lib/nexus/campus-evolution';
import { computeStreak } from '@/lib/nexus/utils';
import { skinFaceDataUrl } from '@/lib/nexus/mcpack-parser';
import { useWorldUI } from '@/components/nexus/world/world-store';
import { EMOTES, type AvatarEmoteId, type CompanionMood } from '@/components/nexus/world/CharacterRig';

const CharacterStageCanvas = dynamic(() => import('@/components/nexus/world/CharacterStageCanvas'), {
  ssr: false,
  loading: () => <div className="grid-bg h-full w-full" aria-hidden="true" />,
});

export function useResolvedSkin(skinId: string | null | undefined): AvatarSkin | null {
  const [resolved, setResolved] = useState<{ id: string; skin: AvatarSkin | null } | null>(null);
  useEffect(() => {
    if (!skinId) return;
    let alive = true;
    void resolveAvatarSkin(skinId).then((skin) => {
      if (alive) setResolved({ id: skinId, skin });
    });
    return () => { alive = false; };
  }, [skinId]);
  if (!skinId) return null;
  return resolved && resolved.id === skinId ? resolved.skin : null;
}

export function studyRankTitle(hours: number): string {
  if (hours >= 100) return 'Grand Master Scholar';
  if (hours >= 50) return 'Sanctuary Sage';
  if (hours >= 20) return 'Deep Focus Adept';
  if (hours >= 5) return 'Steady Scholar';
  return 'Curious Novice';
}

export function equippedCharacterLabel(skinId?: string | null): string {
  if (skinId) {
    const bundled = bundledSkinById(skinId);
    return bundled?.displayName ?? 'Custom Bedrock Skin';
  }
  return bundledSkinById(defaultSkinId())?.displayName ?? 'Default Character';
}

/** Clean flat 2D portrait used when motion is calmed/off/reduced. */
export function CharacterPortrait2D({
  skin, className = '',
}: { skin?: AvatarSkin | null; className?: string }) {
  const [faceUrl, setFaceUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!skin) return;
    let alive = true;
    void skinFaceDataUrl(skin.textureUrl, skin.resolution)
      .then((url) => { if (alive) setFaceUrl(url); })
      .catch(() => { if (alive) setFaceUrl(null); });
    return () => { alive = false; };
  }, [skin]);

  return (
    <div
      data-testid="profile-character-static"
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-foreground/[0.08] via-transparent to-foreground/[0.04] ${className}`}
    >
      <div className="absolute inset-x-8 bottom-2 h-6 rounded-[50%] bg-foreground/15 blur-md" aria-hidden="true" />
      {skin && faceUrl ? (
        <img
          src={faceUrl}
          alt={`${equippedCharacterLabel('custom')} portrait`}
          className="relative h-28 w-28 rounded-2xl border border-foreground/15 shadow-lg"
          style={{ imageRendering: 'pixelated' }}
        />
      ) : (
        <svg viewBox="0 0 160 190" className="relative h-[88%] max-h-44 w-auto drop-shadow-lg" role="img" aria-label="Default character portrait">
          <ellipse cx="80" cy="177" rx="44" ry="7" fill="rgba(0,0,0,0.18)" />
          <rect x="38" y="120" width="84" height="56" rx="12" fill="#d9dde6" />
          <rect x="50" y="28" width="60" height="58" rx="10" fill="#e8d4bd" />
          <rect x="27" y="126" width="18" height="50" rx="6" fill="#b9c0cd" />
          <rect x="115" y="126" width="18" height="50" rx="6" fill="#b9c0cd" />
        </svg>
      )}
    </div>
  );
}

export interface ProfileCharacterStageProps {
  skinId?: string | null;
  /** Use the currently equipped local skin when skinId is omitted. */
  useEquipped?: boolean;
  compact?: boolean;
  showMeta?: boolean;
  companionMood?: CompanionMood | null;
  className?: string;
}

export default function ProfileCharacterStage({
  skinId, useEquipped = false, compact = false, showMeta = true, companionMood, className = '',
}: ProfileCharacterStageProps) {
  const equippedSkinId = useNexus((s) => s.wardrobe.skinId);
  const equippedSkin = useEquippedSkin();
  const resolvedPropSkin = useResolvedSkin(useEquipped ? null : skinId);
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  const animate = motion === 'full' && !reduce3d;

  const sessions = useNexus((s) => s.sessions);
  const dailyLogs = useNexus((s) => s.dailyLogs);
  const name = useNexus((s) => s.profile.name);

  const effectiveSkin = useEquipped ? equippedSkin : resolvedPropSkin;
  const effectiveSkinId = useEquipped ? equippedSkinId : skinId;

  const rotationRef = useRef(0);
  const drag = useRef<{ x: number; yaw: number } | null>(null);
  const [wave, setWave] = useState<{ id: string; start: number } | null>(null);
  const [userEmote, setUserEmote] = useState<{ id: AvatarEmoteId; start: number } | null>(null);
  const [emoteActive, setEmoteActive] = useState<AvatarEmoteId | null>(null);
  const emoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emoteUntil = useRef(0);

  // Gentle periodic hand wave when full motion is allowed and the user is not
  // playing an emote of their own.
  useEffect(() => {
    if (!animate || companionMood) return;
    let interval = 0;
    const t = window.setTimeout(() => {
      if (performance.now() < emoteUntil.current) return;
      setWave({ id: 'wave', start: performance.now() });
      interval = window.setInterval(() => {
        if (performance.now() < emoteUntil.current) return;
        setWave({ id: 'wave', start: performance.now() });
      }, 7000);
    }, 900);
    return () => { window.clearTimeout(t); window.clearInterval(interval); };
  }, [animate, companionMood]);

  useEffect(() => () => { if (emoteTimer.current) clearTimeout(emoteTimer.current); }, []);

  const playEmote = (id: AvatarEmoteId) => {
    const def = EMOTES.find((e) => e.id === id);
    const duration = def?.durationMs ?? 2600;
    const now = performance.now();
    emoteUntil.current = now + duration;
    setUserEmote({ id, start: now });
    setEmoteActive(id);
    if (emoteTimer.current) clearTimeout(emoteTimer.current);
    emoteTimer.current = setTimeout(() => setEmoteActive(null), duration);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!animate) return;
    drag.current = { x: e.clientX, yaw: rotationRef.current };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    rotationRef.current = drag.current.yaw + (e.clientX - drag.current.x) * 0.012;
  };
  const onPointerUp = () => { drag.current = null; };

  const hours = cumulativeFocusHours({ sessions, dailyLogs } as Parameters<typeof cumulativeFocusHours>[0]);
  const streak = computeStreak(dailyLogs);
  const label = equippedCharacterLabel(effectiveSkinId);

  const customize = () => {
    useWorldUI.getState().setShopOpen(true);
    enterGameModeWithLandscape((patch) => useNexus.getState().setSetting(patch));
  };

  if (compact) {
    return (
      <div className={`relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-foreground/12 bg-foreground/[0.04] ${className}`} data-testid="profile-character-compact">
        {animate ? (
          <CharacterStageCanvas
            skin={effectiveSkin}
            rotationRef={rotationRef}
            cameraZ={5.6}
            lookY={0.35}
          />
        ) : (
          <CharacterPortrait2D skin={effectiveSkin} />
        )}
      </div>
    );
  }

  return (
    <section
      data-testid="profile-character-stage"
      className={`glass overflow-hidden rounded-2xl border border-foreground/12 ${className}`}
      aria-label="Equipped character showcase"
    >
      <div
        className={`relative ${animate ? 'cursor-grab touch-none active:cursor-grabbing' : ''} h-48 sm:h-56`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        data-testid="profile-character-viewport"
      >
        {animate ? (
          <CharacterStageCanvas
            skin={effectiveSkin}
            emote={userEmote ?? wave}
            companionMood={companionMood}
            rotationRef={rotationRef}
          />
        ) : (
          <CharacterPortrait2D skin={effectiveSkin} />
        )}
        <span className="pointer-events-none absolute right-2 top-2 rounded-full border border-foreground/12 bg-background/70 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
          {animate ? 'Live 3D · drag to turn' : 'Static portrait'}
        </span>
      </div>
      {animate && !companionMood && (
        <div
          data-testid="profile-emote-bar"
          className="slim-scroll flex gap-1.5 overflow-x-auto border-t border-foreground/10 px-3 py-2"
          role="group"
          aria-label="Character emotes"
        >
          {EMOTES.map((e) => (
            <button
              key={e.id}
              type="button"
              data-testid={`profile-emote-${e.id}`}
              aria-pressed={emoteActive === e.id}
              onClick={() => playEmote(e.id)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[10px] font-semibold transition-colors ${
                emoteActive === e.id
                  ? 'border-foreground/40 bg-foreground/15'
                  : 'border-foreground/12 bg-foreground/[0.04] hover:bg-foreground/10'
              }`}
            >
              <span aria-hidden="true">{e.icon}</span>
              {e.label}
            </button>
          ))}
        </div>
      )}
      {showMeta && (
        <div className="space-y-2 border-t border-foreground/10 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold" data-testid="profile-character-name">{label}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1"><Sparkles className="h-3 w-3" aria-hidden="true" /> {studyRankTitle(hours)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1"><Flame className="h-3 w-3 text-orange-400" aria-hidden="true" /> {streak.current}-day streak</span>
              </p>
            </div>
            <button
              type="button"
              onClick={customize}
              data-testid="customize-in-sanctuary"
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-foreground/15 px-2.5 text-[10px] font-semibold transition-colors hover:bg-foreground/10"
            >
              Customize in Sanctuary <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          {name ? <p className="text-[10px] text-muted-foreground">Worn by {name}.</p> : null}
        </div>
      )}
    </section>
  );
}
