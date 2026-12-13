import { describe, expect, test } from 'bun:test';
import {
  CHARACTERS, HAIR_COLORS, HAIRSTYLES, OUTFITS, ACCESSORIES, WARDROBE_ITEMS,
  DEFAULT_AVATAR, sanitizeAvatarConfig, wardrobePrice, starterOutfitFor,
  sessionClaimKey, cycleClaimKey, streakClaimKey, cycleBonusAmount, economyFlags,
  emptyWardrobe, withWardrobeDefaults, bundledSkinPrice,
} from '../wardrobe-catalog';
import { BUNDLED_SKINS, BUNDLED_SKIN_IDS } from '../bundled-skins.generated';
import { deriveCampusState, campusMilestoneKeys, STAGE_NAMES } from '../campus-evolution';
import { emptyEasterEggs } from '../easter-eggs';
import type { NexusData, StudySession, WardrobeState } from '../types';

/** A minimal blank campus (the seed ships demo data with real focus hours). */
const blank = (over: Partial<NexusData> = {}): NexusData => ({
  sessions: [],
  dailyLogs: {},
  tasks: [],
  habits: [],
  habitRecords: {},
  easterEggs: emptyEasterEggs(),
  wardrobe: emptyWardrobe(),
  ...over,
} as NexusData);

const sessionOf = (minutes: number): StudySession => ({
  id: `sess-${minutes}`,
  date: '2026-12-13',
  startTime: '10:00',
  endTime: '11:00',
  subjectId: 'sub-1',
  category: 'college',
  durationMin: minutes,
  concentration: 4,
  energy: 4,
  tags: [],
  notes: '',
  createdAt: new Date().toISOString(),
});

// ─── Catalog integrity ─────────────────────────────────────────────────────────

