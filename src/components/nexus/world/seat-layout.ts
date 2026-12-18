// ─── Interactive seats inside every shrine and the Break Pavilion ─────────────
// Pure data shared by the 3D seat meshes, the proximity prompt, the seated
// player controller and the presence broadcast. Each seat sits inside the
// building's own footprint facing its interior desk, with a safe standing cell
// closer to the doorway. Coordinates are world-space block centres.

import { BUILDINGS, BUILDING_IDS } from './world-layout';
import type { BuildingId } from '@/lib/nexus/campus-evolution';

export type SeatKind = 'cushion' | 'chair' | 'bench';

export interface SeatDef {
  id: string;
  building: BuildingId;
  /** Seat surface position — the player's feet while seated. */
  x: number;
  y: number;
  z: number;
  /** Facing yaw (model forward is +Z; yaw = atan2(fx, fz)). */
  yaw: number;
  /** Safe floor point to stand up onto. */
  standX: number;
  standZ: number;
  /** Interior desk / screen position in front of the seat. */
  deskX: number;
  deskZ: number;
  kind: SeatKind;
  label: string;
}

function buildSeats(): SeatDef[] {
  const out: SeatDef[] = [];
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const ddx = b.x - b.door.x;
    const ddz = b.z - b.door.z;
    const dl = Math.hypot(ddx, ddz) || 1;
    const ix = ddx / dl; // inward (toward building centre)
    const iz = ddz / dl;
    const lx = -iz; // lateral (right of the inward axis)
    const lz = ix;
    const yaw = Math.atan2(ix, iz);
    const lateral = id === 'pavilion' ? 1.4 : 1.05;
    const depth = id === 'pavilion' ? 2.2 : 1.85;
    const sides: [number, string][] = [[-1, 'left'], [1, 'right']];
    for (const [side, tag] of sides) {
      const sx = b.door.x + ix * depth + lx * lateral * side;
      const sz = b.door.z + iz * depth + lz * lateral * side;
      // Stand up beside / slightly on the door side of the seat.
      const px = b.door.x + ix * (depth - 1.05) + lx * lateral * side;
      const pz = b.door.z + iz * (depth - 1.05) + lz * lateral * side;
      out.push({
        id: `${id}-${tag}`,
        building: id,
        x: Math.round(sx * 100) / 100,
        y: b.ground + 1,
        z: Math.round(sz * 100) / 100,
        yaw,
        standX: Math.round(px * 100) / 100,
        standZ: Math.round(pz * 100) / 100,
        deskX: b.door.x + ix * (depth + 1.15) + lx * lateral * side,
        deskZ: b.door.z + iz * (depth + 1.15) + lz * lateral * side,
        kind: id === 'pavilion' ? 'bench' : id === 'tower' ? 'chair' : 'cushion',
        label: b.prompt,
      });
    }
  }
  return out;
}

export const SEATS: SeatDef[] = buildSeats();

/** Nearest seat within `radius` blocks of a world point. */
export function nearestSeat(x: number, z: number, radius = 1.9): SeatDef | null {
  let best: SeatDef | null = null;
  let bestD = radius * radius;
  for (const s of SEATS) {
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

export function seatById(id: string | null | undefined): SeatDef | null {
  return SEATS.find((s) => s.id === id) ?? null;
}
