// ─── Reserved sponsor / ad banner slots (placeholders only) ───────────────────
// No network calls, no ad SDK, no tracking and no clickable redirects live
// here. Each entry reserves a wooden billboard stand around the expanded
// outer ring road so a future sponsor image can be plugged in without touching
// the world generator. Positions sit on the perimeter lawn, clear of doors,
// road mouths, camera orbit and the central sightline.

export interface ReservedAdSlot {
  id: string;
  /** World-space centre of the billboard frame (x, y, z) in blocks. */
  position: [number, number, number];
  /** Facing rotation around Y in radians (the board face points along +Z before rotation). */
  rotation: number;
  width: number;
  height: number;
  /** Neutral placeholder caption shown on the blank canvas. */
  label: string;
}

export const AD_SLOTS: ReservedAdSlot[] = [
  { id: 'ad-north-west', position: [-30, 2, -64.5], rotation: 0, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-north-east', position: [30, 2, -64.5], rotation: 0, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-east-north', position: [64.5, 2, -28], rotation: -Math.PI / 2, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-east-south', position: [64.5, 2, 24], rotation: -Math.PI / 2, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-south-east', position: [30, 2, 64.5], rotation: Math.PI, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-south-west', position: [-30, 2, 64.5], rotation: Math.PI, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-west-south', position: [-64.5, 2, 0], rotation: Math.PI / 2, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
  { id: 'ad-west-north', position: [-64.5, 2, -28], rotation: Math.PI / 2, width: 4.4, height: 2.2, label: 'Ad / Sponsor Space' },
];
