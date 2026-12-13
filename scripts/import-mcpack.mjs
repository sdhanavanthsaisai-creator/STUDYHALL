#!/usr/bin/env node
// ── Bedrock .mcpack skin-pack importer ────────────────────────────────────────
// Usage:
//   npm run import:mcpack -- <path-to-file.mcpack | directory> [options]
// Options:
//   --free   force every imported skin to cost 0 Focus Coins (testing mode)
//   --price  force every imported skin to be priced by rarity (150–600 coins)
//
// Unpacks Minecraft Bedrock skin packs (plain ZIP archives) with zero npm
// dependencies: the central directory is parsed by hand and entries are
// inflated with node:zlib. Valid skins are copied to public/skins/<pack>/,
// merged into public/skins/catalog.json and mirrored into a typed module
// (src/lib/nexus/bundled-skins.generated.ts) so the app can read the catalog
// synchronously without a fetch round-trip.
//
// Graceful by design: a resource/behaviour pack without skins.json warns and
// exits non-zero without touching the catalog; a bad texture is skipped while
// the rest of the pack still imports.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKINS_DIR = join(ROOT, 'public', 'skins');
const CATALOG_PATH = join(SKINS_DIR, 'catalog.json');
const GENERATED_TS = join(ROOT, 'src', 'lib', 'nexus', 'bundled-skins.generated.ts');

const VALID_PNG_SIZES = new Set(['64x64', '64x32', '128x128', '128x64']);

// ─── Tiny ZIP reader (central directory + stored/deflate entries) ─────────────

function findEocd(buf) {
  const min = 22;
  const max = 22 + 65535;
  for (let i = Math.min(buf.length, max); i >= min; i -= 1) {
    const p = buf.length - i;
    if (buf.readUInt32LE(p) === 0x06054b50) return p;
  }
  return -1;
}

/** @returns {{ name: string, method: number, compSize: number, uncompSize: number, localOffset: number }[]} */
function listZipEntries(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Not a ZIP archive (no end-of-central-directory record).');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported.');
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error('Corrupted ZIP: broken central directory entry.');
    }
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, compSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Extract one entry's bytes (sizes come from the central directory, which is
 *  authoritative even when local headers carry data-descriptor placeholders). */
function readZipEntry(buf, entry) {
  const off = entry.localOffset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
    throw new Error(`Corrupted ZIP: bad local header for ${entry.name}.`);
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const start = off + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`Unsupported compression method ${entry.method} for ${entry.name}.`);
}

function unzip(buf) {
  const files = new Map();
  for (const entry of listZipEntries(buf)) {
    if (entry.name.endsWith('/')) continue;
    files.set(entry.name.replace(/\\/g, '/'), readZipEntry(buf, entry));
  }
  return files;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const slugify = (s) => s
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 48) || 'pack';

const titleCase = (s) => s
  .split(/[-_\s]+/)
  .filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1))
  .join(' ');

