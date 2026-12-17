'use client';

// ─── Style Boutique — the Focus-Coin wardrobe shop ─────────────────────────────
// Spend Focus Coins earned purely from real study time on anime characters,
// outfits, hairstyles, hair colors, accessories — and real Minecraft Bedrock
// .mcpack skins. Left: a live rotating 3D preview (instant — procedural avatar
// or UV-mapped Bedrock skin rig). Right: the catalog with Equip / Unlock
// buttons and the coin balance in tabular-nums. The "My Imports" tab parses
// .mcpack / .png files entirely in the browser and stores them on this device
// only. The turntable stops when motion is calm, off, or reduce3d is on
// (still fully usable).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Coins, Lock, PackageOpen, Shirt, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { clickTone } from '@/lib/nexus/feedback';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import {
  WARDROBE_ITEMS, sanitizeAvatarConfig, type AvatarConfig, type WardrobeCategory,
} from '@/lib/nexus/wardrobe-catalog';
import { BUNDLED_SKINS, type BundledSkinEntry } from '@/lib/nexus/bundled-skins.generated';
import {
  importSkinFiles, listCustomSkins, deleteCustomSkin, setCustomSkinArmModel,
  getCustomSkinSource, skinFaceDataUrl, type CustomSkinRecord,
} from '@/lib/nexus/mcpack-parser';
import {
  resolveAvatarSkin, CUSTOM_SKIN_UPDATED_EVENT,
  type AvatarSkin,
} from '@/lib/nexus/skin-catalog';
import { CharacterAvatar } from './BedrockSkinAvatar';

type ShopTab = WardrobeCategory | 'skins' | 'mySkins';

const CATEGORY_LABELS: { id: ShopTab; label: string }[] = [
  { id: 'skins', label: 'Skins' },
  { id: 'character', label: 'Characters' },
  { id: 'outfit', label: 'Outfits' },
  { id: 'hair', label: 'Hairstyles' },
  { id: 'hairColor', label: 'Colors' },
  { id: 'accessory', label: 'Accessories' },
  { id: 'mySkins', label: 'My Imports' },
];

/** Which config slot does an item of this category occupy? */
function applyToConfig(base: AvatarConfig, category: WardrobeCategory, itemId: string): AvatarConfig {
  switch (category) {
    case 'character': return { ...base, character: itemId as AvatarConfig['character'] };
    case 'outfit': return { ...base, outfit: itemId as AvatarConfig['outfit'] };
    case 'hair': return { ...base, hair: itemId as AvatarConfig['hair'] };
    case 'hairColor': return { ...base, hairColor: itemId as AvatarConfig['hairColor'] };
    case 'accessory': return { ...base, accessory: itemId as AvatarConfig['accessory'] };
    default: return base;
  }
}

function isEquipped(equipped: AvatarConfig, category: WardrobeCategory, itemId: string): boolean {
  switch (category) {
    case 'character': return equipped.character === itemId;
    case 'outfit': return equipped.outfit === itemId;
    case 'hair': return equipped.hair === itemId;
    case 'hairColor': return equipped.hairColor === itemId;
    case 'accessory': return equipped.accessory === itemId;
    default: return false;
  }
}

// ─── 3D preview ────────────────────────────────────────────────────────────────

/** Aim the static preview camera so the whole character (head included) frames. */
function PreviewAim() {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.lookAt(0, 0.05, 0);
  }, [camera]);
  return null;
}

function Turntable({ config, skin, spin, pose }: { config: AvatarConfig; skin: AvatarSkin | null; spin: boolean; pose: 'idle' | 'studying' }) {
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (group.current && spin) group.current.rotation.y += dt * 0.55;
  });
  return (
    <group position={[0, -0.85, 0]}>
      <group ref={group}>
        <CharacterAvatar config={config} skin={skin} pose={pose} />
      </group>
      {/* boutique platform */}
      <mesh position={[0, 0.045, 0]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.95, 32]} />
        <meshBasicMaterial color="#2c2f36" transparent opacity={0.55} />
      </mesh>
      <mesh position={[0, 0.05, 0]} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.86, 0.95, 32]} />
        <meshBasicMaterial color="#ffe9b0" transparent opacity={0.5} />
      </mesh>
    </group>
  );
}

