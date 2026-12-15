// ─── Procedural voxel textures ────────────────────────────────────────────────
// Every surface in the campus is generated here as a 16×16 pixel-art canvas —
// original art drawn by code, no external files, no third-party assets. All
// textures are cached in a module-level map so the world rebuilds (tier ups,
// mode switches) never re-rasterize a canvas.

import * as THREE from 'three';

export type VoxelTextureId =
  | 'grass_top' | 'grass_side' | 'dirt' | 'stone' | 'cobble' | 'sand'
  | 'planks' | 'darkplanks' | 'log_side' | 'log_top' | 'leaves' | 'glass'
  | 'bookshelf' | 'lantern' | 'water' | 'gold' | 'emerald' | 'crystal'
  | 'copper' | 'banner_a' | 'banner_s' | 'banner_g' | 'banner_w' | 'banner_v' | 'banner_p'
  | 'portal' | 'sakura' | 'banner_b' | 'paving' | 'curb' | 'crimson';

const SIZE = 16;

// Deterministic per-texture noise so the world looks identical on every load.
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Draw = (ctx: CanvasRenderingContext2D, rand: () => number) => void;

function speckle(ctx: CanvasRenderingContext2D, rand: () => number, colors: string[], density = 0.35): void {
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      if (rand() < density) {
        ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
}

const DRAWERS: Record<VoxelTextureId, Draw> = {
  // Clean light-stone paving slab for the avenues and plaza (uniform grid).
  paving: (ctx, rand) => {
    ctx.fillStyle = '#d8d4c8';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#dcd8cc', '#d2cec2', '#e0dcd0'], 0.22);
    ctx.fillStyle = 'rgba(120,116,104,0.55)';
    ctx.fillRect(0, 0, SIZE, 1);
    ctx.fillRect(0, 0, 1, SIZE);
    ctx.fillRect(0, SIZE / 2, SIZE, 1);
    ctx.fillRect(SIZE / 2, 0, 1, SIZE);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(1, 1, SIZE - 1, 1);
    ctx.fillRect(1, 1, 1, SIZE - 1);
  },
  // Dark stone curb stone that frames every road edge.
  curb: (ctx, rand) => {
    ctx.fillStyle = '#4a4d54';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#565a62', '#40434a', '#5e626b'], 0.4);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, 0, SIZE, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, SIZE - 2, SIZE, 2);
  },
  // Vermilion lacquer for the sanctuary torii gates.
  crimson: (ctx, rand) => {
    ctx.fillStyle = '#c63a2c';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#d24636', '#b03225', '#dc5644'], 0.35);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 2; y < SIZE; y += 4) ctx.fillRect(0, y, SIZE, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, 0, SIZE, 1);
  },
  grass_top: (ctx, rand) => {
    ctx.fillStyle = '#5f9e46';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#69ab4d', '#548f3e', '#74b656', '#4c8738'], 0.5);
  },
  grass_side: (ctx, rand) => {
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#6e5033', '#82623f'], 0.35);
    ctx.fillStyle = '#5f9e46';
    ctx.fillRect(0, 0, SIZE, 3);
    for (let x = 0; x < SIZE; x += 1) {
      if (rand() < 0.5) ctx.fillRect(x, 3, 1, 1); // jagged grass edge
      if (rand() < 0.25) ctx.fillStyle = '#69ab4d'; else ctx.fillStyle = '#5f9e46';
    }
  },
  dirt: (ctx, rand) => {
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#6e5033', '#82623f', '#5f4629'], 0.45);
  },
  stone: (ctx, rand) => {
    ctx.fillStyle = '#8a8a8e';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#7d7d81', '#96969a', '#717175'], 0.45);
  },
  cobble: (ctx, rand) => {
    ctx.fillStyle = '#6f6f73';
    ctx.fillRect(0, 0, SIZE, SIZE);
    // Irregular stones with dark mortar between them.
    const cells = [[0, 0, 5, 4], [6, 0, 5, 5], [12, 0, 4, 4], [0, 5, 4, 5], [5, 6, 6, 4], [12, 5, 4, 6], [0, 11, 6, 5], [7, 11, 4, 5], [12, 12, 4, 4]];
    for (const [x, y, w, h] of cells) {
      const tone = 0.82 + rand() * 0.22;
      const g = Math.round(138 * tone);
      ctx.fillStyle = `rgb(${g},${g},${g + 3})`;
      ctx.fillRect(x + 1, y + 1, w - 1, h - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(x + 1, y + 1, w - 1, 1);
    }
    speckle(ctx, rand, ['#7a7a7e', '#909094'], 0.12);
  },
  sand: (ctx, rand) => {
    ctx.fillStyle = '#d9c98a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#cfbe7f', '#e3d295', '#c7b576'], 0.4);
  },
  planks: (ctx) => {
    ctx.fillStyle = '#a07a4a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let row = 0; row < 4; row += 1) {
      const y = row * 4;
      ctx.fillStyle = row % 2 === 0 ? '#a87e4e' : '#9a7345';
      ctx.fillRect(0, y, SIZE, 3);
      ctx.fillStyle = '#6f5230';
      ctx.fillRect(0, y + 3, SIZE, 1); // gap between planks
      // nail dots + occasional plank seam
      ctx.fillStyle = '#7d5f38';
      const seam = 3 + ((row * 7) % 9);
      ctx.fillRect(seam, y, 1, 3);
      ctx.fillStyle = '#c19a63';
      ctx.fillRect(1, y + 1, 1, 1);
      ctx.fillRect(14, y + 1, 1, 1);
    }
  },
  darkplanks: (ctx) => {
    ctx.fillStyle = '#6b4f2f';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let row = 0; row < 4; row += 1) {
      const y = row * 4;
      ctx.fillStyle = row % 2 === 0 ? '#705334' : '#65492b';
      ctx.fillRect(0, y, SIZE, 3);
      ctx.fillStyle = '#4a3520';
      ctx.fillRect(0, y + 3, SIZE, 1);
    }
  },
  log_side: (ctx, rand) => {
    ctx.fillStyle = '#6a4c2c';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (let x = 0; x < SIZE; x += 2) {
      ctx.fillStyle = rand() < 0.5 ? '#755431' : '#5f4427';
      ctx.fillRect(x, 0, 1, SIZE);
    }
    ctx.fillStyle = '#4f3a20';
    ctx.fillRect(0, 0, 1, SIZE);
    ctx.fillRect(15, 0, 1, SIZE);
  },
  log_top: (ctx) => {
    ctx.fillStyle = '#a5824f';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = '#7c5f36';
    for (let r = 2; r <= 7; r += 2) {
      ctx.beginPath();
      ctx.arc(8, 8, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
  leaves: (ctx, rand) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#3f7a32';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#356c29', '#4a8c3b', '#2f6124', '#54a044'], 0.55);
    // scattered holes make the canopy read as leaves
    for (let i = 0; i < 10; i += 1) ctx.clearRect(Math.floor(rand() * 16), Math.floor(rand() * 16), 1, 1);
  },
  sakura: (ctx, rand) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#f2a2c4';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#f6b6d2', '#e893b8', '#fcd0e0', '#ff9ecb'], 0.55);
    // petal-shaped holes so the canopy reads as blossoms
    for (let i = 0; i < 8; i += 1) ctx.clearRect(Math.floor(rand() * 16), Math.floor(rand() * 16), 2, 1);
  },
  glass: (ctx) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(190,225,240,0.28)';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(225,245,255,0.75)';
    ctx.fillRect(0, 0, SIZE, 1); ctx.fillRect(0, 15, SIZE, 1);
    ctx.fillRect(0, 0, 1, SIZE); ctx.fillRect(15, 0, 1, SIZE);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(3, 3, 1, 6); ctx.fillRect(3, 3, 5, 1); // glint
  },
  bookshelf: (ctx, rand) => {
    // plank frame with two shelves of book spines
    ctx.fillStyle = '#a07a4a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#6f5230';
    ctx.fillRect(0, 0, SIZE, 2); ctx.fillRect(0, 7, SIZE, 2); ctx.fillRect(0, 14, SIZE, 2);
    const spineColors = ['#b3503f', '#3f6ab3', '#b3973f', '#5fa348', '#8a4fb3', '#b35f8a'];
    for (const shelfY of [2, 9]) {
      let x = 1;
      while (x < 15) {
        const w = 1 + Math.floor(rand() * 2);
        ctx.fillStyle = spineColors[Math.floor(rand() * spineColors.length)];
        ctx.fillRect(x, shelfY, w, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(x, shelfY, w, 1);
        x += w + (rand() < 0.2 ? 1 : 0);
      }
    }
  },
  lantern: (ctx) => {
    ctx.fillStyle = '#2b2b30';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#ffcf7d';
    ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = '#ffe9b8';
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillStyle = '#2b2b30';
    // iron bars
    ctx.fillRect(2, 7, 12, 2); ctx.fillRect(7, 2, 2, 12);
    ctx.fillStyle = '#ffdf9e';
    ctx.fillRect(8, 8, 2, 2);
  },
  water: (ctx, rand) => {
    ctx.fillStyle = '#3f76c9';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#4f86d9';
    for (let y = 0; y < SIZE; y += 4) {
      ctx.fillRect(0, y + Math.floor(rand() * 2), SIZE, 1);
    }
    ctx.fillStyle = '#6fa3e8';
    ctx.fillRect(2, 2, 5, 1); ctx.fillRect(9, 10, 5, 1);
  },
  gold: (ctx, rand) => {
    ctx.fillStyle = '#e8c35a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#f2d27a', '#d4ad43', '#fbe6a4'], 0.35);
    ctx.fillStyle = '#b8912f';
    ctx.fillRect(0, 15, SIZE, 1); ctx.fillRect(15, 0, 1, SIZE);
  },
  emerald: (ctx, rand) => {
    ctx.fillStyle = '#3f8f5f';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#4da371', '#357a51', '#66c48a'], 0.4);
    ctx.fillStyle = '#2c6843';
    ctx.fillRect(0, 15, SIZE, 1); ctx.fillRect(15, 0, 1, SIZE);
  },
  crystal: (ctx) => {
    ctx.fillStyle = 'rgba(120,220,238,0.85)';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = 'rgba(190,250,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(8, 1); ctx.lineTo(14, 8); ctx.lineTo(8, 15); ctx.lineTo(2, 8); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(7, 4, 1, 8); ctx.fillRect(5, 7, 6, 1);
  },
  copper: (ctx, rand) => {
    ctx.fillStyle = '#b87347';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#c88254', '#a56438', '#d29a6e'], 0.4);
    ctx.fillStyle = '#8a5a30';
    ctx.fillRect(0, 7, SIZE, 2);
  },
  portal: (ctx) => {
    ctx.fillStyle = '#0d3a3a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = '#22d3a5';
    for (let y = 2; y < 14; y += 3) ctx.fillRect(2, y + (y % 6 === 2 ? 0 : 1), 12, 1);
    ctx.fillStyle = '#7dfce0';
    ctx.fillRect(4, 5, 2, 1); ctx.fillRect(10, 10, 2, 1);
  },
  // Building banners — a plank plate with a colour stripe, hung over each door.
  banner_a: (ctx) => banner(ctx, '#7fc4ff'),
  banner_s: (ctx) => banner(ctx, '#c9a2ff'),
  banner_g: (ctx) => banner(ctx, '#ffc46b'),
  banner_w: (ctx) => banner(ctx, '#ff8a5f'),
  banner_v: (ctx) => banner(ctx, '#a5e8c3'),
  banner_p: (ctx) => banner(ctx, '#ff9ecb'),
  banner_b: (ctx) => banner(ctx, '#ffe9b0'),
};

