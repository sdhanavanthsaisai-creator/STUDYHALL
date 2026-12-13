// ─── Browser-side .mcpack / skin-PNG importer ─────────────────────────────────
// Lets players drop their own Minecraft Bedrock skin packs (or a raw 64×64 /
// 128×128 skin PNG) straight into the Style Boutique. Everything happens in
// memory in the browser: the ZIP central directory is parsed by hand, entries
// are inflated with the platform DecompressionStream, textures are validated
// against the standard Bedrock sizes and then persisted to IndexedDB on this
// device only. Custom skins NEVER ride the Supabase cloud snapshot (no bloat,
// no binary in JSONB) and are never broadcast over Realtime — remote peers see
// the player's built-in procedural look instead.

import type { SkinArmModel, SkinResolution } from './bundled-skins.generated';

export const CUSTOM_SKIN_PREFIX = 'custom:';

/** User-facing failure — `message` is shown in a toast. */
export class McpackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpackError';
  }
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

const VALID_RESOLUTIONS = new Set<SkinResolution>(['64x64', '64x32', '128x128', '128x64']);

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'skin';
}

function titleCase(s: string): string {
  return s
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
}

/** FNV-1a — stable across reloads, used to de-duplicate re-imports. */
function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return null;
  const w = (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!;
  const h = (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!;
  return { width: w, height: h };
}

function resolutionOf(width: number, height: number): SkinResolution | null {
  const key = `${width}x${height}` as SkinResolution;
  return VALID_RESOLUTIONS.has(key) ? key : null;
}

// ─── Minimal ZIP reader (mirrors scripts/import-mcpack.mjs) ───────────────────

interface ZipEntry { name: string; method: number; compSize: number; localOffset: number }

function findEocd(v: DataView): number {
  const min = 22;
  const max = Math.min(v.byteLength, 22 + 65535);
  for (let i = max; i >= min; i -= 1) {
    const p = v.byteLength - i;
    if (v.getUint32(p, true) === 0x06054b50) return p;
  }
  return -1;
}

function listZipEntries(v: DataView): ZipEntry[] {
  const eocd = findEocd(v);
  if (eocd < 0) throw new McpackError('That file is not a .mcpack archive (no ZIP directory found).');
  const count = v.getUint16(eocd + 10, true);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff) throw new McpackError('This .mcpack uses ZIP64 — import it with `npm run import:mcpack` instead.');
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== 0x02014b50) {
      throw new McpackError('The .mcpack archive is corrupted (broken ZIP directory).');
    }
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localOffset = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, nameLen));
    entries.push({ name: name.replace(/\\/g, '/'), method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new McpackError('This browser cannot unpack compressed .mcpack archives.');
  }
  // The view is always backed by a plain ArrayBuffer (never shared memory).
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** @returns entries keyed by their lower-cased path (folders stripped of slashes). */
async function unzip(bytes: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const v = new DataView(bytes);
  const files = new Map<string, Uint8Array>();
  for (const entry of listZipEntries(v)) {
    if (entry.name.endsWith('/')) continue;
    const off = entry.localOffset;
    if (off + 30 > v.byteLength || v.getUint32(off, true) !== 0x04034b50) {
      throw new McpackError('The .mcpack archive is corrupted (bad local header).');
    }
    const nameLen = v.getUint16(off + 26, true);
    const extraLen = v.getUint16(off + 28, true);
    const start = off + 30 + nameLen + extraLen;
    const data = new Uint8Array(bytes, start, entry.compSize);
    const out = entry.method === 0 ? data : entry.method === 8 ? await inflateRaw(data)
      : (() => { throw new McpackError(`Unsupported compression (method ${entry.method}) inside the .mcpack.`); })();
    files.set(entry.name.toLowerCase(), out);
  }
  return files;
}
// ─── .mcpack / .png parsing ───────────────────────────────────────────────────

/** One validated skin found in an upload. */
export interface ParsedSkin {
  name: string;
  armModel: SkinArmModel;
  resolution: SkinResolution;
  png: Blob;
  /** Stable device-local id (`custom:<slug>-<hash>`); re-imports overwrite. */
  id: string;
}

interface SkinsJsonEntry {
  localization_name?: unknown;
  geometry?: unknown;
  texture?: unknown;
  type?: unknown;
}

function armModelOf(geometry: unknown): SkinArmModel {
  return typeof geometry === 'string' && geometry.toLowerCase().includes('slim') ? 'slim' : 'classic';
}

function parseLang(text: string): Map<string, string> {
  const map = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return map;
}

/** Parse a Bedrock .mcpack (or .zip skin pack) fully in memory. */
export async function parseMcpack(file: File): Promise<ParsedSkin[]> {
  const files = await unzip(await file.arrayBuffer());
  const byBase = new Map<string, Uint8Array>();
  for (const [path, bytes] of files) byBase.set(path.split('/').pop() ?? path, bytes);

  const manifestBytes = byBase.get('manifest.json');
  if (!manifestBytes) throw new McpackError(`${file.name}: no manifest.json inside — this is not a valid .mcpack.`);
  let manifest: { modules?: Array<{ type?: unknown }> };
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  } catch {
    throw new McpackError(`${file.name}: manifest.json is corrupted.`);
  }
  const modules = Array.isArray(manifest.modules) ? manifest.modules : [];
  if (!modules.some((m) => m && m.type === 'skin_pack')) {
    const types = modules.map((m) => (m && typeof m.type === 'string' ? m.type : '?')).join(', ') || 'none';
    throw new McpackError(`${file.name}: this pack has no skin_pack module (found: ${types}) — it looks like a resource or behaviour pack, not a skin pack.`);
  }

  const skinsBytes = byBase.get('skins.json');
  if (!skinsBytes) throw new McpackError(`${file.name}: no skins.json inside — the pack declares no skins.`);
  let skinsJson: { localization_name?: unknown; skins?: unknown };
  try {
    skinsJson = JSON.parse(new TextDecoder().decode(skinsBytes));
  } catch {
    throw new McpackError(`${file.name}: skins.json is corrupted.`);
  }
  const entries = Array.isArray(skinsJson.skins) ? skinsJson.skins as SkinsJsonEntry[] : [];
  if (entries.length === 0) throw new McpackError(`${file.name}: skins.json contains no skins.`);

  // Localized display names (best effort).
  const lang = new Map<string, string>();
  for (const [path, bytes] of files) {
    if (/^texts\/[a-z]{2,3}_[a-z]{2}\.lang$/.test(path) || path === 'texts/en_us.lang') {
      for (const [k, v] of parseLang(new TextDecoder().decode(bytes))) lang.set(k, v);
    }
  }
  const packKey = typeof skinsJson.localization_name === 'string' ? skinsJson.localization_name : slugify(file.name.replace(/\.mcpack$/i, ''));
  const packName = lang.get(`skinpack.${packKey}`) || titleCase(slugify(file.name.replace(/\.mcpack$/i, '')));

  const skins: ParsedSkin[] = [];
  const problems: string[] = [];
  for (const entry of entries) {
    const localName = typeof entry.localization_name === 'string' ? entry.localization_name : '';
    const texture = typeof entry.texture === 'string' ? entry.texture : '';
    if (!localName || !texture) continue;
    const pngBytes = byBase.get(texture.split(/[\\/]/).pop()!.toLowerCase());
    if (!pngBytes) {
      problems.push(`"${localName}": texture ${texture} is missing from the archive`);
      continue;
    }
    const size = readPngSize(pngBytes);
    const resolution = size ? resolutionOf(size.width, size.height) : null;
    if (!resolution) {
      problems.push(`"${localName}": ${size ? `${size.width}×${size.height}` : 'not a PNG'} — only 64×64, 64×32, 128×128 and 128×64 are supported`);
      continue;
    }
    const armModel = armModelOf(entry.geometry);
    const GENERIC = /^(slim|classic|skin|default|main|steve|alex)$/i;
    let base = lang.get(`skin.${packKey}.${localName}`) ?? '';
    if (!base || GENERIC.test(base)) base = GENERIC.test(localName) ? packName : titleCase(localName);
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/i.test(base)) base = titleCase(base);
    let name = base;
    if (armModel === 'slim' && !/slim|3px/i.test(name)) name = `${name} (Slim)`;
    skins.push({
      name,
      armModel,
      resolution,
      png: new Blob([pngBytes as unknown as BlobPart], { type: 'image/png' }),
      id: `${CUSTOM_SKIN_PREFIX}${slugify(base)}-${fnv1a(pngBytes)}`,
    });
  }
  if (skins.length === 0) {
    throw new McpackError(`${file.name}: no usable skins found${problems.length > 0 ? ` — ${problems.join('; ')}` : ''}.`);
  }
  return skins;
}

