'use client';

// ─── Sanctuary layout store ───────────────────────────────────────────────────
// Device-local build state: bought shrine size tiers, unlocked land terraces
// and placed decorations. Kept in its own persisted Zustand store (never in the
// cloud snapshot), so it contains no personal data and cannot affect sync.

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import type { DecorationPlacement, DecorationType, TerraceId } from '@/lib/nexus/sanctuary-expansion';

export interface SanctuaryState {
  /** Purchased size tier per shrine (max with the study-tier at render time). */
  purchasedTiers: Partial<Record<BuildingId, number>>;
  unlockedTerraces: TerraceId[];
  decorations: DecorationPlacement[];
  /** Spirit Timber already spent on plots and shrine sizes. */
  spentTimber: number;
  setShrineTier: (id: BuildingId, tier: number) => void;
  unlockTerrace: (id: TerraceId) => void;
  spendTimber: (amount: number) => void;
  addDecoration: (type: DecorationType, x: number, z: number, rotation: 0 | 1 | 2 | 3) => string;
  /** Move an existing placement to a new cell (keeps its id, type and count). */
  moveDecoration: (id: string, x: number, z: number, rotation?: 0 | 1 | 2 | 3) => void;
  removeDecoration: (id: string) => void;
  clearDecorations: () => void;
  resetLayout: () => void;
}

export const DEFAULT_TERRACES: TerraceId[] = ['courtyard'];

export const useSanctuary = create<SanctuaryState>()(
  persist(
    (set) => ({
      purchasedTiers: {},
      unlockedTerraces: DEFAULT_TERRACES,
      decorations: [],
      spentTimber: 0,
      setShrineTier: (id, tier) =>
        set((s) => {
          const current = s.purchasedTiers[id] ?? 1;
          if (tier <= current) return s;
          return { purchasedTiers: { ...s.purchasedTiers, [id]: tier } };
        }),
      unlockTerrace: (id) =>
        set((s) => (s.unlockedTerraces.includes(id) ? s : { unlockedTerraces: [...s.unlockedTerraces, id] })),
      spendTimber: (amount) =>
        set((s) => (Number.isFinite(amount) && amount > 0
          ? { spentTimber: s.spentTimber + Math.floor(amount) }
          : s)),
      addDecoration: (type, x, z, rotation) => {
        const id = `deco-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        set((s) => ({ decorations: [...s.decorations, { id, type, x: Math.round(x), z: Math.round(z), rotation }] }));
        return id;
      },
      moveDecoration: (id, x, z, rotation) =>
        set((s) => {
          const i = s.decorations.findIndex((d) => d.id === id);
          if (i < 0) return s;
          const cur = s.decorations[i]!;
          const next: DecorationPlacement = {
            ...cur,
            x: Math.round(x),
            z: Math.round(z),
            rotation: rotation ?? cur.rotation,
          };
          const decorations = s.decorations.slice();
          decorations[i] = next;
          return { decorations };
        }),
      removeDecoration: (id) =>
        set((s) => ({ decorations: s.decorations.filter((d) => d.id !== id) })),
      clearDecorations: () => set({ decorations: [] }),
      // Safety valve: clears placed objects only. Bought sizes and land stay.
      resetLayout: () => set({ decorations: [] }),
    }),
    {
      name: 'nexusos-sanctuary-v1',
      storage: createJSONStorage(() => localStorage),
      version: 1,
      partialize: (s) => ({
        purchasedTiers: s.purchasedTiers,
        unlockedTerraces: s.unlockedTerraces,
        decorations: s.decorations,
        spentTimber: s.spentTimber,
      }),
    },
  ),
);
