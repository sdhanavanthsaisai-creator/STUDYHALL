// ─── Wardrobe catalog & Focus-Coin economy ────────────────────────────────────
// Pure data + pure math, no React and no Three.js: the catalog the Study
// Boutique sells from, the idempotent claim keys that mint Focus Coins from
// REAL study time (1 focused minute = 1 coin, +25 per completed Pomodoro
// cycle, +50 per streak milestone), and the multiplayer group-focus flag that
// doubles the cycle bonus while two or more members focus together.
//
// Coins are earned ONLY by studying — there is no purchase path, no pay-to-win
// and no other faucet. Every grant carries a deterministic claim key, so a
// reload, a second tab, a cloud restore or a re-import can never mint twice.

import type { UserPersona } from './onboarding/types';
import type { WardrobeState } from './types';
import { BUNDLED_SKINS } from './bundled-skins.generated';

// ─── Cosmetic id unions (stable wire ids — presence uses these verbatim) ─────

export type CharacterId = 'starter' | 'scholar' | 'nightowl' | 'wanderer' | 'mecha' | 'starlight';
export type OutfitId = 'academy' | 'hoodie' | 'festival' | 'techwear' | 'varsity' | 'robe';
export type HairId = 'spiky' | 'twintails' | 'bob' | 'ponytail' | 'wavy' | 'fluffy';
export type HairColorId = 'midnight' | 'sakura' | 'silver' | 'sky' | 'auburn' | 'emerald' | 'gold' | 'lavender';
export type AccessoryId = 'none' | 'glasses' | 'headphones' | 'lantern' | 'foxears' | 'scarf';

/** Everything an avatar renderer needs — also the exact presence payload. */
export interface AvatarConfig {
  character: CharacterId;
  outfit: OutfitId;
  hair: HairId;
  hairColor: HairColorId;
  accessory: AccessoryId;
}

// ─── The catalog ──────────────────────────────────────────────────────────────

export interface CharacterDef {
  id: CharacterId;
  name: string;
  blurb: string;
  price: number;
  skin: string;
  eyeColor: string;
  /** Backpack / rim-light accent used across the rig. */
  accent: string;
  /** Tiny extra drawn on the face canvas (cheek star, eyeshadow…). */
  faceMark: 'none' | 'star' | 'shadow' | 'visor';
}

export const CHARACTERS: CharacterDef[] = [
  { id: 'starter',   name: 'Starter Student',     blurb: 'Fresh uniform, fresh notebook, unlimited potential.', price: 0,    skin: '#f2c9a4', eyeColor: '#4d7dd6', accent: '#7fc4ff', faceMark: 'none' },
  { id: 'scholar',   name: 'Academy Scholar',     blurb: 'Top of the class, ink always on the fingers.',       price: 600,  skin: '#ecc5a0', eyeColor: '#3f6ab3', accent: '#e8c35a', faceMark: 'none' },
  { id: 'nightowl',  name: 'Cyber Night-Owl',     blurb: 'Runs best after midnight, neon in the veins.',       price: 900,  skin: '#e8bd97', eyeColor: '#ffb347', accent: '#22d3ee', faceMark: 'shadow' },
  { id: 'wanderer',  name: 'Lo-Fi Wanderer',      blurb: 'Sakura petals in the hair, calm in the step.',       price: 800,  skin: '#f4cfab', eyeColor: '#8fbf6a', accent: '#ff9ecb', faceMark: 'none' },
  { id: 'mecha',     name: 'Robotics Prodigy',    blurb: 'Half student, half mech — visor included.',          price: 1400, skin: '#e9eef2', eyeColor: '#9adfe8', accent: '#b87347', faceMark: 'visor' },
  { id: 'starlight', name: 'Starlight Mage',      blurb: 'Casts concentration like a constellation.',          price: 2000, skin: '#f2c9a4', eyeColor: '#c9a2ff', accent: '#ffe9b0', faceMark: 'star' },
];