function banner(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = '#3a3a40';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = color;
  ctx.fillRect(1, 1, 14, 14);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 7, SIZE, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(1, 1, 14, 1);
}

// ─── Seasonal block variants ─────────────────────────────────────────────────

export type VoxelSeason = 'spring' | 'summer' | 'autumn' | 'winter';

function foliageDraw(colors: string[], holes: number, holeW = 1): Draw {
  return (ctx, rand) => {
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.fillStyle = colors[0]!;
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, colors.slice(1), 0.55);
    for (let i = 0; i < holes; i += 1) {
      ctx.clearRect(Math.floor(rand() * 16), Math.floor(rand() * 16), holeW, 1);
    }
  };
}

function seasonalGrassTop(colors: string[], density = 0.5): Draw {
  return (ctx, rand) => {
    ctx.fillStyle = colors[0]!;
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, colors.slice(1), density);
  };
}

function seasonalGrassSide(topColors: string[]): Draw {
  return (ctx, rand) => {
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(0, 0, SIZE, SIZE);
    speckle(ctx, rand, ['#6e5033', '#82623f'], 0.35);
    ctx.fillStyle = topColors[0]!;
    ctx.fillRect(0, 0, SIZE, 3);
    for (let x = 0; x < SIZE; x += 1) {
      if (rand() < 0.5) ctx.fillRect(x, 3, 1, 1);
      ctx.fillStyle = rand() < 0.25 ? (topColors[1] ?? topColors[0]!) : topColors[0]!;
      if (rand() < 0.35) ctx.fillRect(x, 1, 1, 2);
    }
  };
}

