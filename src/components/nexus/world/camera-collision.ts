// ─── Camera collision helpers ─────────────────────────────────────────────────
// Lightweight, allocation-free queries against the voxel block grid. The third-
// person camera never raycasts scene meshes: it only asks whether a world cell
// is solid, using packed integer keys built once per world. March results are
// cached so an idle camera (same target and offset) does no collision work.
//
// Cell lookup uses floor() so colliders match the rendered voxel boxes exactly
// (block b covers [b, b+1]). Terrain is solid below its walkable surface
// (ground + 1). The camera position is always target + offset * factor, which
// keeps it on the line of sight: a collision pulls the camera straight toward
// the player and can never lift it above the pitch-defined height.

import type { WorldGeometry } from './voxel-world';

/** Closest the camera may sit to the look target (keeps it out of the head). */
export const CAMERA_MIN_DIST = 0.65;
/** Gap kept between the camera and a blocking wall. */
export const CAMERA_WALL_MARGIN = 0.4;
/** March sample spacing; the wall margin is applied on top of this. */
const MARCH_STEP = 0.15;
/** Pull-in damping rates: snap in fast when blocked, ease out slowly. */
const PULL_IN_RATE = 28;
const PULL_OUT_RATE = 4.5;
/** Input tolerance for reusing a cached march result. */
const CACHE_EPS = 1e-3;

const CELL_XZ_OFFSET = 512;
const CELL_Y_OFFSET = 256;
const CELL_Y_SPAN = 512;
const CELL_Z_SPAN = 1024;
const COLUMN_SPAN = 1024;

function cellKey(x: number, y: number, z: number): number {
  return ((x + CELL_XZ_OFFSET) * CELL_Y_SPAN + (y + CELL_Y_OFFSET)) * CELL_Z_SPAN + (z + CELL_XZ_OFFSET);
}

function columnKey(x: number, z: number): number {
  return (x + CELL_XZ_OFFSET) * COLUMN_SPAN + (z + CELL_XZ_OFFSET);
}

export interface CameraCollider {
  /** Packed integer block keys for the solid voxels of the world. */
  solids: Set<number>;
  /** Packed integer column keys → terrain surface height (walkable ground). */
  ground: Map<number, number>;
}

/** Build a compact collider from the world once (no per-frame string keys). */
export function buildCameraCollider(world: WorldGeometry): CameraCollider {
  const solids = new Set<number>();
  for (const raw of world.solids) {
    const parts = raw.split(',');
    if (parts.length !== 3) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    solids.add(cellKey(Math.round(x), Math.round(y), Math.round(z)));
  }
  const ground = new Map<number, number>();
  for (const [raw, height] of world.ground) {
    const parts = raw.split(',');
    if (parts.length !== 2) continue;
    const x = Number(parts[0]);
    const z = Number(parts[1]);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    ground.set(columnKey(Math.round(x), Math.round(z)), height);
  }
  return { solids, ground };
}

/** True when the world cell at (x, y, z) is solid (matches the rendered voxels). */
export function cameraBlockedAt(collider: CameraCollider, x: number, y: number, z: number): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  const cz = Math.floor(z);
  const ground = collider.ground.get(columnKey(cx, cz)) ?? 2;
  if (y < ground + 1) return true; // inside the terrain column
  return collider.solids.has(cellKey(cx, cy, cz));
}

export interface CameraPullCache {
  tx: number; ty: number; tz: number;
  ox: number; oy: number; oz: number;
  factor: number;
  valid: boolean;
}

export function createCameraPullCache(): CameraPullCache {
  return { tx: 0, ty: 0, tz: 0, ox: 0, oy: 0, oz: 0, factor: 1, valid: false };
}

/**
 * Allowed fraction of the ideal camera offset before it reaches a solid block.
 * Returns a factor in [minFactor, 1]; the camera stays on the ray from the look
 * target (`target + offset * factor`), so the result only moves the camera
 * closer to the player — never above the ideal pitch/elevation height.
 */
export function resolveCameraPullIn(
  collider: CameraCollider,
  tx: number, ty: number, tz: number,
  ox: number, oy: number, oz: number,
): number {
  const len = Math.hypot(ox, oy, oz);
  if (len < 1e-4) return 1;
  const minFactor = Math.min(1, CAMERA_MIN_DIST / len);
  const dx = ox / len;
  const dy = oy / len;
  const dz = oz / len;
  let dist = CAMERA_MIN_DIST;
  for (;;) {
    const d = Math.min(dist, len);
    if (cameraBlockedAt(collider, tx + dx * d, ty + dy * d, tz + dz * d)) {
      // The wall face lies within the last step, so back off by step + margin.
      const allowed = d - MARCH_STEP - CAMERA_WALL_MARGIN;
      return Math.max(minFactor, Math.min(1, allowed / len));
    }
    if (d >= len) break;
    dist += MARCH_STEP;
  }
  return 1;
}

/** Cached form: skips the march when target and offset did not change. */
export function cachedCameraPullIn(
  collider: CameraCollider,
  cache: CameraPullCache,
  tx: number, ty: number, tz: number,
  ox: number, oy: number, oz: number,
): number {
  if (
    cache.valid
    && Math.abs(cache.tx - tx) < CACHE_EPS
    && Math.abs(cache.ty - ty) < CACHE_EPS
    && Math.abs(cache.tz - tz) < CACHE_EPS
    && Math.abs(cache.ox - ox) < CACHE_EPS
    && Math.abs(cache.oy - oy) < CACHE_EPS
    && Math.abs(cache.oz - oz) < CACHE_EPS
  ) {
    return cache.factor;
  }
  const factor = resolveCameraPullIn(collider, tx, ty, tz, ox, oy, oz);
  cache.tx = tx; cache.ty = ty; cache.tz = tz;
  cache.ox = ox; cache.oy = oy; cache.oz = oz;
  cache.factor = factor;
  cache.valid = true;
  return factor;
}

/**
 * Smooth the pull-in factor. Zooming in when blocked is fast so the camera
 * never lingers inside a wall; easing back out when clear is slow and smooth.
 * The factor is clamped so the camera never enters the head.
 */
export function easeCameraPull(current: number, target: number, len: number, dt: number): number {
  const rate = target < current ? PULL_IN_RATE : PULL_OUT_RATE;
  const next = current + (target - current) * (1 - Math.exp(-rate * dt));
  const settled = Math.abs(target - next) < 0.0005 ? target : next;
  const minFactor = Math.min(1, CAMERA_MIN_DIST / Math.max(len, 1e-3));
  return Math.max(minFactor, Math.min(1, settled));
}
