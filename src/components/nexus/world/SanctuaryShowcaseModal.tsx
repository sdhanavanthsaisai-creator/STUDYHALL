'use client';

// ─── Friend Sanctuary Showcase ────────────────────────────────────────────────
// Opened by tapping a friend in the multiplayer roster. Shows only the
// non-sensitive presence summary: equipped character, focus hours, plot count,
// total campus level and every upgraded shrine. Notes, tasks, grades and BYOK
// keys never enter the presence channel, so they cannot appear here.

import { useEffect } from 'react';
import { Clock, Sparkles, Trees, X } from 'lucide-react';
import type { StudyRoomApi } from '@/lib/nexus/world-multiplayer';
import {
  UPGRADE_BUILDING_IDS, buildingLevelDef, buildingUpgradeName, buildingLevelsSum, withBuildingLevels,
} from '@/lib/nexus/building-upgrades';
import { sanitizeAvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import { useNexus } from '@/lib/nexus/store';
import ProfileCharacterStage, { equippedCharacterLabel } from '@/components/nexus/ProfileCharacterStage';
import { cn } from '@/lib/utils';

type Peer = StudyRoomApi['peerList'][number];

export default function SanctuaryShowcaseModal({
  peer, onClose,
}: {
  peer: Peer | null;
  onClose: () => void;
}) {
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  useEffect(() => {
    if (!peer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [peer, onClose]);

  if (!peer) return null;
  const levels = withBuildingLevels(peer.buildingLevels ?? {});
  const totalLevel = buildingLevelsSum(levels);
  const maxLevel = UPGRADE_BUILDING_IDS.length * 5;
  const upgraded = UPGRADE_BUILDING_IDS
    .map((id) => ({ id, level: levels[id] }))
    .sort((a, b) => b.level - a.level);
  const config = sanitizeAvatarConfig(peer.equippedAvatarConfig);
  const hours = Number.isFinite(peer.totalFocusHours) ? peer.totalFocusHours as number : 0;
  const plots = Number.isFinite(peer.unlockedPlotsCount) ? peer.unlockedPlotsCount as number : 1;

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${peer.display_name}'s sanctuary showcase`}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      data-testid="sanctuary-showcase-modal"
    >
      <div className="glass-strong max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-foreground/12 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Sanctuary Showcase</p>
            <h3 className="mt-0.5 truncate text-lg font-black tracking-tight">{peer.display_name || 'Friend'}</h3>
            <p className="truncate text-[11px] text-muted-foreground">{equippedCharacterLabel(config, peer.skinId)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sanctuary showcase"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-foreground/12 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3">
          <ProfileCharacterStage
            config={config}
            skinId={peer.skinId ?? null}
            showMeta={false}
            className="!border-foreground/10"
          />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.04] p-2.5 text-center">
            <Sparkles className="mx-auto h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <p className="mt-1 font-mono text-base font-bold tabular-nums" data-testid="showcase-campus-level">Lv. {totalLevel}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Campus / {maxLevel}</p>
          </div>
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.04] p-2.5 text-center">
            <Clock className="mx-auto h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <p className="mt-1 font-mono text-base font-bold tabular-nums">{hours.toFixed(1)}h</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Focus hours</p>
          </div>
          <div className="rounded-2xl border border-foreground/10 bg-foreground/[0.04] p-2.5 text-center">
            <Trees className="mx-auto h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <p className="mt-1 font-mono text-base font-bold tabular-nums">{plots}</p>
            <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Plots</p>
          </div>
        </div>

        <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Upgraded shrines</p>
        <div className="mt-1.5 space-y-1.5">
          {upgraded.map(({ id, level }) => (
            <div
              key={id}
              className={cn(
                'flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5',
                level >= 2 ? 'border-foreground/15 bg-foreground/[0.04]' : 'border-foreground/8 opacity-60',
              )}
              data-testid={`showcase-building-${id}`}
            >
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold">{buildingUpgradeName(id)}</p>
                <p className="truncate text-[9px] text-muted-foreground">{buildingLevelDef(id, level).name}</p>
              </div>
              <span
                className={cn(
                  'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold',
                  level >= 5 ? 'border-amber-400/50 text-amber-300'
                    : level >= 3 ? 'border-cyan-400/40 text-cyan-300'
                    : level >= 2 ? 'border-foreground/25 text-foreground'
                    : 'border-foreground/12 text-muted-foreground',
                )}
              >
                Lv. {level}
              </span>
            </div>
          ))}
        </div>

        <p className="mt-3 text-center text-[10px] leading-relaxed text-muted-foreground">
          Only public sanctuary progress and the equipped look are shared. Notes, tasks, grades and API keys stay private.
        </p>
      </div>
    </div>
  );
}