/** Season-specific overrides. Spring uses the base fresh-green / pink art. */
const SEASON_DRAWERS: Record<VoxelSeason, Partial<Record<VoxelTextureId, Draw>>> = {
  spring: {},
  summer: {
    grass_top: seasonalGrassTop(['#4f913f', '#5aa148', '#458236', '#63ad4e']),
    grass_side: seasonalGrassSide(['#4f913f', '#5aa148']),
    leaves: foliageDraw(['#2f7a35', '#3a8c3f', '#276a2d', '#469a48'], 8),
    // Cherry trees turn lush green in summer.
    sakura: foliageDraw(['#357f3a', '#418c42', '#2d7032', '#4d9c4c'], 9, 2),
  },
  autumn: {
    grass_top: seasonalGrassTop(['#9a9448', '#a8a052', '#87813c', '#b3aa5c']),
    grass_side: seasonalGrassSide(['#9a9448', '#a8a052']),
    leaves: foliageDraw(['#c9782c', '#d98a30', '#b86424', '#e8a23a'], 9),
    // Amber / red maple canopy on every sakura tree.
    sakura: foliageDraw(['#d9772a', '#e8902f', '#c45a22', '#f2b044'], 9, 2),
  },
  winter: {
    grass_top: seasonalGrassTop(['#eef4fb', '#f8fbff', '#e2ebf6', '#d9e6f2'], 0.45),
    grass_side: seasonalGrassSide(['#eef4fb', '#d9e6f2']),
    leaves: foliageDraw(['#e6eef6', '#f7fbff', '#cfdde9', '#8fa9b8'], 8),
    sakura: foliageDraw(['#f3f8fd', '#ffffff', '#dce8f2', '#a9bfcf'], 9, 2),
  },
};