export interface OutfitDef {
  id: OutfitId;
  name: string;
  blurb: string;
  price: number;
  top: string;
  bottom: string;
  trim: string;
  /** 0 = trousers, 1 = skirt, 2 = long robe. */
  cut: 0 | 1 | 2;
  /** Oversized silhouette (hoodie puffs the torso out slightly). */
  wide?: boolean;
}

export const OUTFITS: OutfitDef[] = [
  { id: 'academy',  name: 'Classic Academy Blazer', blurb: 'The uniform that means business.',   price: 0,   top: '#2e3b52', bottom: '#3c414b', trim: '#e8c35a', cut: 0 },
  { id: 'hoodie',   name: 'Cozy Oversized Hoodie',  blurb: 'Pocket-warm focus, zero dress code.', price: 150, top: '#c96f4a', bottom: '#4a4f58', trim: '#f4e6d8', cut: 0, wide: true },
  { id: 'festival', name: 'Festival Haori & Kimono', blurb: 'Lantern-night energy, every session.', price: 400, top: '#b3503f', bottom: '#2c2a3a', trim: '#ffe9b0', cut: 2 },
  { id: 'techwear', name: 'Streetwear Tech Jacket', blurb: 'Reflective seams for deep-work hours.', price: 350, top: '#24262e', bottom: '#33363f', trim: '#22d3ee', cut: 0, wide: true },
  { id: 'varsity',  name: 'Varsity Cardigan',       blurb: 'Campus legend, wool-lined.',          price: 300, top: '#e9dfc8', bottom: '#3c414b', trim: '#b3503f', cut: 1 },
  { id: 'robe',     name: 'Royal Crystal Robe',     blurb: 'Woven from your longest streak.',     price: 600, top: '#3a2f6b', bottom: '#241f42', trim: '#ffe9b0', cut: 2 },
];

export interface HairDef { id: HairId; name: string; blurb: string; price: number }

export const HAIRSTYLES: HairDef[] = [
  { id: 'spiky',     name: 'Spiky Hero Hair', blurb: 'Wakes up ready to defend a thesis.', price: 0 },
  { id: 'twintails', name: 'Twin-Tails',      blurb: 'Two ribbons, double discipline.',    price: 160 },
  { id: 'bob',       name: 'Bob Cut',         blurb: 'Sharp, neat, aerodynamic.',          price: 120 },
  { id: 'ponytail',  name: 'High Ponytail',   blurb: 'Tied back = locked in.',             price: 100 },
  { id: 'wavy',      name: 'Wavy Messy Hair', blurb: 'Effortlessly top-percentile.',       price: 140 },
  { id: 'fluffy',    name: 'Fluffy Cloud',    blurb: 'Soft outside, steel inside.',         price: 180 },
];

export interface HairColorDef { id: HairColorId; name: string; hex: string; price: number }

export const HAIR_COLORS: HairColorDef[] = [
  { id: 'midnight', name: 'Midnight Black', hex: '#2b2320', price: 0 },
  { id: 'sakura',   name: 'Sakura Pink',    hex: '#f2a2c4', price: 0 },
  { id: 'silver',   name: 'Silver-White',   hex: '#d9dde3', price: 80 },
  { id: 'sky',      name: 'Sky Blue',       hex: '#7fb8e8', price: 90 },
  { id: 'auburn',   name: 'Auburn',         hex: '#8a4b2d', price: 80 },
  { id: 'emerald',  name: 'Emerald',        hex: '#3f9f6f', price: 110 },
  { id: 'gold',     name: 'Gold',           hex: '#e8c35a', price: 140 },
  { id: 'lavender', name: 'Lavender',       hex: '#b49ae0', price: 120 },
];

export interface AccessoryDef { id: AccessoryId; name: string; blurb: string; price: number }

