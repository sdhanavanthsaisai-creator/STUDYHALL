import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  STREAK_TICK_MS,
  emitStreakTick,
  getStreakTickSnapshot,
  subscribeStreakTick,
  type StreakTickEvent,
} from '@/lib/nexus/streak-bus';

const BASE: Omit<StreakTickEvent, 'seq'> = {
  date: '2026-12-11',
  count: 10,
  best: 10,
  tier: 'steady',
  milestone: null,
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Wait past the whole loud window, so the bus is empty again. */
const settle = () => wait(STREAK_TICK_MS + 150);

// The bus reads `document.hidden`. Bun has no DOM, so stand one in.
let hidden = false;
const fakeDocument = {
  get hidden() {
    return hidden;
  },
};

beforeAll(() => {
  (globalThis as unknown as { document?: unknown }).document = fakeDocument;
});

afterAll(async () => {
  hidden = false;
  await settle();
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('streak tick bus', () => {
  test('holds one event at a time and replaces it on the next tick', async () => {
    hidden = false;
    const seen: (StreakTickEvent | null)[] = [];
    const off = subscribeStreakTick(() => seen.push(getStreakTickSnapshot()));

    emitStreakTick({ ...BASE, count: 9 });
    const first = getStreakTickSnapshot();
    expect(first).not.toBeNull();
    expect(first!.count).toBe(9);

    emitStreakTick({ ...BASE, count: 10 });
    const second = getStreakTickSnapshot();
    expect(second).not.toBeNull();
    expect(second!.count).toBe(10);
    // A new tick bumps the sequence, so it is a new animation, not the old one.
    expect(second!.seq).toBeGreaterThan(first!.seq);
    // One listener call per tick, and never a queue of two events.
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(second);
    expect(seen[0]).not.toEqual(second);

    off();
    await settle();
    expect(getStreakTickSnapshot()).toBeNull();
  });

  test('clears the event when its window ends', async () => {
    hidden = false;
    emitStreakTick({ ...BASE });
    expect(getStreakTickSnapshot()).not.toBeNull();

    await wait(STREAK_TICK_MS - 300);
    expect(getStreakTickSnapshot()).not.toBeNull();

    await wait(450);
    expect(getStreakTickSnapshot()).toBeNull();
  });

  test('a second tick moves the window instead of clearing early', async () => {
    hidden = false;
    emitStreakTick({ ...BASE, count: 10 });
    await wait(1200);

    // Still inside the first window when the next tick lands.
    emitStreakTick({ ...BASE, count: 11 });
    await wait(1200);

    // The first window would have ended by now; the second one must hold.
    const live = getStreakTickSnapshot();
    expect(live).not.toBeNull();
    expect(live!.count).toBe(11);

    await wait(1300);
    expect(getStreakTickSnapshot()).toBeNull();
  });

  test('emits nothing while the tab is hidden', async () => {
    hidden = true;
    let calls = 0;
    const off = subscribeStreakTick(() => {
      calls += 1;
    });

    emitStreakTick({ ...BASE, count: 12 });
    expect(getStreakTickSnapshot()).toBeNull();
    expect(calls).toBe(0);

    // Back in view, the next tick works at once.
    hidden = false;
    emitStreakTick({ ...BASE, count: 13 });
    expect(getStreakTickSnapshot()!.count).toBe(13);
    expect(calls).toBe(1);

    off();
    await settle();
    expect(getStreakTickSnapshot()).toBeNull();
  });

  test('a hidden tab arms no timer and does not replay on return', async () => {
    hidden = true;
    let calls = 0;
    const off = subscribeStreakTick(() => {
      calls += 1;
    });

    emitStreakTick({ ...BASE, count: 12 });

    // Nothing arrives when the loud window would have ended.
    await wait(STREAK_TICK_MS + 150);
    expect(calls).toBe(0);
    expect(getStreakTickSnapshot()).toBeNull();

    hidden = false;
    await wait(300);
    expect(calls).toBe(0);
    expect(getStreakTickSnapshot()).toBeNull();

    off();
  });
});
