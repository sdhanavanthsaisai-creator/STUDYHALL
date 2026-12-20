'use client';

// ─── Full Sanctuary Map modal ────────────────────────────────────────────────
// Opened from the HUD minimap / Map button. Draws live roads, cherry avenues,
// unlocked vs. locked land terraces (with requirements), shrines with safe
// status pills, the player arrow and remote friend pins. Clicking a stone road
// walks there via A* along the roads; selecting a shrine offers Walk Here and
// Fast Travel to its entrance. Esc, the backdrop and the × button all close it.

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { Footprints, Lock, Map as MapIcon, Navigation, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useNexus } from '@/lib/nexus/store';
import { useIsland } from '@/lib/nexus/island-store';
import { useSanctuary } from '@/lib/nexus/sanctuary-store';
import { clickTone } from '@/lib/nexus/feedback';
import type { StudyRoomApi } from '@/lib/nexus/world-multiplayer';
import type { BuildingId } from '@/lib/nexus/campus-evolution';
import { buildingFootprint, TERRACES } from '@/lib/nexus/sanctuary-expansion';
import {
  AMPHITHEATER, BUILDINGS, BUILDING_IDS, LAKE, PLAZA_HALF, ROADS, SAKURA_GARDEN, SKY_BRIDGE,
  WORLD_HALF, isPaved, sakuraRowPositions,
} from './world-layout';
import { TOPIC_PLAQUES } from './sakura-roads';
import { useCampusState } from './use-campus';
import { findPath, getActiveWorld } from './voxel-world';
import { playerRef, useWorldUI } from './world-store';

const MAP_SIZE = 1000;
const MAP_PAD = 6;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const SPAN = WORLD_HALF * 2 + MAP_PAD * 2;
const MAP_MIN = -WORLD_HALF - MAP_PAD;

function w2m(v: number): number {
  return ((v - MAP_MIN) / SPAN) * MAP_SIZE;
}
function m2w(v: number): number {
  return MAP_MIN + (v / MAP_SIZE) * SPAN;
}
function r2m(r: number): number {
  return (r / SPAN) * MAP_SIZE;
}
function tierAccent(tier: number): string {
  return tier >= 4 ? '#6fd6e8' : tier === 3 ? '#e8c35a' : tier === 2 ? '#b9c4c9' : '#cf9560';
}
function tierName(tier: number): string {
  return tier >= 4 ? 'Imperial' : tier === 3 ? 'Grand' : tier === 2 ? 'Expanded' : 'Compact';
}
function sanitizeLabel(value: string | null | undefined, max = 16): string {
  const cleaned = (value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function findShrineAt(x: number, z: number): BuildingId | null {
  let best: BuildingId | null = null;
  let bestD = Infinity;
  for (const id of BUILDING_IDS) {
    const b = BUILDINGS[id];
    const hit = Math.max(b.w, b.d) / 2 + 2.6;
    const d = Math.hypot(x - b.x, z - b.z);
    const doorD = Math.hypot(x - b.door.x, z - b.door.z);
    const score = Math.min(d - hit, doorD - 3.2);
    if (score <= 0 && score < bestD) {
      bestD = score;
      best = id;
    }
  }
  return best;
}

/** Nearest stone/paved cell to a world point, or null when far from any road. */
function nearestPavedPoint(x: number, z: number): { x: number; z: number } | null {
  const cx = Math.round(x);
  const cz = Math.round(z);
  if (Math.abs(cx) <= WORLD_HALF && Math.abs(cz) <= WORLD_HALF && isPaved(cx, cz)) {
    return { x: cx, z: cz };
  }
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  for (let dx = -3; dx <= 3; dx += 1) {
    for (let dz = -3; dz <= 3; dz += 1) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (Math.abs(nx) > WORLD_HALF || Math.abs(nz) > WORLD_HALF || !isPaved(nx, nz)) continue;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = { x: nx, z: nz };
      }
    }
  }
  return best;
}