const SEASON_SEED: Record<VoxelSeason, number> = { spring: 1, summer: 2, autumn: 3, winter: 4 };
const seasonCache = new Map<string, THREE.CanvasTexture>();

/** Texture for a block in a given season; non-seasonal blocks keep the base art. */
export function seasonVoxelTexture(id: VoxelTextureId, season: VoxelSeason): THREE.CanvasTexture {
  const drawer = SEASON_DRAWERS[season][id];
  if (!drawer) return voxelTexture(id);
  const key = `${season}:${id}`;
  const hit = seasonCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  drawer(ctx, rng((hashId(id) ^ SEASON_SEED[season] * 7919) >>> 0));
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  seasonCache.set(key, tex);
  return tex;
}

const cache = new Map<VoxelTextureId, THREE.CanvasTexture>();

export function voxelTexture(id: VoxelTextureId): THREE.CanvasTexture {
  const hit = cache.get(id);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d canvas unavailable');
  DRAWERS[id](ctx, rng(hashId(id)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(id, tex);
  return tex;
}

function hashId(id: VoxelTextureId): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Release every cached texture (called when the campus unmounts for good). */
export function disposeVoxelTextures(): void {
  cache.forEach((t) => t.dispose());
  cache.clear();
  seasonCache.forEach((t) => t.dispose());
  seasonCache.clear();
}