// ─── Skin thumbnails (head-shot crop, nearest-neighbour) ──────────────────────

function SkinThumb({ url, resolution, alt }: { url: string; resolution: BundledSkinEntry['resolution']; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    skinFaceDataUrl(url, resolution)
      .then((dataUrl) => { if (alive) setSrc(dataUrl); })
      .catch(() => { if (alive) setSrc(null); });
    return () => { alive = false; };
  }, [url, resolution]);
  if (!src) {
    return <div className="h-12 w-12 shrink-0 animate-pulse rounded-lg bg-foreground/10" aria-hidden="true" />;
  }
  // Intentional <img>: a tiny local data-URL crop, never a remote image.
  return <img src={src} alt={alt} className="h-12 w-12 shrink-0 rounded-lg border border-foreground/15" style={{ imageRendering: 'pixelated' }} />;
}

/** Tiny procedural-avatar badge for the "Original Avatar" card. */
function ProceduralThumb() {
  return (
    <svg viewBox="0 0 24 24" className="h-12 w-12 shrink-0 rounded-lg border border-foreground/15 bg-foreground/5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#f2c9a4" />
      <ellipse cx="9" cy="11" rx="1.4" ry="2" fill="#2b2320" />
      <ellipse cx="15" cy="11" rx="1.4" ry="2" fill="#2b2320" />
      <path d="M9.5 15.5q2.5 2 5 0" stroke="#2b2320" strokeWidth="1.1" fill="none" strokeLinecap="round" />
      <path d="M4 9q3-5 8-4 5-1 8 4-1-6-8-6T4 9" fill="#2b2320" />
    </svg>
  );
}

// ─── The modal ────────────────────────────────────────────────────────────────