export const ACCESSORIES: AccessoryDef[] = [
  { id: 'none',        name: 'No Accessory',      blurb: 'Clean silhouette.',            price: 0 },
  { id: 'glasses',     name: 'Round Glasses',     blurb: '+10 reading comprehension.',   price: 100 },
  { id: 'headphones',  name: 'Focus Headphones',  blurb: 'The world can wait.',          price: 180 },
  { id: 'lantern',     name: 'Book Familiar',     blurb: 'A tiny lantern that follows.', price: 220 },
  { id: 'foxears',     name: 'Fox Ears',          blurb: 'Hear the syllabus rustling.',  price: 260 },
  { id: 'scarf',       name: 'Woven Scarf',       blurb: 'Warm through every all-nighter.', price: 120 },
];

// ─── Lookup helpers (used by the shop, the renderer and the presence guard) ──

export type WardrobeCategory = 'character' | 'outfit' | 'hair' | 'hairColor' | 'accessory';

export interface WardrobeItem {
  id: string;
  category: WardrobeCategory;
  name: string;
  blurb: string;
  price: number;
}

/** Flat, ordered catalog for the boutique grid. */
export const WARDROBE_ITEMS: WardrobeItem[] = [
  ...CHARACTERS.map((c): WardrobeItem => ({ id: c.id, category: 'character', name: c.name, blurb: c.blurb, price: c.price })),
  ...OUTFITS.map((o): WardrobeItem => ({ id: o.id, category: 'outfit', name: o.name, blurb: o.blurb, price: o.price })),
  ...HAIRSTYLES.map((h): WardrobeItem => ({ id: h.id, category: 'hair', name: h.name, blurb: h.blurb, price: h.price })),
  ...HAIR_COLORS.map((h): WardrobeItem => ({ id: h.id, category: 'hairColor', name: h.name, blurb: `${h.name} hair.`, price: h.price })),
  ...ACCESSORIES.map((a): WardrobeItem => ({ id: a.id, category: 'accessory', name: a.name, blurb: a.blurb, price: a.price })),
];

const PRICE_BY_ID = new Map(WARDROBE_ITEMS.map((i) => [i.id, i.price]));
const KNOWN_IDS = new Set(WARDROBE_ITEMS.map((i) => i.id));

export function wardrobePrice(id: string): number | null {
  return PRICE_BY_ID.get(id) ?? null;
}

export function isWardrobeId(id: string): boolean {
  return KNOWN_IDS.has(id);
}

// ─── Config resolution (defaults + sanitizing untrusted presence data) ───────

export const DEFAULT_AVATAR: AvatarConfig = {
  character: 'starter', outfit: 'academy', hair: 'spiky', hairColor: 'midnight', accessory: 'none',
};

const CHARACTER_IDS = new Set(CHARACTERS.map((c) => c.id));
const OUTFIT_IDS = new Set(OUTFITS.map((o) => o.id));
const HAIR_IDS = new Set(HAIRSTYLES.map((h) => h.id));
const HAIR_COLOR_IDS = new Set(HAIR_COLORS.map((h) => h.id));
const ACCESSORY_IDS = new Set(ACCESSORIES.map((a) => a.id));

/** Clamp anything (stored state, remote presence) onto a valid config. */
export function sanitizeAvatarConfig(raw: Partial<AvatarConfig> | null | undefined): AvatarConfig {
  return {
    character: CHARACTER_IDS.has(raw?.character as CharacterId) ? raw!.character as CharacterId : DEFAULT_AVATAR.character,
    outfit: OUTFIT_IDS.has(raw?.outfit as OutfitId) ? raw!.outfit as OutfitId : DEFAULT_AVATAR.outfit,
    hair: HAIR_IDS.has(raw?.hair as HairId) ? raw!.hair as HairId : DEFAULT_AVATAR.hair,
    hairColor: HAIR_COLOR_IDS.has(raw?.hairColor as HairColorId) ? raw!.hairColor as HairColorId : DEFAULT_AVATAR.hairColor,
    accessory: ACCESSORY_IDS.has(raw?.accessory as AccessoryId) ? raw!.accessory as AccessoryId : DEFAULT_AVATAR.accessory,
  };
}

/** Resolve an equipped wardrobe (or anything) into a renderable config. */
export const resolveAvatarConfig = sanitizeAvatarConfig;

