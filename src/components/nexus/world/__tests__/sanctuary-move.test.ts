import { describe, expect, test } from 'bun:test';
import {
  decorationRect, findDecorationAt, occupiedRectangles, validateDecoration,
  type DecorationPlacement,
} from '@/lib/nexus/sanctuary-expansion';

const lantern: DecorationPlacement = { id: 'deco-a', type: 'lantern_pair', x: 20, z: 14, rotation: 0 };
const grove: DecorationPlacement = { id: 'deco-b', type: 'sakura_grove', x: 30, z: 20, rotation: 0 };

describe('sanctuary decoration move helpers', () => {
  test('finds the placed decoration under a snapped ground cell', () => {
    const placed = [lantern, grove];
    expect(findDecorationAt(placed, 20, 14)?.id).toBe('deco-a');
    expect(findDecorationAt(placed, 21, 14)?.id).toBe('deco-a'); // footprint is 3 wide
    expect(findDecorationAt(placed, 24, 14)).toBeNull();
    expect(findDecorationAt(placed, 30, 20)?.id).toBe('deco-b');
    expect(findDecorationAt([], 20, 14)).toBeNull();
  });

  test('footprint follows rotation', () => {
    const flat = decorationRect(lantern);
    expect(flat).toMatchObject({ x0: 19, x1: 21, z0: 14, z1: 14 });
    const turned = decorationRect({ ...lantern, rotation: 1 });
    expect(turned).toMatchObject({ x0: 20, x1: 20, z0: 13, z1: 15 });
  });

  test('a picked-up decoration does not block its own move', () => {
    const occupied = occupiedRectangles({}, [lantern, grove]);
    // Without ignore: moving one cell lands in the 1-cell gap and overlaps itself.
    expect(validateDecoration('lantern_pair', 21, 14, 0, ['east'], occupied).ok).toBe(false);
    // With its own id ignored: the old spot is free, so the move is valid.
    expect(validateDecoration('lantern_pair', 21, 14, 0, ['east'], occupied, lantern.id).ok).toBe(true);
    // Same cell is a valid no-op drop.
    expect(validateDecoration('lantern_pair', 20, 14, 0, ['east'], occupied, lantern.id).ok).toBe(true);
  });

  test('moving still blocks shrines, roads, locked plots and other props', () => {
    const occupied = occupiedRectangles({}, [lantern, grove]);
    expect(validateDecoration('lantern_pair', 30, 20, 0, ['east'], occupied, lantern.id).ok).toBe(false);
    expect(validateDecoration('lantern_pair', 0, -20, 0, ['east'], occupied, lantern.id).ok).toBe(false);
    expect(validateDecoration('lantern_pair', 20, 14, 0, ['courtyard'], occupied, lantern.id).ok).toBe(false);
  });
});