export default function WardrobeShopModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const coins = useNexus((s) => s.wardrobe.coins);
  const owned = useNexus((s) => s.wardrobe.owned);
  const equipped = useNexus((s) => s.wardrobe.equipped);
  const skinId = useNexus((s) => s.wardrobe.skinId);
  const ownedSkins = useNexus((s) => s.wardrobe.ownedSkins);
  const purchase = useNexus((s) => s.purchaseWardrobe);
  const equip = useNexus((s) => s.equipWardrobe);
  const purchaseSkin = useNexus((s) => s.purchaseSkin);
  const equipSkin = useNexus((s) => s.equipSkin);
  const motionLevel = useEffectiveMotion();
  const reduce3d = useNexus((s) => s.settings.reduce3d);

  const [category, setCategory] = useState<ShopTab>('skins');
  const [preview, setPreview] = useState<AvatarConfig>(() => sanitizeAvatarConfig(equipped));
  const [previewSkin, setPreviewSkin] = useState<AvatarSkin | null>(null);
  // The preview mirrors the live study state: a running focus session shows
  // the seated studying pose (with the glowing book) on the turntable.
  const pomoPhase = useIsland((s) => s.pomo.phase);
  const previewPose = pomoPhase === 'focus' ? 'studying' as const : 'idle' as const;

  const items = useMemo(() => WARDROBE_ITEMS.filter((i) => i.category === category), [category]);
  const spin = motionLevel === 'full' && !reduce3d;

  // Show whatever is currently worn when the boutique opens.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void resolveAvatarSkin(skinId).then((resolved) => { if (alive) setPreviewSkin(resolved); });
    return () => { alive = false; };
  }, [open, skinId]);

  const select = (itemId: string) => {
    const item = WARDROBE_ITEMS.find((i) => i.id === itemId);
    if (!item) return;
    setPreview((p) => sanitizeAvatarConfig(applyToConfig(p, item.category, item.id)));
  };

  const onCardAction = (itemId: string) => {
    const item = WARDROBE_ITEMS.find((i) => i.id === itemId);
    if (!item) return;
    const isOwned = item.price === 0 || owned.includes(itemId);
    if (isOwned) {
      equip({ [item.category]: item.id } as Partial<AvatarConfig>);
      setPreview((p) => sanitizeAvatarConfig(applyToConfig(p, item.category, item.id)));
      clickTone('glass');
      return;
    }
    const res = purchase(itemId);
    if (!res.ok) {
      toast.error('Not enough Focus Coins', { description: res.error });
      clickTone('wood');
      return;
    }
    toast.success(`${item.name} unlocked`, { description: 'Equip it any time — it is yours forever.' });
    clickTone('success');
    equip({ [item.category]: item.id } as Partial<AvatarConfig>);
    setPreview((p) => sanitizeAvatarConfig(applyToConfig(p, item.category, item.id)));
  };

  // ── Bundled skin cards ──
  const skinToAvatarSkin = (entry: BundledSkinEntry): AvatarSkin => ({
    textureUrl: entry.textureUrl, armModel: entry.armModel, resolution: entry.resolution,
  });

  const onSkinCardAction = (entry: BundledSkinEntry) => {
    const isOwned = entry.unlockCostCoins === 0 || ownedSkins.includes(entry.id);
    if (isOwned) {
      equipSkin(entry.id);
      setPreviewSkin(skinToAvatarSkin(entry));
      clickTone('glass');
      return;
    }
    const res = purchaseSkin(entry.id);
    if (!res.ok) {
      toast.error('Not enough Focus Coins', { description: res.error });
      clickTone('wood');
      return;
    }
    toast.success(`${entry.displayName} unlocked`, { description: 'Real .mcpack skin — equipped instantly in Game Mode.' });
    clickTone('success');
    equipSkin(entry.id);
    setPreviewSkin(skinToAvatarSkin(entry));
  };

  // ── Custom imports ──
  const [customSkins, setCustomSkins] = useState<CustomSkinRecord[]>([]);
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refreshCustom = useCallback(() => {
    void listCustomSkins().then(setCustomSkins).catch(() => setCustomSkins([]));
  }, []);

  useEffect(() => {
    if (open && category === 'mySkins') refreshCustom();
  }, [open, category, refreshCustom]);

  const handleFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setImporting(true);
    try {
      const { imported, errors } = await importSkinFiles(list);
      if (imported.length > 0) {
        toast.success(imported.length === 1 ? `${imported[0]!.name} imported` : `${imported.length} skins imported`, {
          description: 'Parsed in your browser and stored on this device only — never synced or uploaded.',
        });
        clickTone('success');
      }
      errors.forEach((message, i) => window.setTimeout(() => toast.error('Could not import', { description: message }), i * 350));
      refreshCustom();
    } finally {
      setImporting(false);
    }
  };

  const previewCustom = (record: CustomSkinRecord) => {
    void getCustomSkinSource(record.id).then((source) => {
      if (source) setPreviewSkin({ textureUrl: source.url, armModel: source.armModel, resolution: source.resolution });
    });
  };

  const onArmToggle = async (record: CustomSkinRecord, armModel: CustomSkinRecord['armModel']) => {
    if (record.armModel === armModel) return;
    await setCustomSkinArmModel(record.id, armModel);
    window.dispatchEvent(new CustomEvent(CUSTOM_SKIN_UPDATED_EVENT, { detail: record.id }));
    refreshCustom();
    if (skinId === record.id) {
      setPreviewSkin((p) => (p ? { ...p, armModel } : p));
    }
    clickTone('wood');
  };

  const onDeleteCustom = async (record: CustomSkinRecord) => {
    await deleteCustomSkin(record.id);
    if (skinId === record.id) equipSkin(null);
    if (previewSkin) setPreviewSkin(null);
    refreshCustom();
    toast.success(`${record.name} removed from this device`);
  };

  const switchTab = (tab: ShopTab) => {
    setCategory(tab);
    clickTone('wood');
    if (tab !== 'skins' && tab !== 'mySkins') setPreviewSkin(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Style Boutique"
        >
          <motion.div
            initial={motionLevel === 'off' ? false : { opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            className="glass-strong flex h-[min(38rem,calc(100dvh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-foreground/12 shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-foreground/10 px-5 py-3.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-foreground text-background">
                <Shirt className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-black tracking-tight">Style Boutique</h2>
                <p className="text-[11px] text-muted-foreground">Every coin here was earned by focusing — nothing else.</p>
              </div>
              <span className="glass-chip flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold" aria-label={`${coins} Focus Coins available`}>
                <Coins className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span className="font-mono tabular-nums">{coins.toLocaleString()}</span>
              </span>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onClose} aria-label="Close the boutique">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
              {/* 3D preview */}
              <div className="relative h-52 shrink-0 border-b border-foreground/10 sm:h-auto sm:w-[15rem] sm:border-b-0 sm:border-r">
                {/* frameloop is "always": the Canvas only exists while open or
                    during the brief fade-out — flipping to "never" on close
                    races R3F's unmount and throws a hooks-context error. */}
                <Canvas dpr={[1, 1.5]} camera={{ fov: 34, position: [2.3, 1.55, 3.3] }}>
                  <PreviewAim />
                  <ambientLight intensity={0.9} />
                  <directionalLight position={[3, 5, 2]} intensity={1.1} />
                  <directionalLight position={[-3, 2, -2]} intensity={0.35} color="#9db8ff" />
                  <Turntable config={preview} skin={previewSkin} spin={spin} pose={previewPose} />
                </Canvas>
                <div className="glass pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-[10px] text-muted-foreground">
                  {spin ? 'Live preview · drag anywhere to look around' : 'Live preview'}
                </div>
              </div>

              {/* Catalog */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="slim-scroll flex gap-1 overflow-x-auto border-b border-foreground/10 px-3 py-2" role="tablist" aria-label="Boutique categories">
                  {CATEGORY_LABELS.map((c) => (
                    <button
                      key={c.id}
                      role="tab"
                      aria-selected={category === c.id}
                      onClick={() => switchTab(c.id)}
                      className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${category === c.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="slim-scroll min-h-0 flex-1 overflow-y-auto p-3">
                  {/* ── Bundled .mcpack skins ── */}
                  {category === 'skins' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div
                        onMouseEnter={() => setPreviewSkin(null)}
                        className={`glass flex items-center gap-2.5 rounded-2xl border p-2.5 transition-colors ${skinId == null ? 'border-foreground/35' : 'border-transparent'}`}
                      >
                        <ProceduralThumb />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold leading-tight">Original Avatar</p>
                          <p className="text-[10px] leading-snug text-muted-foreground">The procedural anime student.</p>
                          <div className="mt-1.5">
                            <Button
                              size="sm"
                              variant={skinId == null ? 'secondary' : 'outline'}
                              className="h-7 rounded-full px-2.5 text-[11px]"
                              disabled={skinId == null}
                              onClick={() => { equipSkin(null); setPreviewSkin(null); clickTone('glass'); }}
                            >
                              {skinId == null ? (<><Check className="h-3 w-3" /> Equipped</>) : 'Equip'}
                            </Button>
                          </div>
                        </div>
                      </div>
                      {BUNDLED_SKINS.map((entry) => {
                        const isOwned = entry.unlockCostCoins === 0 || ownedSkins.includes(entry.id);
                        const equippedNow = skinId === entry.id;
                        const previewed = previewSkin?.textureUrl === entry.textureUrl && previewSkin?.armModel === entry.armModel;
                        const affordable = coins >= entry.unlockCostCoins;
                        return (
                          <div
                            key={entry.id}
                            onMouseEnter={() => setPreviewSkin(skinToAvatarSkin(entry))}
                            className={`glass flex items-center gap-2.5 rounded-2xl border p-2.5 transition-colors ${previewed ? 'border-foreground/35' : 'border-transparent'}`}
                          >
                            <SkinThumb url={entry.textureUrl} resolution={entry.resolution} alt={entry.displayName} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1">
                                <p className="truncate text-xs font-bold leading-tight">{entry.displayName}</p>
                                {equippedNow && (
                                  <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-[9px] font-black uppercase text-background">
                                    <Check className="h-2.5 w-2.5" /> Worn
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] leading-snug text-muted-foreground">
                                {entry.armModel === 'slim' ? 'Slim 3px arms' : 'Classic 4px arms'} · {entry.packName}
                              </p>
                              <div className="mt-1.5 flex items-center justify-between gap-1.5">
                                <span className={`flex items-center gap-1 text-[11px] font-bold ${isOwned ? 'text-muted-foreground' : affordable ? 'text-amber-400' : 'text-muted-foreground/60'}`}>
                                  {isOwned ? 'Owned' : (
                                    <>
                                      <Coins className="h-3 w-3" />
                                      <span className="font-mono tabular-nums">{entry.unlockCostCoins}</span>
                                    </>
                                  )}
                                </span>
                                <Button
                                  size="sm"
                                  variant={equippedNow ? 'secondary' : isOwned ? 'outline' : 'default'}
                                  className="h-7 rounded-full px-2.5 text-[11px]"
                                  disabled={equippedNow}
                                  onClick={() => onSkinCardAction(entry)}
                                >
                                  {equippedNow ? 'Equipped' : isOwned ? (
                                    <>
                                      <Check className="h-3 w-3" /> Equip
                                    </>
                                  ) : (
                                    <>
                                      <Lock className="h-3 w-3" /> Unlock
                                    </>
                                  )}
                                </Button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* ── My imported packs ── */}
                  {category === 'mySkins' && (
                    <div className="flex flex-col gap-2.5">
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label="Import .mcpack or skin PNG files"
                        onClick={() => fileInput.current?.click()}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.current?.click(); }}
                        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOver(false);
                          void handleFiles(e.dataTransfer.files);
                        }}
                        className={`grid cursor-pointer place-items-center gap-1 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${dragOver ? 'border-foreground/60 bg-foreground/10' : 'border-foreground/20 hover:border-foreground/40 hover:bg-foreground/5'}`}
                      >
                        <Upload className={`h-5 w-5 ${importing ? 'animate-bounce' : ''}`} aria-hidden="true" />
                        <p className="text-xs font-bold">
                          {importing ? 'Parsing skins…' : 'Drop .mcpack packs or skin PNGs here'}
                        </p>
                        <p className="text-[10px] leading-snug text-muted-foreground">
                          64×64 · 64×32 · 128×128 Bedrock skins — parsed in your browser, stored on this device only.
                        </p>
                        <input
                          ref={fileInput}
                          type="file"
                          accept=".mcpack,.png,.zip"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            void handleFiles(e.target.files ?? []);
                            e.target.value = ''; // allow re-importing the same file
                          }}
                        />
                      </div>

                      {customSkins.length === 0 ? (
                        <div className="grid place-items-center gap-1.5 rounded-2xl border border-foreground/10 p-5 text-center">
                          <PackageOpen className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                          <p className="text-xs font-semibold">No imported skins yet</p>
                          <p className="max-w-[26ch] text-[10px] leading-snug text-muted-foreground">
                            Import a Minecraft Bedrock .mcpack or a skin PNG above — it never leaves this device.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {customSkins.map((record) => {
                            const equippedNow = skinId === record.id;
                            return (
                              <CustomSkinCard
                                key={record.id}
                                record={record}
                                equippedNow={equippedNow}
                                onHover={previewCustom}
                                onEquip={() => {
                                  equipSkin(record.id);
                                  previewCustom(record);
                                  clickTone('glass');
                                }}
                                onArmToggle={(arm) => void onArmToggle(record, arm)}
                                onDelete={() => void onDeleteCustom(record)}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── Existing wardrobe categories ── */}
                  {category !== 'skins' && category !== 'mySkins' && (
                    <div className="grid grid-cols-2 gap-2">
                      {items.map((item) => {
                        const isOwned = item.price === 0 || owned.includes(item.id);
                        const equippedNow = isEquipped(equipped, item.category, item.id);
                        const previewed = isEquipped(preview, item.category, item.id);
                        const affordable = coins >= item.price;
                        return (
                          <div
                            key={item.id}
                            onMouseEnter={() => select(item.id)}
                            className={`glass flex flex-col gap-1.5 rounded-2xl border p-2.5 transition-colors ${previewed ? 'border-foreground/35' : 'border-transparent'}`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <p className="text-xs font-bold leading-tight">{item.name}</p>
                              {equippedNow ? (
                                <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-[9px] font-black uppercase text-background">
                                  <Check className="h-2.5 w-2.5" /> Worn
                                </span>
                              ) : null}
                            </div>
                            <p className="min-h-[2rem] text-[10px] leading-snug text-muted-foreground">{item.blurb}</p>
                            <div className="mt-auto flex items-center justify-between gap-1.5">
                              <span className={`flex items-center gap-1 text-[11px] font-bold ${isOwned ? 'text-muted-foreground' : affordable ? 'text-amber-400' : 'text-muted-foreground/60'}`}>
                                {isOwned ? 'Owned' : (
                                  <>
                                    <Coins className="h-3 w-3" />
                                    <span className="font-mono tabular-nums">{item.price}</span>
                                  </>
                                )}
                              </span>
                              <Button
                                size="sm"
                                variant={equippedNow ? 'secondary' : isOwned ? 'outline' : 'default'}
                                className="h-7 rounded-full px-2.5 text-[11px]"
                                disabled={equippedNow}
                                onClick={() => onCardAction(item.id)}
                              >
                                {equippedNow ? 'Equipped' : isOwned ? (
                                  <>
                                    <Check className="h-3 w-3" /> Equip
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3 w-3" /> Unlock
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Custom import card ───────────────────────────────────────────────────────

function CustomSkinCard({
  record, equippedNow, onHover, onEquip, onArmToggle, onDelete,
}: {
  record: CustomSkinRecord;
  equippedNow: boolean;
  onHover: (record: CustomSkinRecord) => void;
  onEquip: () => void;
  onArmToggle: (arm: CustomSkinRecord['armModel']) => void;
  onDelete: () => void;
}) {
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getCustomSkinSource(record.id).then((source) => {
      if (!source || !alive) return;
      skinFaceDataUrl(source.url, source.resolution)
        .then((dataUrl) => { if (alive) setThumb(dataUrl); })
        .catch(() => { if (alive) setThumb(null); });
    });
    return () => { alive = false; };
  }, [record.id]);

  return (
    <div
      onMouseEnter={() => onHover(record)}
      className={`glass flex items-center gap-2.5 rounded-2xl border p-2.5 transition-colors ${equippedNow ? 'border-foreground/35' : 'border-transparent'}`}
    >
      {thumb ? (
        // Intentional <img>: a tiny local data-URL crop, never remote.
        <img src={thumb} alt={record.name} className="h-12 w-12 shrink-0 rounded-lg border border-foreground/15" style={{ imageRendering: 'pixelated' }} />
      ) : (
        <div className="h-12 w-12 shrink-0 animate-pulse rounded-lg bg-foreground/10" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-1">
          <p className="truncate text-xs font-bold leading-tight">{record.name}</p>
          {equippedNow && (
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-[9px] font-black uppercase text-background">
              <Check className="h-2.5 w-2.5" /> Worn
            </span>
          )}
        </div>
        <p className="text-[10px] leading-snug text-muted-foreground">{record.resolution.replace('x', '×')} · this device only</p>
        <div className="mt-1.5 flex items-center justify-between gap-1">
          <div className="flex overflow-hidden rounded-full border border-foreground/15" role="group" aria-label="Arm model">
            {(['classic', 'slim'] as const).map((arm) => (
              <button
                key={arm}
                onClick={() => onArmToggle(arm)}
                className={`px-2 py-0.5 text-[9px] font-bold transition-colors ${record.armModel === arm ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-foreground/10'}`}
                title={arm === 'classic' ? 'Classic arms (4px)' : 'Slim arms (3px)'}
              >
                {arm === 'classic' ? '4px' : '3px'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={equippedNow ? 'secondary' : 'outline'}
              className="h-7 rounded-full px-2.5 text-[11px]"
              disabled={equippedNow}
              onClick={onEquip}
            >
              {equippedNow ? 'Equipped' : (<><Check className="h-3 w-3" /> Equip</>)}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 rounded-full text-muted-foreground hover:text-red-400"
              onClick={onDelete}
              aria-label={`Delete ${record.name} from this device`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
