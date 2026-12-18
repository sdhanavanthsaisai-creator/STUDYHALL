// ─── World shader preset tuning ──────────────────────────────────────────────
// Pure rules for the Classic / Realistic visual presets. Kept renderer-free so
// tests can check the phone caps without a WebGL context.

export type WorldShaderPreset = 'classic' | 'realistic';

export interface ShaderDeviceInput {
  compact: boolean;
  touch: boolean;
  dpr: number;
}

export interface WorldShaderTuning {
  preset: WorldShaderPreset;
  realistic: boolean;
  /** Directional sunlight / moonlight cast shadows. */
  shadows: boolean;
  /** Shadow map edge in pixels (0 when shadows are off). */
  shadowMapSize: number;
  /** Highest pixel ratio the canvas should use for this preset. */
  maxDpr: number;
  fogNear: number;
  fogFar: number;
  exposure: number;
  /** Use MeshStandardMaterial for solid blocks (desktop only). */
  highDetailMaterials: boolean;
  /** Extra warm point lights placed on real lantern blocks. */
  lanternLights: number;
  /** False under reduce3d, motion off or prefers-reduced-motion. */
  animate: boolean;
}

/**
 * Resolve one preset for this device. Classic keeps the existing look and
 * pixel-ratio cap. Realistic lowers the phone pixel ratio and shadow map so the
 * richer lighting cannot tank phone FPS.
 */
export function resolveWorldShaderTuning(
  preset: WorldShaderPreset,
  device: ShaderDeviceInput,
  calmMotion = false,
): WorldShaderTuning {
  const light = device.compact || device.touch;
  if (preset !== 'realistic') {
    return {
      preset: 'classic',
      realistic: false,
      shadows: false,
      shadowMapSize: 0,
      maxDpr: device.dpr,
      fogNear: 48,
      fogFar: 95,
      exposure: 1,
      highDetailMaterials: false,
      lanternLights: 0,
      animate: !calmMotion,
    };
  }
  return {
    preset: 'realistic',
    realistic: true,
    shadows: true,
    shadowMapSize: light ? 512 : 1024,
    maxDpr: light ? Math.min(device.dpr, 1.5) : device.dpr,
    fogNear: light ? 30 : 34,
    fogFar: light ? 90 : 104,
    exposure: light ? 1.05 : 1.1,
    highDetailMaterials: !light,
    lanternLights: light ? 1 : 2,
    animate: !calmMotion,
  };
}

export interface LanternPoint {
  x: number;
  y: number;
  z: number;
}

/**
 * Pick a few evenly spread lanterns for warm point lights. Anchored near the
 * plaza mouths and the north avenue so the glow is visible from spawn instead
 * of hiding on the far coast.
 */
export function pickLanternLights(lanterns: LanternPoint[], count: number): LanternPoint[] {
  if (count <= 0 || lanterns.length === 0) return [];
  const anchors = [
    { x: -9, z: 8 },
    { x: 9, z: 8 },
    { x: 0, z: -24 },
  ];
  const picked: LanternPoint[] = [];
  for (const anchor of anchors) {
    if (picked.length >= Math.min(count, lanterns.length)) break;
    let best: LanternPoint | null = null;
    let bestDist = Infinity;
    for (const l of lanterns) {
      if (picked.includes(l)) continue;
      const d = (l.x - anchor.x) ** 2 + (l.z - anchor.z) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = l;
      }
    }
    if (best) picked.push(best);
  }
  return picked;
}