/** Validate a raw skin PNG upload (64×64 / 64×32 / 128×128 / 128×64). */
export async function parseSkinPng(file: File): Promise<ParsedSkin> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = readPngSize(bytes);
  if (!size) throw new McpackError(`${file.name} is not a PNG file. Skins must be PNG images.`);
  const resolution = resolutionOf(size.width, size.height);
  if (!resolution) {
    throw new McpackError(`${file.name} is ${size.width}×${size.height} — skins must be 64×64, 64×32, 128×128 or 128×64.`);
  }
  let base = file.name.replace(/\.png$/i, '');
  base = /^[a-z0-9]+(-[a-z0-9]+)*$/i.test(base) ? titleCase(base) : base || 'Custom Skin';
  return {
    name: base,
    armModel: 'classic',
    resolution,
    png: new Blob([bytes as unknown as BlobPart], { type: 'image/png' }),
    id: `${CUSTOM_SKIN_PREFIX}${slugify(base)}-${fnv1a(bytes)}`,
  };
}

// ─── Device-local library (IndexedDB) ─────────────────────────────────────────

const DB_NAME = 'nexus-skins';
const STORE = 'skins';

/** Metadata for the import list (the PNG blob stays in the database). */
export interface CustomSkinRecord {
  id: string;
  name: string;
  armModel: SkinArmModel;
  resolution: SkinResolution;
  addedAt: number;
}

