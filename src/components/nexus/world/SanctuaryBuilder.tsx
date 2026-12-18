'use client';

// ─── Sanctuary Builder panel ──────────────────────────────────────────────────
// The DOM half of Build Mode: pick a decoration, rotate it, unlock land, buy a
// bigger shrine. Placement itself happens on the 3D island (BuildGhost), so the
// panel stays out of the canvas and keeps 44px touch targets.

import { useMemo } from 'react';
import { Coins, Hammer, RotateCw, Trash2, Undo2, X } from 'lucide-react';
import type { CampusState } from '@/lib/nexus/campus-evolution';
import { useNexus } from '@/lib/nexus/store';
import { clickTone } from '@/lib/nexus/feedback';
import { haptics } from '@/lib/nexus/haptics';
import {
  DECORATIONS, DECORATION_LIST, TERRACES,
} from '@/lib/nexus/sanctuary-expansion';
import {
  UPGRADE_BUILDING_IDS, buildingLevelDef, buildingUpgradeName, nextBuildingLevel,
} from '@/lib/nexus/building-upgrades';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { useWorldUI } from './world-store';
import { useSimState } from './use-sim';

export default function SanctuaryBuilder({ campus }: { campus: CampusState }) {
  const buildMode = useWorldUI((s) => s.buildMode);
  const buildItem = useWorldUI((s) => s.buildItem);
  const movingDecorationId = useWorldUI((s) => s.movingDecorationId);
  const buildRotation = useWorldUI((s) => s.buildRotation);
  const buildHint = useWorldUI((s) => s.buildHint);
  const setBuildMode = useWorldUI((s) => s.setBuildMode);
  const setBuildItem = useWorldUI((s) => s.setBuildItem);
  const cancelMoveDecoration = useWorldUI((s) => s.cancelMoveDecoration);
  const rotateBuildItem = useWorldUI((s) => s.rotateBuildItem);

  const coins = useNexus((s) => s.wardrobe.coins);
  const spendFocusCoins = useNexus((s) => s.spendFocusCoins);
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const setBuildingLevel = useNexus((s) => s.setBuildingLevel);

  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);
  const decorations = useSanctuary((s) => s.decorations);
  const unlockTerrace = useSanctuary((s) => s.unlockTerrace);
  const removeDecoration = useSanctuary((s) => s.removeDecoration);
  const resetLayout = useSanctuary((s) => s.resetLayout);
  const spendTimber = useSanctuary((s) => s.spendTimber);
  const sim = useSimState();
  const moving = movingDecorationId ? decorations.find((d) => d.id === movingDecorationId) ?? null : null;

  const hours = campus.totals.focusHours;
  const upgrades = useMemo(
    () => UPGRADE_BUILDING_IDS.map((id) => {
      const current = Math.max(1, Math.min(5, Math.round(buildingLevels?.[id] ?? 1)));
      return {
        id,
        name: buildingUpgradeName(id),
        current,
        currentName: buildingLevelDef(id, current).name,
        next: nextBuildingLevel(id, current),
      };
    }),
    [buildingLevels],
  );

  if (!buildMode) return null;

  return (
    <div
      data-hud
      className="glass-strong pointer-events-auto fixed left-[calc(env(safe-area-inset-left,0px)+0.75rem)] bottom-[calc(env(safe-area-inset-bottom,0px)+8.5rem)] z-40 max-h-[58vh] w-[min(92vw,22rem)] overflow-y-auto rounded-2xl border border-foreground/12 p-3 md:bottom-16"
      role="dialog"
      aria-label="Sanctuary Builder"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold">
          <Hammer className="h-3.5 w-3.5" /> Sanctuary Builder
        </p>
        <div className="flex items-center gap-1.5">
          <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-1 text-[11px] font-bold text-amber-500 dark:text-amber-300">
            <Coins className="h-3 w-3" /> {coins.toLocaleString()}
          </span>
          <button
            onClick={() => { setBuildMode(false); clickTone('wood'); }}
            className="grid h-11 w-11 place-items-center rounded-full border border-foreground/12"
            aria-label="Close Build Mode"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <p className="mb-2 text-[10px] leading-relaxed text-muted-foreground">
        Pick an item, then tap the island to place it. Tap a placed decoration to pick it up and move it.
        Green = valid, red = blocked. <span className="kbd mx-1">R</span> rotates. <span className="kbd">Esc</span> exits.
      </p>
      <p
        role="status"
        className={`mb-2 rounded-lg border px-2 py-1 text-[10px] font-semibold ${buildHint ? 'border-rose-400/30 bg-rose-400/10 text-rose-500' : 'border-foreground/10 text-muted-foreground'}`}
      >
        {buildHint || (moving
          ? `Moving ${DECORATIONS[moving.type].name} — tap a clear spot to drop it. R rotates, Esc cancels.`
          : buildItem ? 'Tap a clear lawn inside an unlocked plot.' : 'Pick an item to place, or tap a placed decoration to move it.')}
      </p>

      <div className="grid grid-cols-2 gap-1.5">
        {DECORATION_LIST.map((d) => (
          <button
            key={d.type}
            onClick={() => { setBuildItem(buildItem === d.type ? null : d.type); clickTone('wood'); }}
            aria-pressed={buildItem === d.type}
            className={`min-h-11 rounded-xl border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors ${buildItem === d.type ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-600 dark:text-emerald-300' : 'border-foreground/12 hover:bg-foreground/5'}`}
          >
            {d.name}
            <span className="block text-[9px] font-normal text-muted-foreground">{d.w}×{d.d} · {d.blurb}</span>
          </button>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          onClick={() => { rotateBuildItem(); clickTone('wood'); }}
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-foreground/12 px-3 text-[11px] font-semibold"
        >
          <RotateCw className="h-3.5 w-3.5" /> Rotate ({buildRotation * 90}°)
        </button>
        {moving && (
          <button
            onClick={() => { cancelMoveDecoration(); clickTone('wood'); }}
            className="flex min-h-11 items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/10 px-3 text-[11px] font-semibold text-amber-600 dark:text-amber-300"
          >
            <X className="h-3.5 w-3.5" /> Cancel move
          </button>
        )}
        <button
          onClick={() => {
            const last = decorations[decorations.length - 1];
            if (last) {
              if (last.id === movingDecorationId) cancelMoveDecoration();
              removeDecoration(last.id);
              haptics.block();
              clickTone('wood');
            }
          }}
          disabled={decorations.length === 0}
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-foreground/12 px-3 text-[11px] font-semibold disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" /> Undo
        </button>
        <button
          onClick={() => {
            if (window.confirm('Reset the sanctuary layout? Bought sizes and land stay.')) {
              cancelMoveDecoration();
              resetLayout();
              haptics.block();
              clickTone('glass');
            }
          }}
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-rose-400/30 px-3 text-[11px] font-semibold text-rose-500"
        >
          <Trash2 className="h-3.5 w-3.5" /> Reset layout
        </button>
      </div>

      <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Land terraces</p>
      <div className="mt-1 space-y-1.5">
        {TERRACES.filter((t) => t.id !== 'courtyard').map((t) => {
          const owned = unlockedTerraces.includes(t.id);
          const hoursOk = hours >= t.atHours;
          const canBuy = !owned && hoursOk && coins >= t.costCoins && sim.timber >= t.costTimber;
          return (
            <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-foreground/10 px-2 py-1.5">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold">{t.name}</p>
                <p className="text-[9px] text-muted-foreground">
                  {owned ? 'Unlocked' : `${t.costCoins} coins + ${t.costTimber} timber · ${t.atHours}h focus`}
                </p>
              </div>
              <button
                disabled={owned || !canBuy}
                onClick={() => {
                  if (!canBuy) return;
                  if (spendFocusCoins(t.costCoins)) {
                    spendTimber(t.costTimber);
                    unlockTerrace(t.id);
                    haptics.block();
                    clickTone('success');
                  }
                }}
                className="min-h-11 shrink-0 rounded-full border border-foreground/12 px-3 text-[10px] font-bold disabled:opacity-40"
              >
                {owned ? 'Open' : hoursOk ? 'Unlock' : `${t.atHours}h`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Building upgrades · Lv. 1–5</p>
      <p className="mt-1 text-[9px] leading-relaxed text-muted-foreground">
        Spend study-earned Focus Coins and Spirit Timber to grow every shrine, including the Settings Shrine. Progress syncs with your campus snapshot.
      </p>
      <div className="mt-1 space-y-1.5">
        {upgrades.map((u) => {
          const canBuy = Boolean(u.next) && coins >= u.next!.costCoins && sim.timber >= u.next!.costTimber;
          return (
            <div key={u.id} className="flex items-center justify-between gap-2 rounded-xl border border-foreground/10 px-2 py-1.5" data-testid={`upgrade-row-${u.id}`}>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold">{u.name} <span className="text-muted-foreground">· Lv. {u.current}</span></p>
                <p className="text-[9px] text-muted-foreground">
                  {u.next
                    ? <>{u.currentName} → {u.next.def.name} · {u.next.costCoins} coins + {u.next.costTimber} timber</>
                    : <>{u.currentName} · Max level</>}
                </p>
              </div>
              <button
                type="button"
                disabled={!canBuy}
                data-testid={`upgrade-building-${u.id}`}
                aria-label={u.next ? `Upgrade ${u.name} to Lv. ${u.next.level}` : `${u.name} max level`}
                onClick={() => {
                  if (!canBuy || !u.next) return;
                  if (spendFocusCoins(u.next.costCoins)) {
                    spendTimber(u.next.costTimber);
                    setBuildingLevel(u.id, u.next.level);
                    haptics.block();
                    clickTone('success');
                  }
                }}
                className="min-h-11 shrink-0 rounded-full border border-foreground/12 px-3 text-[10px] font-bold disabled:opacity-40"
              >
                {u.next ? `Upgrade · Lv.${u.next.level}` : 'Max'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