function readPngSize(bytes) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(sig)) return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Parse `key=value` lines from a Bedrock .lang file. */
function parseLang(text) {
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

function armModelOf(geometry) {
  if (typeof geometry !== 'string') return 'classic';
  return geometry.toLowerCase().includes('slim') ? 'slim' : 'classic';
}

/** Deterministic rarity for packs that do not carry pricing semantics. */
function hashRarity(id) {
  let h = 0x811c9dc5;
  for (const c of id) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 3 === 0 ? 'epic' : 'rare';
}

function priceForRarity(rarity) {
  if (rarity === 'common') return 0;
  const base = rarity === 'epic' ? 350 : 150;
  const span = rarity === 'epic' ? 250 : 150;
  return base + Math.round((span * ((hashRarity(`p:${rarity}`) % 10) / 10)) / 25) * 25;
}

// ─── One pack ─────────────────────────────────────────────────────────────────

function importPack(packPath, { forceFree, forcePrice }) {
  const zipName = basename(packPath).replace(/\.mcpack$/i, '');
  const files = unzip(readFileSync(packPath));

  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) {
    console.warn(`⚠ ${zipName}: no manifest.json — skipping (is it a zip at all?).`);
    return [];
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
  } catch {
    console.warn(`⚠ ${zipName}: manifest.json is not valid JSON — skipping.`);
    return [];
  }
  const modules = Array.isArray(manifest?.modules) ? manifest.modules : [];
  const hasSkinPackModule = modules.some((m) => m?.type === 'skin_pack');
  if (!hasSkinPackModule) {
    const types = modules.map((m) => m?.type ?? '?').join(', ') || 'none';
    console.warn(`⚠ ${zipName}: manifest has no skin_pack module (modules: ${types}) — this looks like a resource/behaviour pack, not a skin pack. Skipping.`);
    return [];
  }

  const skinsBytes = files.get('skins.json');
  if (!skinsBytes) {
    console.warn(`⚠ ${zipName}: skin_pack manifest but no skins.json — skipping.`);
    return [];
  }
  let skinsJson;
  try {
    skinsJson = JSON.parse(skinsBytes.toString('utf8'));
  } catch (e) {
    console.warn(`⚠ ${zipName}: skins.json is not valid JSON (${e.message}) — skipping.`);
    return [];
  }
  const skinEntries = Array.isArray(skinsJson?.skins) ? skinsJson.skins : [];
  if (skinEntries.length === 0) {
    console.warn(`⚠ ${zipName}: skins.json contains no skins — skipping.`);
    return [];
  }

  // Localized names: skin.<pack-localization>.<skin-localization>=Label
  const lang = new Map();
  for (const [name, bytes] of files) {
    if (/^texts\/[a-z]{2,3}_[A-Z]{2}\.lang$/.test(name) || name === 'texts/en_US.lang') {
      for (const [k, v] of parseLang(bytes.toString('utf8'))) lang.set(k, v);
    }
  }
  const packKey = typeof skinsJson.localization_name === 'string' ? skinsJson.localization_name : slugify(manifest?.header?.name ?? zipName);
  const packName = lang.get(`skinpack.${packKey}`) || (typeof manifest?.header?.name === 'string' && manifest.header.name ? titleCase(manifest.header.name) : titleCase(zipName));
  const packSlug = slugify(manifest?.header?.name ?? zipName);

  const outDir = join(SKINS_DIR, packSlug);
  const imported = [];

  for (const skin of skinEntries) {
    const localName = typeof skin?.localization_name === 'string' ? skin.localization_name : '';
    if (!localName || typeof skin?.texture !== 'string') {
      console.warn(`⚠ ${packSlug}: skin entry without localization_name/texture — skipped one entry.`);
      continue;
    }
    const textureFile = skin.texture.replace(/\\/g, '/').replace(/^\.\//, '');
    const png = files.get(textureFile) ?? files.get(textureFile.replace(/^texts\//, ''));
    if (!png) {
      console.warn(`⚠ ${packSlug}: texture "${skin.texture}" missing from the archive — skipped "${localName}".`);
      continue;
    }
    const size = readPngSize(png);
    const resolution = size ? `${size.width}x${size.height}` : 'invalid';
    if (!VALID_PNG_SIZES.has(resolution)) {
      console.warn(`⚠ ${packSlug}: "${skin.texture}" is ${size ? resolution : 'not a PNG'} — only 64x64, 64x32, 128x128 and 128x64 skins are supported. Skipped "${localName}".`);
      continue;
    }

    const armModel = armModelOf(skin.geometry);
    // Display name: localized value wins, but many packs just ship the raw
    // slug there — prettify slug-like values, and use the pack name when the
    // entry is a generic variant ("slim", "classic"…).
    const GENERIC_ID = /^(slim|classic|skin|default|main|steve|alex)$/i;
    const langName = lang.get(`skin.${packKey}.${localName}`) ?? '';
    let baseName = langName && !GENERIC_ID.test(langName) ? langName : '';
    if (!baseName) baseName = GENERIC_ID.test(localName) ? packName : titleCase(localName);
    if (/^[a-z0-9]+(-[a-z0-9]+)+$/i.test(baseName)) baseName = titleCase(baseName);
    let displayName = baseName;
    if (armModel === 'slim' && !/slim|3px/i.test(displayName)) displayName = `${displayName} (Slim)`;

    const id = `${packSlug}__${slugify(localName)}`;
    const rarity = skin.type === 'free' ? 'common' : hashRarity(id);
    const unlockCostCoins = forceFree ? 0 : forcePrice ? priceForRarity(rarity) : rarity === 'common' ? 0 : priceForRarity(rarity);

    const textureSlug = `${slugify(textureFile.replace(/\.png$/i, ''))}.png`;
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, textureSlug), png);
    const entry = {
      id,
      packName,
      displayName,
      textureUrl: `/skins/${packSlug}/${textureSlug}`,
      armModel,
      resolution,
      unlockCostCoins,
      rarity,
    };
    imported.push(entry);
    console.log(`✓ ${displayName} [${armModel} ${resolution}] → ${entry.textureUrl} (${entry.unlockCostCoins === 0 ? 'free' : `${entry.unlockCostCoins} coins`}, ${entry.rarity})`);
  }

  if (imported.length === 0) console.warn(`⚠ ${packSlug}: no valid skins imported from ${zipName}.`);
  return imported;
}

// ─── Catalog merge + generated module ─────────────────────────────────────────

function loadCatalog() {
  if (!existsSync(CATALOG_PATH)) return { packs: [], skins: [] };
  try {
    const parsed = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
    if (parsed && Array.isArray(parsed.skins)) return parsed;
  } catch {
    console.warn('⚠ existing catalog.json was unreadable — rewriting it from scratch.');
  }
  return { packs: [], skins: [] };
}

function writeGeneratedModule(catalog) {
  const lines = catalog.skins.map((s) => `  { id: ${JSON.stringify(s.id)}, packName: ${JSON.stringify(s.packName)}, displayName: ${JSON.stringify(s.displayName)}, textureUrl: ${JSON.stringify(s.textureUrl)}, armModel: ${JSON.stringify(s.armModel)}, resolution: ${JSON.stringify(s.resolution)}, unlockCostCoins: ${s.unlockCostCoins}, rarity: ${JSON.stringify(s.rarity)} },`);
  const ts = `// AUTO-GENERATED by scripts/import-mcpack.mjs — do not edit by hand.
// Source packs live in public/skins/; re-run \`npm run import:mcpack -- <file>\` to refresh.

export type SkinArmModel = 'classic' | 'slim';
export type SkinRarity = 'common' | 'rare' | 'epic';
export type SkinResolution = '64x64' | '64x32' | '128x128' | '128x64';

export interface BundledSkinEntry {
  id: string;
  packName: string;
  displayName: string;
  textureUrl: string;
  armModel: SkinArmModel;
  resolution: SkinResolution;
  unlockCostCoins: number;
  rarity: SkinRarity;
}

export const BUNDLED_SKINS: readonly BundledSkinEntry[] = [
${lines.join('\n')}
];

export const BUNDLED_SKIN_IDS: ReadonlySet<string> = new Set(BUNDLED_SKINS.map((s) => s.id));
`;
  writeFileSync(GENERATED_TS, `${ts}\n`);
}

// ─── CLI ──────────────────────────────────────────────────────────────────────

function main() {
  const argv = process.argv.slice(2);
  const forceFree = argv.includes('--free');
  const forcePrice = argv.includes('--price');
  const targets = argv.filter((a) => !a.startsWith('--'));
  if (targets.length === 0) {
    console.error('Usage: npm run import:mcpack -- <path-to-file.mcpack | directory> [--free | --price]');
    process.exit(1);
  }

  const packPaths = [];
  for (const target of targets) {
    const abs = resolve(process.cwd(), target);
    if (!existsSync(abs)) {
      console.error(`✗ ${target}: no such file or directory.`);
      process.exit(1);
    }
    if (statSync(abs).isDirectory()) {
      packPaths.push(...readdirSync(abs).filter((f) => /\.mcpack$/i.test(f)).map((f) => join(abs, f)));
    } else {
      packPaths.push(abs);
    }
  }
  if (packPaths.length === 0) {
    console.error('✗ No .mcpack files found.');
    process.exit(1);
  }

  const catalog = loadCatalog();
  const before = new Set(catalog.skins.map((s) => s.id));
  let added = 0;
  let updated = 0;
  for (const packPath of packPaths) {
    for (const entry of importPack(packPath, { forceFree, forcePrice })) {
      if (before.has(entry.id)) updated += 1; else added += 1;
      // Merge by id: newest import wins.
      const idx = catalog.skins.findIndex((s) => s.id === entry.id);
      if (idx >= 0) catalog.skins[idx] = entry; else catalog.skins.push(entry);
    }
  }
  catalog.skins.sort((a, b) => a.id.localeCompare(b.id));
  catalog.packs = [...new Set(catalog.skins.map((s) => slugify(s.packName)))].sort();
  catalog.generatedAt = new Date().toISOString();

  mkdirSync(SKINS_DIR, { recursive: true });
  writeFileSync(CATALOG_PATH, `${JSON.stringify(catalog, null, 2)}\n`);
  writeGeneratedModule(catalog);
  console.log(`\nCatalog: ${added} added, ${updated} updated, ${catalog.skins.length} total → public/skins/catalog.json + bundled-skins.generated.ts`);
}

main();