interface StoredCustomSkin extends CustomSkinRecord { png: Blob }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolvePromise, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new McpackError('This browser has no local database — imported skins cannot be stored.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolvePromise(req.result);
    req.onerror = () => reject(new McpackError('Could not open the local skin library.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    tx.oncomplete = () => resolvePromise();
    tx.onerror = () => reject(tx.error ?? new Error('transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

/** Save (or overwrite) imported skins on this device. */
export async function saveCustomSkins(skins: ParsedSkin[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  for (const skin of skins) {
    const record: StoredCustomSkin = {
      id: skin.id, name: skin.name, armModel: skin.armModel,
      resolution: skin.resolution, addedAt: Date.now(), png: skin.png,
    };
    store.put(record);
  }
  await txDone(tx);
  db.close();
}

export async function listCustomSkins(): Promise<CustomSkinRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).getAll();
  const rows = await new Promise<StoredCustomSkin[]>((resolvePromise, reject) => {
    req.onsuccess = () => resolvePromise(req.result as StoredCustomSkin[]);
    req.onerror = () => reject(req.error ?? new Error('read failed'));
  });
  db.close();
  return rows
    .map(({ id, name, armModel, resolution, addedAt }) => ({ id, name, armModel, resolution, addedAt }))
    .sort((a, b) => b.addedAt - a.addedAt);
}

export async function deleteCustomSkin(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
  db.close();
  const url = urlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(id);
  }
}

/** Toggle a custom skin between classic (4px) and slim (3px) arms. */
export async function setCustomSkinArmModel(id: string, armModel: SkinArmModel): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const got = store.get(id);
  const existing = await new Promise<StoredCustomSkin | undefined>((resolvePromise, reject) => {
    got.onsuccess = () => resolvePromise(got.result as StoredCustomSkin | undefined);
    got.onerror = () => reject(got.error ?? new Error('read failed'));
  });
  if (existing) store.put({ ...existing, armModel });
  await txDone(tx);
  db.close();
}

// Object URLs are minted lazily and cached for the session (revoked on delete).
const urlCache = new Map<string, string>();

/** A custom skin resolved for rendering (IndexedDB record → blob URL). */
export interface CustomSkinSource {
  url: string;
  armModel: SkinArmModel;
  resolution: SkinResolution;
}

/** Blob URL + model info for a custom skin, or null when it is gone. */
export async function getCustomSkinSource(id: string): Promise<CustomSkinSource | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const req = tx.objectStore(STORE).get(id);
  const record = await new Promise<StoredCustomSkin | undefined>((resolvePromise, reject) => {
    req.onsuccess = () => resolvePromise(req.result as StoredCustomSkin | undefined);
    req.onerror = () => reject(req.error ?? new Error('read failed'));
  });
  db.close();
  if (!record) return null;
  let url = urlCache.get(id);
  if (!url) {
    url = URL.createObjectURL(record.png);
    urlCache.set(id, url);
  }
  return { url, armModel: record.armModel, resolution: record.resolution };
}

// ─── High-level import flow (used by the Boutique uploader) ───────────────────

export interface ImportSummary { imported: CustomSkinRecord[]; errors: string[] }

/** Parse + persist any mix of .mcpack / .png files the user dropped. */
export async function importSkinFiles(files: File[]): Promise<ImportSummary> {
  const imported = new Map<string, CustomSkinRecord>();
  const errors: string[] = [];
  const parsed: ParsedSkin[] = [];
  for (const file of files) {
    try {
      if (/\.mcpack$|\.zip$/i.test(file.name)) parsed.push(...await parseMcpack(file));
      else if (/\.png$/i.test(file.name)) parsed.push(await parseSkinPng(file));
      else errors.push(`${file.name}: unsupported file — drop a .mcpack pack or a skin .png`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : `${file.name}: could not be imported`);
    }
  }
  // De-duplicate within the batch (same texture twice → one record).
  const unique = new Map(parsed.map((s) => [s.id, s]));
  if (unique.size > 0) {
    await saveCustomSkins([...unique.values()]);
    for (const s of unique.values()) {
      imported.set(s.id, {
        id: s.id, name: s.name, armModel: s.armModel, resolution: s.resolution, addedAt: Date.now(),
      });
    }
  }
  return { imported: [...imported.values()], errors };
}

// ─── Face thumbnails (head front crop, cached per URL) ────────────────────────

const faceCache = new Map<string, Promise<string>>();

/**
 * Crisp head-shot data URL for shop cards: crops the head's front face
 * (8,8)-(16,16) in 64-space out of the skin and scales it with nearest
 * neighbour so every pixel stays sharp.
 */
export function skinFaceDataUrl(url: string, resolution: SkinResolution): Promise<string> {
  const cached = faceCache.get(url);
  if (cached) return cached;
  const promise = new Promise<string>((resolvePromise, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = resolution === '128x128' || resolution === '128x64' ? 2 : 1;
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas unavailable'));
        return;
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 8 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, 96, 96);
      resolvePromise(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('skin image failed to load'));
    img.src = url;
  });
  faceCache.set(url, promise);
  return promise;
}