describe('wardrobe catalog', () => {
  test('every catalog id is unique across categories', () => {
    const ids = WARDROBE_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('free defaults are price 0 and part of the catalog', () => {
    expect(wardrobePrice('starter')).toBe(0);
    expect(wardrobePrice('academy')).toBe(0);
    expect(wardrobePrice('spiky')).toBe(0);
    expect(wardrobePrice('midnight')).toBe(0);
    expect(wardrobePrice('none')).toBe(0);
    expect(wardrobePrice('does-not-exist')).toBeNull();
  });

  test('the spec roster is complete', () => {
    expect(CHARACTERS.length).toBe(6); // starter, scholar, nightowl, wanderer, mecha, starlight
    expect(OUTFITS.length).toBe(6); // academy, hoodie, festival, techwear, varsity, robe
    expect(HAIRSTYLES.length).toBe(6); // spiky, twintails, bob, ponytail, wavy, fluffy
    expect(HAIR_COLORS.length).toBe(8); // midnight, sakura, silver, sky, auburn, emerald, gold, lavender
    expect(ACCESSORIES.length).toBe(6); // none, glasses, headphones, lantern, foxears, scarf
  });

  test('sanitize clamps unknown ids onto safe defaults', () => {
    const cleaned = sanitizeAvatarConfig({
      character: 'hacker' as never,
      outfit: 'invisibility-cloak' as never,
      hair: 42 as never,
      hairColor: undefined,
      accessory: 'jetpack' as never,
    });
    expect(cleaned).toEqual(DEFAULT_AVATAR);
    // Known ids survive.
    expect(sanitizeAvatarConfig({ character: 'mecha' }).character).toBe('mecha');
  });

  test('every persona gets a valid starter outfit from the catalog', () => {
    const personas = ['school', 'competitive', 'college', 'postgraduate', 'professional', 'independent', 'generic'] as const;
    personas.forEach((p) => {
      const outfit = starterOutfitFor(p);
      expect(OUTFITS.some((o) => o.id === outfit)).toBe(true);
    });
  });
});

// ─── Idempotent economy ────────────────────────────────────────────────────────

describe('focus-coin economy', () => {
  test('claim keys are deterministic and distinct', () => {
    expect(sessionClaimKey('abc')).toBe('s:abc');
    expect(sessionClaimKey('abc')).toBe(sessionClaimKey('abc'));
    expect(cycleClaimKey(1234)).toBe('p:1234');
    expect(streakClaimKey(30)).toBe('st:30');
    expect(new Set([sessionClaimKey('x'), cycleClaimKey(1), streakClaimKey(1)]).size).toBe(3);
  });

  test('cycle bonus doubles only while group focus is active', () => {
    economyFlags.groupFocus = false;
    expect(cycleBonusAmount()).toBe(25);
    economyFlags.groupFocus = true;
    expect(cycleBonusAmount()).toBe(50);
    economyFlags.groupFocus = false; // never leave the flag dirty for other tests
  });
});

// ─── Wardrobe state healing ────────────────────────────────────────────────────

describe('wardrobe state defaults', () => {
  test('empty wardrobe is safe and zeroed', () => {
    const w = emptyWardrobe();
    expect(w.coins).toBe(0);
    expect(w.lifetimeEarned).toBe(0);
    expect(w.owned).toEqual([]);
    expect(w.equipped).toEqual(DEFAULT_AVATAR);
    expect(w.claimed).toEqual([]);
  });

  test('partial/legacy wardrobes heal without losing coins', () => {
    const healed = withWardrobeDefaults({ coins: 420, lifetimeEarned: 900, owned: ['hoodie'], claimed: ['s:1'] });
    expect(healed.coins).toBe(420);
    expect(healed.owned).toEqual(['hoodie']);
    expect(healed.claimed).toEqual(['s:1']);
    expect(healed.equipped).toEqual(DEFAULT_AVATAR);
    expect(withWardrobeDefaults(undefined).coins).toBe(0);
    expect(withWardrobeDefaults({ coins: -5, owned: 'nope' as never }).coins).toBe(0);
  });
});

// ─── Living-campus evolution (v2) ──────────────────────────────────────────────

describe('campus evolution v2', () => {
  test('every building carries the four architectural stage names', () => {
    const campus = deriveCampusState(blank());
    Object.values(campus.buildings).forEach((b) => {
      expect(STAGE_NAMES[b.tier]).toBe(b.stageName);
    });
  });

  test('a fresh campus is a Stage-1 building site', () => {
    const campus = deriveCampusState(blank());
    expect(campus.buildings.tower.tier).toBe(1);
    expect(campus.buildings.tower.stageName).toBe('Timber Foundation & Scaffolding');
  });

  test('expansions unlock at the 5h/15h/30h focus thresholds', () => {
    const campus = deriveCampusState(blank());
    expect(campus.expansions.map((e) => [e.id, e.atHours, e.unlocked])).toEqual([
      ['sakura', 5, false],
      ['skybridge', 15, false],
      ['amphitheater', 30, false],
    ]);

    const hours = (n: number): NexusData => blank({ sessions: [sessionOf(n * 60)] });
    expect(deriveCampusState(hours(6)).expansions[0].unlocked).toBeTrue();
    expect(deriveCampusState(hours(6)).expansions[1].unlocked).toBeFalse();
    expect(deriveCampusState(hours(16)).expansions[1].unlocked).toBeTrue();
    expect(deriveCampusState(hours(31)).expansions[2].unlocked).toBeTrue();
  });

  test('the boutique tiers up with owned wardrobe items', () => {
    const withItems = (n: number): NexusData => blank({
      wardrobe: { ...emptyWardrobe(), owned: Array.from({ length: n }, (_, i) => `item-${i}`) },
    });
    expect(deriveCampusState(withItems(0)).buildings.boutique.tier).toBe(1);
    expect(deriveCampusState(withItems(3)).buildings.boutique.tier).toBe(2);
    expect(deriveCampusState(withItems(12)).buildings.boutique.tier).toBe(4);
    // A missing wardrobe field (older snapshot) stays tier 1.
    expect(deriveCampusState(blank({ wardrobe: undefined as unknown as WardrobeState })).buildings.boutique.tier).toBe(1);
  });

  test('milestone keys fire once per stage and expansion', () => {
    const doneTask = (id: string) => ({ id, title: `t-${id}`, description: '', status: 'done' as const, priority: 'normal' as const, area: 'college' as const, dueDate: null, startDate: null, estimatedHours: null, actualHours: null, subtasks: [], recurrence: 'none' as const, tags: [], createdAt: '', completedAt: '2026-12-13' });
    const rich = deriveCampusState(blank({
      sessions: [sessionOf(45 * 60)],
      tasks: [doneTask('t1'), doneTask('t2'), doneTask('t3'), doneTask('t4')],
      wardrobe: { ...emptyWardrobe(), owned: ['a', 'b', 'c'] },
    }));
    const keys = campusMilestoneKeys(rich);
    expect(keys).toContain('b:tower:2');
    expect(keys).toContain('b:workshop:2');
    expect(keys).toContain('b:boutique:2');
    expect(keys).toContain('x:sakura');
    expect(keys).toContain('x:skybridge');
    expect(keys).toContain('x:amphitheater');
    // A tier-3 building contributes keys for BOTH stage 2 and 3 (each fires once).
    expect(keys).toContain('b:sanctum:2');
    expect(keys).toContain('b:sanctum:3');
    // A fresh campus has no milestones to celebrate.
    expect(campusMilestoneKeys(deriveCampusState(blank()))).toEqual([]);
  });
});

// ─── Bedrock .mcpack skins ─────────────────────────────────────────────────────

describe('bundled skin catalog', () => {
  test('every bundled skin id is unique with valid metadata', () => {
    const ids = BUNDLED_SKINS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(0);
    for (const skin of BUNDLED_SKINS) {
      expect(skin.textureUrl.startsWith('/skins/')).toBeTrue();
      expect(['classic', 'slim']).toContain(skin.armModel);
      expect(['64x64', '64x32', '128x128', '128x64']).toContain(skin.resolution);
      expect(skin.unlockCostCoins).toBeGreaterThanOrEqual(0);
      expect(['common', 'rare', 'epic']).toContain(skin.rarity);
      expect(BUNDLED_SKIN_IDS.has(skin.id)).toBeTrue();
    }
  });

  test('skin prices resolve only for bundled ids', () => {
    const first = BUNDLED_SKINS[0]!;
    expect(bundledSkinPrice(first.id)).toBe(first.unlockCostCoins);
    expect(bundledSkinPrice('does-not-exist')).toBeNull();
  });

  test('a fresh wardrobe has no skin equipped and none unlocked', () => {
    const w = emptyWardrobe();
    expect(w.skinId).toBeNull();
    expect(w.ownedSkins).toEqual([]);
  });

  test('withWardrobeDefaults heals partial and hostile skin state', () => {
    // Bundled id survives.
    const bundled = BUNDLED_SKINS[0]!.id;
    expect(withWardrobeDefaults({ ...emptyWardrobe(), skinId: bundled }).skinId).toBe(bundled);
    // Device-local custom imports survive as opaque ids.
    expect(withWardrobeDefaults({ ...emptyWardrobe(), skinId: 'custom:cute-abc12345' }).skinId).toBe('custom:cute-abc12345');
    // Garbage ids are dropped back to the procedural avatar.
    expect(withWardrobeDefaults({ ...emptyWardrobe(), skinId: 42 as unknown as string }).skinId).toBeNull();
    expect(withWardrobeDefaults({ ...emptyWardrobe(), skinId: 'not-a-skin' }).skinId).toBeNull();
    // ownedSkins keeps only real bundled ids.
    const healed = withWardrobeDefaults({
      ...emptyWardrobe(),
      ownedSkins: [bundled, 'custom:never-synced', 'junk', 7 as unknown as string],
    });
    expect(healed.ownedSkins).toEqual([bundled]);
    // Older snapshots (pre-skins) heal to the defaults.
    const legacy = withWardrobeDefaults({ coins: 30, owned: ['hoodie'] });
    expect(legacy.skinId).toBeNull();
    expect(legacy.ownedSkins).toEqual([]);
    expect(legacy.coins).toBe(30);
    expect(legacy.owned).toEqual(['hoodie']);
  });
});