export default function SanctuaryMapModal({ peers = [] }: { peers?: StudyRoomApi['peerList'] }) {
  const mapOpen = useWorldUI((s) => s.mapOpen);
  const setMapOpen = useWorldUI((s) => s.setMapOpen);
  const setWalkPath = useWorldUI((s) => s.setWalkPath);
  const campus = useCampusState();
  const unlockedTerraces = useSanctuary((s) => s.unlockedTerraces);
  const buildingLevels = useNexus((s) => s.buildingLevels);
  const sessionCount = useNexus((s) => s.sessions.length);
  const openTaskCount = useNexus((s) => s.tasks.filter((t) => t.status !== 'done').length);
  const noteCount = useNexus((s) => s.notes.length);
  const classCount = useNexus((s) => s.timetable.events.length);
  const coins = useNexus((s) => s.wardrobe.coins);
  const pomoPhase = useIsland((s) => s.pomo.phase);

  const [selected, setSelected] = useState<BuildingId | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [zoomUi, setZoomUi] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Map zoom + pan. The transform is applied to the canvas element itself, so
  // eventToWorld (which reads the transformed bounding box) stays accurate.
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{ id: number; sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number; mx: number; my: number; px: number; py: number } | null>(null);
  const pinchUsedRef = useRef(false);

  const unlockedSet = useMemo(() => new Set<string>(unlockedTerraces), [unlockedTerraces]);
  const isBreak = pomoPhase === 'break' || pomoPhase === 'longBreak';

  const tierOf = useCallback(
    (id: BuildingId): number => Math.max(1, Math.min(5, Math.round(buildingLevels?.[id] ?? 1))),
    [buildingLevels],
  );

  const statusOf = useCallback((id: BuildingId): string => {
    switch (id) {
      case 'observatory': return `${sessionCount} session${sessionCount === 1 ? '' : 's'} logged`;
      case 'sanctum': return pomoPhase === 'focus' ? 'Quiet · focus in progress' : 'AI Coach ready';
      case 'guildhall': return `${classCount} class${classCount === 1 ? '' : 'es'} planned`;
      case 'workshop': return `${openTaskCount} task${openTaskCount === 1 ? '' : 's'} open`;
      case 'vault': return `${noteCount} note${noteCount === 1 ? '' : 's'} saved`;
      case 'boutique': return `${coins.toLocaleString()} Focus Coins`;
      case 'pavilion': return isBreak ? 'Break live now' : pomoPhase === 'focus' ? 'Break after focus' : 'Hangout ready';
      case 'tower': return pomoPhase === 'focus' ? 'Focus timer running' : isBreak ? 'Break timer running' : 'Focus timer ready';
      default: return 'Open';
    }
  }, [sessionCount, classCount, openTaskCount, noteCount, coins, pomoPhase, isBreak]);

  // ── Zoom / pan helpers ────────────────────────────────────────────────────
  const clampPan = useCallback((z: number, px: number, py: number) => {
    const c = canvasRef.current;
    const w = c?.clientWidth ?? 0;
    const h = c?.clientHeight ?? 0;
    const mx = ((z - 1) / 2) * w;
    const my = ((z - 1) / 2) * h;
    return { x: Math.max(-mx, Math.min(mx, px)), y: Math.max(-my, Math.min(my, py)) };
  }, []);

  const applyTransform = useCallback((z: number, panX: number, panY: number) => {
    const zz = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    const p = clampPan(zz, panX, panY);
    zoomRef.current = zz;
    panRef.current = p;
    const c = canvasRef.current;
    if (c) c.style.transform = `translate(${p.x}px, ${p.y}px) scale(${zz})`;
    setZoomUi(zz);
  }, [clampPan]);

  const zoomBy = useCallback((factor: number) => {
    const current = zoomRef.current;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current * factor));
    if (Math.abs(next - current) < 0.001) return;
    const ratio = next / current;
    applyTransform(next, panRef.current.x * ratio, panRef.current.y * ratio);
  }, [applyTransform]);

  /** Back to the full-island view and clear any half-finished gesture. */
  const resetView = useCallback(() => {
    pointersRef.current.clear();
    dragRef.current = null;
    pinchRef.current = null;
    pinchUsedRef.current = false;
    applyTransform(1, 0, 0);
  }, [applyTransform]);

  const close = useCallback(() => {
    resetView();
    setMapOpen(false);
    setHint(null);
    clickTone('wood');
  }, [resetView, setMapOpen]);

  const walkTo = useCallback((x: number, z: number) => {
    const world = getActiveWorld();
    const route = world ? findPath(world, playerRef.x, playerRef.z, x, z) : null;
    setWalkPath(route && route.length > 0 ? route : [{ x, z }]);
    resetView();
    setMapOpen(false);
    setHint(null);
    clickTone('glass');
  }, [resetView, setMapOpen, setWalkPath]);

  const walkToShrine = useCallback((id: BuildingId) => {
    const door = BUILDINGS[id].door;
    walkTo(door.x, door.z);
  }, [walkTo]);

  const fastTravel = useCallback((id: BuildingId) => {
    const door = BUILDINGS[id].door;
    useWorldUI.getState().setWalkPath(null);
    useWorldUI.getState().fastTravelTo(door.x, door.z);
    useWorldUI.getState().resetView();
    resetView();
    setMapOpen(false);
    setHint(null);
    clickTone('glass');
  }, [resetView, setMapOpen]);

  // Modal lifecycle: Esc closes, background scroll locks, focus moves to ×.
  useEffect(() => {
    if (!mapOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        resetView();
        setMapOpen(false);
        setHint(null);
        clickTone('wood');
      }
    };
    window.addEventListener('keydown', onKey, true);
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey, true);
      window.clearTimeout(focusTimer);
    };
  }, [mapOpen, resetView, setMapOpen]);

  const eventToWorld = (e: MouseEvent<HTMLCanvasElement> | PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * MAP_SIZE;
    const pz = ((e.clientY - rect.top) / rect.height) * MAP_SIZE;
    return { x: m2w(px), z: m2w(pz) };
  };

  // Desktop mouse wheel zooms the map.
  useEffect(() => {
    if (!mapOpen) return;
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [mapOpen, zoomBy]);

  const tapAtWorld = (e: PointerEvent<HTMLCanvasElement>) => {
    const { x, z } = eventToWorld(e);
    if (Math.abs(x) > WORLD_HALF + 2 || Math.abs(z) > WORLD_HALF + 2) {
      setHint('Pick a stone road or a shrine inside the island.');
      return;
    }
    const shrine = findShrineAt(x, z);
    if (shrine) {
      setSelected(shrine);
      setHint(null);
      clickTone('wood');
      return;
    }
    const road = nearestPavedPoint(x, z);
    if (!road) {
      setHint('Pick a stone road or a shrine.');
      return;
    }
    walkTo(road.x, road.z);
  };

  const onCanvasDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture */ }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const count = pointersRef.current.size;
    if (count === 1) {
      dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, px: panRef.current.x, py: panRef.current.y, moved: false };
      pinchRef.current = null;
      pinchUsedRef.current = false;
    } else if (count === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      pinchRef.current = {
        dist: Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)),
        zoom: zoomRef.current,
        mx: (a!.x + b!.x) / 2,
        my: (a!.y + b!.y) / 2,
        px: panRef.current.x,
        py: panRef.current.y,
      };
      pinchUsedRef.current = true;
      if (dragRef.current) dragRef.current.moved = true;
    }
  };

  const onCanvasMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (prev) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Two fingers: pinch to zoom and drag the midpoint to pan.
      if (pointersRef.current.size >= 2 && pinchRef.current) {
        const [a, b] = Array.from(pointersRef.current.values());
        const dist = Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y));
        const pin = pinchRef.current;
        const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pin.zoom * (dist / pin.dist)));
        const ratio = z / pin.zoom;
        const mx = (a!.x + b!.x) / 2;
        const my = (a!.y + b!.y) / 2;
        applyTransform(z, pin.px * ratio + (mx - pin.mx), pin.py * ratio + (my - pin.my));
        return;
      }
      // One finger: drag to pan while zoomed in.
      const d = dragRef.current;
      if (d && d.id === e.pointerId) {
        const dx = e.clientX - d.sx;
        const dy = e.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) > 8) d.moved = true;
        if (d.moved) {
          if (zoomRef.current > 1) applyTransform(zoomRef.current, d.px + dx, d.py + dy);
          return;
        }
      }
    }
    if (e.pointerType === 'mouse') {
      const { x, z } = eventToWorld(e);
      const hit = findShrineAt(x, z) !== null || nearestPavedPoint(x, z) !== null;
      e.currentTarget.style.cursor = zoomRef.current > 1 ? 'grab' : hit ? 'pointer' : 'default';
    }
  };

  const onCanvasUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const tracked = pointersRef.current.has(e.pointerId);
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const d = dragRef.current;
    const isTap = e.type === 'pointerup' && tracked && d && d.id === e.pointerId && !d.moved && !pinchUsedRef.current;
    if (d && d.id === e.pointerId) dragRef.current = null;
    if (isTap) tapAtWorld(e);
    if (pointersRef.current.size === 1) {
      // A finger left after a pinch or drag only pans; it never taps.
      const rest = Array.from(pointersRef.current.entries())[0]!;
      dragRef.current = { id: rest[0], sx: rest[1].x, sy: rest[1].y, px: panRef.current.x, py: panRef.current.y, moved: true };
    }
    if (pointersRef.current.size === 0) pinchUsedRef.current = false;
  };

  const onCanvasLeave = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(e.pointerId)) e.currentTarget.style.cursor = zoomRef.current > 1 ? 'grab' : 'pointer';
  };

  // Live canvas rendering (throttled to ~20 fps; player arrow animates live).
  useEffect(() => {
    if (!mapOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = 0;
    const treePoints = sakuraRowPositions();

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 50) return;
      last = t;

      const S = MAP_SIZE;
      const islandX = w2m(-WORLD_HALF);
      const islandY = w2m(-WORLD_HALF);
      const islandSize = w2m(WORLD_HALF) - w2m(-WORLD_HALF);

      const roundRect = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
      };
      const tag = (text: string, cx: number, cy: number, bg: string, fg: string, size = 22) => {
        ctx.font = `700 ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
        const tw = ctx.measureText(text).width;
        const bw = tw + 26;
        const bh = size + 14;
        const tx = Math.max(8, Math.min(S - bw - 8, cx - bw / 2));
        const ty = Math.max(8, Math.min(S - bh - 8, cy));
        ctx.fillStyle = bg;
        roundRect(tx, ty, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, tx + bw / 2, ty + bh / 2 + 1);
      };

      // Ocean backdrop.
      ctx.clearRect(0, 0, S, S);
      ctx.fillStyle = '#163a52';
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 2;
      for (let i = 0; i < S; i += 46) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(S, i);
        ctx.stroke();
      }

      // Island body + soft rim.
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      roundRect(islandX + 8, islandY + 12, islandSize, islandSize, 86);
      ctx.fill();
      ctx.fillStyle = '#4e8759';
      roundRect(islandX, islandY, islandSize, islandSize, 82);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Everything terrain-like stays inside the island silhouette.
      ctx.save();
      roundRect(islandX, islandY, islandSize, islandSize, 82);
      ctx.clip();

      // Land terraces: unlocked = soft pink lawn tint; locked = hatched shade.
      for (const tr of TERRACES) {
        const open = unlockedSet.has(tr.id);
        const rx = w2m(tr.x0);
        const ry = w2m(tr.z0);
        const rw = w2m(tr.x1 + 1) - rx;
        const rh = w2m(tr.z1 + 1) - ry;
        if (open) {
          ctx.fillStyle = 'rgba(255,178,212,0.10)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = 'rgba(255,190,218,0.55)';
          ctx.lineWidth = 3;
          ctx.setLineDash([12, 9]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
        } else {
          ctx.save();
          ctx.beginPath();
          ctx.rect(rx, ry, rw, rh);
          ctx.clip();
          ctx.fillStyle = 'rgba(5,10,18,0.34)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.lineWidth = 3;
          for (let d = -rh; d < rw + rh; d += 26) {
            ctx.beginPath();
            ctx.moveTo(rx + d, ry + rh);
            ctx.lineTo(rx + d + rh, ry);
            ctx.stroke();
          }
          ctx.restore();
          ctx.strokeStyle = 'rgba(255,255,255,0.42)';
          ctx.lineWidth = 3;
          ctx.setLineDash([10, 8]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
        }
      }

      // Lagoon.
      ctx.fillStyle = '#3c86b0';
      ctx.beginPath();
      ctx.arc(w2m(LAKE.x), w2m(LAKE.z), r2m(LAKE.radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,235,255,0.65)';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Plaza.
      ctx.fillStyle = '#d8d1bd';
      ctx.fillRect(w2m(-PLAZA_HALF), w2m(-PLAZA_HALF), w2m(PLAZA_HALF + 1) - w2m(-PLAZA_HALF), w2m(PLAZA_HALF + 1) - w2m(-PLAZA_HALF));
      ctx.strokeStyle = 'rgba(120,104,82,0.55)';
      ctx.lineWidth = 3;
      ctx.strokeRect(w2m(-PLAZA_HALF + 2), w2m(-PLAZA_HALF + 2), (PLAZA_HALF - 2) * 2 / SPAN * S, (PLAZA_HALF - 2) * 2 / SPAN * S);

      // Stone roads.
      ctx.fillStyle = '#efe9da';
      for (const r of ROADS) {
        ctx.fillRect(w2m(r.x0), w2m(r.z0), w2m(r.x1 + 1) - w2m(r.x0), w2m(r.z1 + 1) - w2m(r.z0));
      }
      // Cherry avenue edging.
      for (const r of ROADS) {
        ctx.strokeStyle = r.kind === 'avenue' ? 'rgba(247,154,192,0.88)' : 'rgba(247,154,192,0.62)';
        ctx.lineWidth = r.kind === 'avenue' ? 3 : 2;
        ctx.setLineDash(r.kind === 'avenue' ? [13, 9] : [8, 8]);
        ctx.strokeRect(w2m(r.x0), w2m(r.z0), w2m(r.x1 + 1) - w2m(r.x0), w2m(r.z1 + 1) - w2m(r.z0));
      }
      ctx.setLineDash([]);

      // Sakura tree rows.
      for (const p of treePoints) {
        const px = w2m(p.x + 0.5);
        const pz = w2m(p.z + 0.5);
        ctx.fillStyle = '#f58fbd';
        ctx.beginPath();
        ctx.arc(px, pz, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffd3e4';
        ctx.beginPath();
        ctx.arc(px - 1.5, pz - 1.5, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Spirit Tree heart + unlocked milestone wings.
      ctx.fillStyle = '#ffb0d2';
      ctx.beginPath();
      ctx.arc(w2m(7), w2m(-7), 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
      for (const exp of campus.expansions) {
        if (!exp.unlocked) continue;
        if (exp.id === 'sakura') {
          ctx.fillStyle = 'rgba(255,170,210,0.22)';
          ctx.strokeStyle = '#ffafd3';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(w2m(SAKURA_GARDEN.x), w2m(SAKURA_GARDEN.z), r2m(SAKURA_GARDEN.radius), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (exp.id === 'skybridge') {
          ctx.strokeStyle = '#7fe0f2';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(w2m(SKY_BRIDGE.from.x), w2m(SKY_BRIDGE.from.z));
          ctx.lineTo(w2m(SKY_BRIDGE.to.x), w2m(SKY_BRIDGE.to.z));
          ctx.stroke();
        } else if (exp.id === 'amphitheater') {
          ctx.strokeStyle = '#f0c967';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(w2m(AMPHITHEATER.x), w2m(AMPHITHEATER.z), r2m(AMPHITHEATER.radius), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Locked terrace labels: compact requirement badges parked in open lawn
      // corners so they never sit on top of shrines or the road network.
      const lockedAnchor: Record<string, { x: number; z: number }> = {
        east: { x: 48, z: -53 },
        west: { x: -48, z: -53 },
        south: { x: 0, z: 54.5 },
        north: { x: 0, z: -59.5 },
      };
      for (const tr of TERRACES) {
        if (unlockedSet.has(tr.id)) continue;
        const anchor = lockedAnchor[tr.id];
        if (!anchor) continue;
        const label = `LOCKED · ${tr.atHours}h focus · ${tr.costCoins} coins · ${tr.costTimber} timber`;
        tag(label, w2m(anchor.x), w2m(anchor.z), 'rgba(8,12,20,0.82)', '#ffe6ef', 19);
      }

      // Shrines with tier accents + glyphs.
      for (const id of BUILDING_IDS) {
        const b = BUILDINGS[id];
        const tier = tierOf(id);
        const fp = buildingFootprint(id, tier);
        const bx = w2m(fp.x0);
        const by = w2m(fp.z0);
        const bw = w2m(fp.x1 + 1) - bx;
        const bh = w2m(fp.z1 + 1) - by;
        if (selected === id) {
          ctx.save();
          ctx.shadowColor = 'rgba(255,190,220,0.95)';
          ctx.shadowBlur = 22;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 6;
          roundRect(bx - 5, by - 5, bw + 10, bh + 10, 14);
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = tierAccent(tier);
        ctx.strokeStyle = '#2a1d15';
        ctx.lineWidth = 4;
        roundRect(bx, by, bw, bh, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#17212b';
        ctx.font = '900 30px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.glyph, bx + bw / 2, by + bh / 2 + 1);
        // Door marker toward the road.
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#17212b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(w2m(b.door.x), w2m(b.door.z), 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Selected shrine label.
      if (selected) {
        const b = BUILDINGS[selected];
        tag(TOPIC_PLAQUES[selected], w2m(b.x), w2m(b.z) - 58, 'rgba(8,12,20,0.86)', '#ffffff', 25);
      }

      // Remote friend pins from Realtime Presence.
      for (const p of peers) {
        if (p.user_id === 'self' || typeof p.x !== 'number' || typeof p.z !== 'number') continue;
        if (Math.abs(p.x) > WORLD_HALF || Math.abs(p.z) > WORLD_HALF) continue;
        const px = w2m(p.x);
        const pz = w2m(p.z);
        const name = sanitizeLabel(p.display_name, 15) || 'Friend';
        ctx.fillStyle = p.status === 'focusing' ? '#6ee7b7' : p.status === 'break' ? '#fdba74' : '#67e8f9';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, pz, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0b1620';
        ctx.font = '800 17px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((name[0] ?? 'F').toUpperCase(), px, pz + 1);
        tag(name, px, pz + 22, 'rgba(8,12,20,0.78)', '#d9fff5', 20);
      }

      // Player orientation marker.
      const px = w2m(playerRef.x);
      const pz = w2m(playerRef.z);
      const pulse = 27 + Math.sin(t * 0.005) * 4;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(px, pz, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(10,16,24,0.72)';
      ctx.beginPath();
      ctx.arc(px, pz, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(Math.PI - playerRef.yaw);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ff9ec6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.lineTo(11, 11);
      ctx.lineTo(0, 6);
      ctx.lineTo(-11, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mapOpen, campus.expansions, unlockedSet, peers, selected, tierOf]);

  if (!mapOpen) return null;

  const selectedBuilding = selected ? BUILDINGS[selected] : null;
  const selectedTier = selected ? tierOf(selected) : 0;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-6"
      data-testid="sanctuary-map-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      onTouchStart={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sanctuary-map-title"
        className="glass-strong flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-foreground/15 shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-foreground/10 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-foreground/10">
              <MapIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 id="sanctuary-map-title" className="text-sm font-bold sm:text-base">Sanctuary Map</h2>
              <p className="truncate text-[10px] text-muted-foreground sm:text-[11px]">
                Tap a road to walk · pinch or + / − to zoom · drag to pan
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            data-testid="map-close"
            onClick={close}
            aria-label="Close Sanctuary map"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-foreground/12 bg-foreground/5 transition-colors hover:bg-foreground/10"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_21rem] md:overflow-hidden">
          <div className="relative flex min-h-0 items-center justify-center bg-black/15 p-2 sm:p-3">
            <div className="relative aspect-square w-full max-w-[min(100%,64vh)] md:max-w-none">
              <div className="h-full w-full overflow-hidden rounded-2xl border border-foreground/10">
                <canvas
                  ref={canvasRef}
                  width={MAP_SIZE}
                  height={MAP_SIZE}
                  data-testid="sanctuary-map-canvas"
                  onPointerDown={onCanvasDown}
                  onPointerMove={onCanvasMove}
                  onPointerUp={onCanvasUp}
                  onPointerCancel={onCanvasUp}
                  onPointerLeave={onCanvasLeave}
                  role="img"
                  aria-label="Interactive Sanctuary map. Pick a shrine or a stone road, pinch or use the zoom buttons to zoom."
                  className="h-full w-full touch-none [transform-origin:center_center] select-none will-change-transform"
                  style={{ cursor: zoomUi > 1 ? 'grab' : 'pointer' }}
                />
              </div>
              {/* Zoom controls — work with touch and mouse. */}
              <div className="absolute bottom-3 right-3 flex flex-col gap-1.5" data-testid="map-zoom-controls">
                <button
                  type="button"
                  data-testid="map-zoom-in"
                  aria-label="Zoom in map"
                  disabled={zoomUi >= MAX_ZOOM - 0.001}
                  onClick={() => { zoomBy(1.4); clickTone('wood'); }}
                  className="grid h-11 w-11 place-items-center rounded-full border border-foreground/15 bg-background/85 text-foreground shadow-lg backdrop-blur transition-colors hover:bg-background disabled:opacity-40"
                >
                  <ZoomIn className="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="map-zoom-out"
                  aria-label="Zoom out map"
                  disabled={zoomUi <= MIN_ZOOM + 0.001}
                  onClick={() => { zoomBy(1 / 1.4); clickTone('wood'); }}
                  className="grid h-11 w-11 place-items-center rounded-full border border-foreground/15 bg-background/85 text-foreground shadow-lg backdrop-blur transition-colors hover:bg-background disabled:opacity-40"
                >
                  <ZoomOut className="h-5 w-5" aria-hidden="true" />
                </button>
                {zoomUi > 1.001 && (
                  <button
                    type="button"
                    data-testid="map-zoom-reset"
                    aria-label="Reset map zoom"
                    onClick={() => { resetView(); clickTone('wood'); }}
                    className="grid h-11 w-11 place-items-center rounded-full border border-foreground/15 bg-background/85 text-foreground shadow-lg backdrop-blur transition-colors hover:bg-background"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="pointer-events-none absolute left-3 top-3 hidden items-center gap-2.5 rounded-full bg-black/50 px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white/90 backdrop-blur-sm sm:flex">
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-white" />You</span>
                <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-emerald-300" />Friends</span>
              </div>
              {hint && (
                <div role="status" className="glass-strong pointer-events-none absolute bottom-4 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-full border border-foreground/15 px-3 py-1.5 text-center text-[11px] font-medium">
                  {hint}
                </div>
              )}
            </div>
          </div>

          <aside className="flex min-h-0 flex-col gap-3 overflow-y-auto border-t border-foreground/10 p-3 sm:p-4 md:border-l md:border-t-0">
            {selectedBuilding && selected ? (
              <div className="rounded-2xl border border-foreground/20 bg-foreground/[0.06] p-3" data-testid="map-shrine-detail">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-black text-[#17212b]"
                      style={{ backgroundColor: tierAccent(selectedTier) }}
                    >
                      {selectedBuilding.glyph}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold uppercase tracking-[0.12em]">{TOPIC_PLAQUES[selected]}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{selectedBuilding.prompt}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelected(null); clickTone('wood'); }}
                    aria-label="Clear selected shrine"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-foreground/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{campus.buildings[selected].blurb}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-foreground/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {tierName(selectedTier)} · Tier {selectedTier}
                  </span>
                  <span className="flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {statusOf(selected)}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="map-walk-here"
                    onClick={() => walkToShrine(selected)}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 text-[11px] font-bold text-background transition-opacity hover:opacity-90"
                  >
                    <Footprints className="h-3.5 w-3.5" /> Walk here
                  </button>
                  <button
                    type="button"
                    data-testid="map-fast-travel"
                    onClick={() => fastTravel(selected)}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-foreground/20 bg-foreground/5 px-3 text-[11px] font-bold transition-colors hover:bg-foreground/10"
                  >
                    <Navigation className="h-3.5 w-3.5" /> Fast travel
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-foreground/12 bg-foreground/[0.04] p-3">
                <p className="text-xs font-semibold">Plan your next stop</p>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                  Tap a shrine glyph or a list entry to see its live status, then walk the sakura roads or fast travel to its gate. Tap any stone road to walk straight there.
                </p>
              </div>
            )}

            <section>
              <h3 className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Shrines</h3>
              <div className="flex flex-col gap-1">
                {BUILDING_IDS.map((id) => {
                  const b = BUILDINGS[id];
                  const tier = tierOf(id);
                  const active = selected === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`map-shrine-${id}`}
                      onClick={() => { setSelected(id); setHint(null); clickTone('wood'); }}
                      aria-pressed={active}
                      className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors ${active ? 'border-foreground/30 bg-foreground/[0.09]' : 'border-transparent hover:bg-foreground/[0.05]'}`}
                    >
                      <span
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[10px] font-black text-[#17212b]"
                        style={{ backgroundColor: tierAccent(tier) }}
                      >
                        {b.glyph}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[11px] font-bold uppercase tracking-[0.08em]">{TOPIC_PLAQUES[id]}</span>
                          <span className="shrink-0 text-[9px] font-semibold text-muted-foreground">T{tier}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{statusOf(id)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3 className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Land terraces</h3>
              <div className="flex flex-col gap-1.5">
                {TERRACES.map((tr) => {
                  const open = unlockedSet.has(tr.id);
                  return (
                    <div
                      key={tr.id}
                      data-testid={`map-terrace-${tr.id}`}
                      className="rounded-xl border border-foreground/10 bg-foreground/[0.03] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold">{tr.name}</span>
                        <span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${open ? 'bg-emerald-400/15 text-emerald-700 dark:text-emerald-300' : 'bg-foreground/10 text-muted-foreground'}`}>
                          {!open && <Lock className="h-2.5 w-2.5" />}
                          {open ? 'Unlocked' : 'Locked'}
                        </span>
                      </div>
                      {open ? (
                        <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{tr.blurb}</p>
                      ) : (
                        <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                          Needs {tr.atHours}h focus · {tr.costCoins} coins · {tr.costTimber} timber
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <p className="px-1 pb-1 text-[10px] leading-snug text-muted-foreground">
              Friends appear from live room presence. Esc or the backdrop closes this map; movement keys stay paused while it is open.
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
