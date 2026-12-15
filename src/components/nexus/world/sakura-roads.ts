// ─── Sakura Sanctuary road network ────────────────────────────────────────────
// Derived, deterministic layer on top of the base road rectangles in
// world-layout: one vermilion approach torii per shrine, its topic plaque,
// resting benches at the plaza crossroads and the stone lantern rhythm.

import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { BUILDINGS, BUILDING_IDS, ROADS, inRoad, isCurb, isPaved } from './world-layout';

export interface ApproachGate {
  building: BuildingId;
  /** Gate centre on the approach road. */
  x: number;
  z: number;
  /** True when the door faces east/west (road runs along x). */
  alongX: boolean;
  /** Pillar offset from the road centre line. */
  pillarOffset: number;
  /** Lintel half-span. */
  lintelOffset: number;
  /** Exterior topic plaque text. */
  topic: string;
}

const TOPICS: Record<BuildingId, string> = {
  observatory: 'ANALYTICS',
  sanctum: 'AI COACH',
  guildhall: 'TIMETABLE',
  workshop: 'TASKS & HABITS',
  vault: 'NOTES VAULT',
  boutique: 'SETTINGS',
  pavilion: 'BREAK PAVILION',
  tower: 'FOCUS CLOCK',
};

/** Road width perpendicular to a gate position (from the base road rects). */
function roadWidthAt(x: number, z: number, alongX: boolean): number {
  for (const r of ROADS) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) {
      if (alongX) {
        if (r.x0 !== r.x1 && r.z0 === r.z1 && r.z0 === z) return r.x1 - r.x0 + 1;
        if (r.x0 === r.x1) return r.z1 - r.z0 + 1; // crossing a branch
      } else {
        if (r.z0 === r.z1) return r.x1 - r.x0 + 1;
      }
    }
  }
  return 3;
}

function buildApproachGate(id: BuildingId): ApproachGate {
  const b = BUILDINGS[id];
  const dx = b.door.x - b.x;
  const dz = b.door.z - b.z;
  const alongX = Math.abs(dx) >= Math.abs(dz);
  const sx = Math.sign(dx) || 1;
  const sz = Math.sign(dz) || 1;
  // Step four blocks out from the door, along the approach road.
  const x = Math.round(b.door.x + (alongX ? sx * 4 : 0));
  const z = Math.round(b.door.z + (alongX ? 0 : sz * 4));
  const width = roadWidthAt(x, z, alongX);
  const pillarOffset = Math.max(2, Math.floor(width / 2) + 2);
  return {
    building: id,
    x,
    z,
    alongX,
    pillarOffset,
    lintelOffset: pillarOffset + 1,
    topic: TOPICS[id],
  };
}

/** One torii gate framing every shrine approach walkway. */
export const APPROACH_GATES: ApproachGate[] = BUILDING_IDS.map(buildApproachGate);

/** Topic plaque texts, exposed for HUD signage and tests. */
export const TOPIC_PLAQUES: Record<BuildingId, string> = TOPICS;

/** Resting benches just outside the plaza corners, beside the avenues. */
export const BENCH_SPOTS: { x: number; z: number }[] = [
  { x: 13, z: 5 }, { x: -13, z: 5 }, { x: 5, z: 13 }, { x: -5, z: 13 },
  { x: 13, z: -5 }, { x: -13, z: -5 }, { x: 5, z: -13 }, { x: -5, z: -13 },
].filter((p) => !isPaved(p.x, p.z) && !isCurb(p.x, p.z) && !inRoad(p.x, p.z));

/** Kerb-side lantern rhythm at every crossroads (deduped, kept off roads). */
export const CROSSROAD_LANTERNS: { x: number; z: number }[] = [
  { x: 23, z: 4 }, { x: 29, z: 4 }, { x: 23, z: -4 }, { x: 29, z: -4 },
  { x: -20, z: 4 }, { x: -28, z: 4 }, { x: -20, z: -4 }, { x: -28, z: -4 },
  { x: 4, z: 23 }, { x: 4, z: 29 }, { x: -4, z: 23 }, { x: -4, z: 29 },
  { x: 4, z: -23 }, { x: 4, z: -29 }, { x: -4, z: -23 }, { x: -4, z: -29 },
].filter((p) => !isPaved(p.x, p.z) && !isCurb(p.x, p.z) && !inRoad(p.x, p.z));
