import { describe, expect, test } from 'bun:test';
import { pickLanternLights, resolveWorldShaderTuning } from '../shader-preset';

const desktop = { compact: false, touch: false, dpr: 2 };
const phone = { compact: true, touch: true, dpr: 3 };

describe('world shader presets', () => {
  test('classic keeps the existing renderer budget', () => {
    const t = resolveWorldShaderTuning('classic', desktop);
    expect(t.realistic).toBe(false);
    expect(t.shadows).toBe(false);
    expect(t.maxDpr).toBe(2);
    expect(t.fogNear).toBe(48);
    expect(t.lanternLights).toBe(0);
  });

  test('realistic desktop enables shadows and standard materials', () => {
    const t = resolveWorldShaderTuning('realistic', desktop);
    expect(t.realistic).toBe(true);
    expect(t.shadows).toBe(true);
    expect(t.shadowMapSize).toBe(1024);
    expect(t.maxDpr).toBe(2);
    expect(t.highDetailMaterials).toBe(true);
    expect(t.lanternLights).toBe(2);
  });

  test('realistic phone caps dpr at 1.5x, lower shadow size and extra lights', () => {
    const t = resolveWorldShaderTuning('realistic', phone);
    expect(t.realistic).toBe(true);
    expect(t.shadows).toBe(true);
    expect(t.shadowMapSize).toBe(512);
    expect(t.maxDpr).toBe(1.5);
    expect(t.highDetailMaterials).toBe(false);
    expect(t.lanternLights).toBe(1);
    expect(t.fogFar).toBeLessThan(104);
  });

  test('calm motion freezes preset animation', () => {
    expect(resolveWorldShaderTuning('realistic', desktop, true).animate).toBe(false);
    expect(resolveWorldShaderTuning('realistic', desktop, false).animate).toBe(true);
  });

  test('lantern light picker returns distinct nearby lanterns', () => {
    const lanterns = [
      { x: 60, y: 3, z: 60 },
      { x: -8, y: 4, z: 9 },
      { x: 10, y: 4, z: 7 },
      { x: 1, y: 4, z: -25 },
    ];
    const two = pickLanternLights(lanterns, 2);
    expect(two).toHaveLength(2);
    expect(new Set(two).size).toBe(2);
    expect(two).toContain(lanterns[1]);
    expect(pickLanternLights([], 2)).toEqual([]);
  });
});