/** Persona-adaptive starter look (Adaptive Campus): the first free outfit. */
export function starterOutfitFor(persona: UserPersona | 'generic'): OutfitId {
  switch (persona) {
    case 'school': return 'hoodie';
    case 'competitive': return 'academy';
    case 'college': return 'varsity';
    case 'postgraduate': return 'academy';
    case 'professional': return 'techwear';
    case 'independent': return 'festival';
    default: return 'academy';
  }
}

// ─── Focus-Coin economy ───────────────────────────────────────────────────────

export const COIN_PER_FOCUS_MINUTE = 1;
export const CYCLE_BONUS = 25;
export const STREAK_BONUS = 50;
/** Mirrors STREAK_MILESTONES in constants.ts (kept local to avoid an import cycle). */
export const STREAK_BONUS_AT = [7, 14, 30, 50, 100, 200];

/** Runtime multiplayer flag: ≥2 room members focusing together → double cycle bonus. */
export const economyFlags = { groupFocus: false };

export function cycleBonusAmount(): number {
  return economyFlags.groupFocus ? CYCLE_BONUS * 2 : CYCLE_BONUS;
}

// Deterministic claim keys — the idempotent ledger's backbone.
export const sessionClaimKey = (sessionId: string): string => `s:${sessionId}`;
export const cycleClaimKey = (phaseStartedAt: number): string => `p:${phaseStartedAt}`;
export const streakClaimKey = (milestoneDays: number): string => `st:${milestoneDays}`;

// ─── Bundled .mcpack skin pricing (catalog data from the importer) ───────────

const SKIN_PRICE_BY_ID = new Map(BUNDLED_SKINS.map((s) => [s.id, s.unlockCostCoins]));

/** First free bundled skin — the fallback avatar when none is equipped. */
export function defaultSkinId(): string | null {
  const free = BUNDLED_SKINS.find((s) => s.unlockCostCoins === 0) ?? BUNDLED_SKINS[0];
  return free?.id ?? null;
}

/** Focus-Coin price of a bundled skin (null = not a bundled skin id). */
export function bundledSkinPrice(id: string): number | null {
  return SKIN_PRICE_BY_ID.get(id) ?? null;
}

// ─── Wardrobe state defaults & healing ───────────────────────────────────────
// (Type-only import of WardrobeState keeps this module cycle-free at runtime,
// so both the store and the seed can depend on it.)

export function emptyWardrobe(): WardrobeState {
  return {
    coins: 0,
    lifetimeEarned: 0,
    owned: [],
    equipped: { ...DEFAULT_AVATAR },
    claimed: [],
    personaStyled: false,
    skinId: null,
    ownedSkins: [],
  };
}

/** Heal a possibly-partial wardrobe (old snapshots, cloud payloads, imports). */
export function withWardrobeDefaults(raw: unknown): WardrobeState {
  const base = emptyWardrobe();
  if (!raw || typeof raw !== 'object') return base;
  const w = raw as Partial<WardrobeState>;
  const skinId = typeof w.skinId === 'string' && w.skinId.length > 0
    && (SKIN_PRICE_BY_ID.has(w.skinId) || w.skinId.startsWith('custom:'))
    ? w.skinId
    : null;
  return {
    coins: Number.isFinite(w.coins) ? Math.max(0, Math.floor(w.coins as number)) : 0,
    lifetimeEarned: Number.isFinite(w.lifetimeEarned) ? Math.max(0, Math.floor(w.lifetimeEarned as number)) : 0,
    owned: Array.isArray(w.owned) ? w.owned.filter((id): id is string => typeof id === 'string') : [],
    equipped: sanitizeAvatarConfig(w.equipped),
    claimed: Array.isArray(w.claimed) ? w.claimed.filter((k): k is string => typeof k === 'string') : [],
    personaStyled: Boolean(w.personaStyled),
    skinId,
    ownedSkins: Array.isArray(w.ownedSkins)
      ? w.ownedSkins.filter((id): id is string => typeof id === 'string' && SKIN_PRICE_BY_ID.has(id))
      : [],
  };
}
