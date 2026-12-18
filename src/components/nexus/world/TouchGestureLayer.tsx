'use client';

// ─── Mobile touch gesture layer ───────────────────────────────────────────────
// A transparent layer over the campus playfield for touch screens only. HUD
// buttons, the minimap and the bottom-left joystick sit above it (z-30), so
// their pointers never reach this layer. Every touch is tracked by pointerId
// with window-level listeners, so a swipe keeps working even when the thumb
// crosses over a HUD area mid-gesture.
//
//   • Quick swipe up   (< 260 ms, mostly vertical, > 42 px)  → Jump
//   • Quick swipe down (< 260 ms, mostly vertical, > 42 px)  → Roll / slide
//   • Slow or horizontal single-finger drag                  → 360° camera orbit
//   • Two-finger pinch / twist                               → zoom / twist
//   • 420 ms hold with < 10 px movement                      → Emote wheel
//   • Quick tap (< 10 px)                                    → click-to-walk
//
// Vertical flicks hold their look deltas until the gesture is classified so a
// swipe never kicks the camera. Mouse input never enters this layer.

import { useEffect, useRef, useState } from 'react';
import { inputBus } from './input-bus';
import { useWorldUI } from './world-store';
import { useNexus } from '@/lib/nexus/store';
import { haptics } from '@/lib/nexus/haptics';

const SWIPE_MS = 260;
const SWIPE_PX = 42;
const SWIPE_RATIO = 1.4;
const TAP_SLOP = 10;
const TAP_MS = 350;
const LONG_PRESS_MS = 420;
const HOLD_CANCEL_PX = 10;

interface TrackedPointer {
  id: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  startT: number;
  moved: boolean;
  looking: boolean;
  swipeCandidate: boolean;
  twoFinger: boolean;
  longPressed: boolean;
}

export default function TouchGestureLayer({ onTap }: { onTap: (clientX: number, clientY: number) => void }) {
  const buildMode = useWorldUI((s) => s.buildMode);
  const camera = useWorldUI((s) => s.camera);
  const openBuilding = useWorldUI((s) => s.openBuilding);
  const mapOpen = useWorldUI((s) => s.mapOpen);
  const emoteOpen = useWorldUI((s) => s.emoteOpen);
  const focusPickerOpen = useWorldUI((s) => s.focusPickerOpen);
  const seatedSeatId = useWorldUI((s) => s.seatedSeatId);
  const shopOpen = useWorldUI((s) => s.shopOpen);
  const inviteOpen = useWorldUI((s) => s.inviteOpen);
  const [touchDevice, setTouchDevice] = useState(false);
  const pointers = useRef(new Map<number, TrackedPointer>());
  const pinchRef = useRef<{ dist: number; angle: number } | null>(null);
  const holdRef = useRef<{ id: number; timer: number } | null>(null);
  const twoFingerEver = useRef(false);
  const onTapRef = useRef(onTap);
  useEffect(() => { onTapRef.current = onTap; }, [onTap]);

  useEffect(() => {
    const detect = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
      const small = window.innerWidth < 768;
      setTouchDevice(Boolean(coarse || noHover || small));
    };
    detect();
    window.addEventListener('resize', detect);
    return () => window.removeEventListener('resize', detect);
  }, []);

  const cancelHold = () => {
    const h = holdRef.current;
    if (!h) return;
    window.clearTimeout(h.timer);
    holdRef.current = null;
  };

  // Window-level move/up/cancel so a gesture survives the finger crossing a
  // HUD overlay. Only pointers that started on the layer are tracked.
  useEffect(() => {
    const beginPinch = () => {
      const pts = Array.from(pointers.current.values());
      if (pts.length < 2) {
        pinchRef.current = null;
        return;
      }
      const [a, b] = pts;
      pinchRef.current = {
        dist: Math.hypot(b!.x - a!.x, b!.y - a!.y),
        angle: Math.atan2(b!.y - a!.y, b!.x - a!.x),
      };
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const p = pointers.current.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      const dx = p.x - p.startX;
      const dy = p.y - p.startY;
      const dist = Math.hypot(dx, dy);

      if (dist > HOLD_CANCEL_PX) {
        p.moved = true;
        if (holdRef.current?.id === p.id) cancelHold();
      }

      if (pointers.current.size >= 2) {
        const pts = Array.from(pointers.current.values());
        const [a, b] = pts;
        const dist2 = Math.hypot(b!.x - a!.x, b!.y - a!.y);
        const angle = Math.atan2(b!.y - a!.y, b!.x - a!.x);
        const last = pinchRef.current;
        if (last) {
          inputBus.pinchDelta += last.dist - dist2; // positive = zoom out
          let da = angle - last.angle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          inputBus.twistDelta += da * 0.9;
        }
        pinchRef.current = { dist: dist2, angle };
        return;
      }

      if (p.twoFinger) return;
      const elapsed = performance.now() - p.startT;

      if (!p.looking && !p.swipeCandidate) {
        if (dist <= TAP_SLOP) return;
        const verticalFlick = elapsed < SWIPE_MS && Math.abs(dy) > SWIPE_RATIO * Math.abs(dx) && Math.abs(dy) > 18;
        if (verticalFlick) {
          // Hold look deltas until we know whether this is a swipe action.
          p.swipeCandidate = true;
          return;
        }
        p.looking = true;
        inputBus.lookDX += dx;
        inputBus.lookDY += dy;
        p.lastX = p.x;
        p.lastY = p.y;
        return;
      }

      if (p.swipeCandidate) {
        if (elapsed >= SWIPE_MS + 20 || Math.abs(dx) > Math.abs(dy) / SWIPE_RATIO) {
          // Not a clean vertical flick after all: start orbiting with the
          // movement accumulated so far.
          p.swipeCandidate = false;
          p.looking = true;
          inputBus.lookDX += dx;
          inputBus.lookDY += dy;
          p.lastX = p.x;
          p.lastY = p.y;
        }
        return;
      }

      inputBus.lookDX += p.x - p.lastX;
      inputBus.lookDY += p.y - p.lastY;
      p.lastX = p.x;
      p.lastY = p.y;
    };

    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerType === 'mouse') return;
      const p = pointers.current.get(e.pointerId);
      if (!p) return;
      if (holdRef.current?.id === p.id) cancelHold();
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinchRef.current = null;
      if (pointers.current.size > 0) return;
      const hadTwoFingers = twoFingerEver.current;
      twoFingerEver.current = false;
      if (cancelled) return;
      const elapsed = performance.now() - p.startT;
      const dx = p.x - p.startX;
      const dy = p.y - p.startY;
      const dist = Math.hypot(dx, dy);
      const vertical = Math.abs(dy) > SWIPE_RATIO * Math.abs(dx);
      if (hadTwoFingers || p.twoFinger || p.longPressed) return;
      const quickVertical = elapsed < SWIPE_MS && vertical;
      if (quickVertical && dy <= -SWIPE_PX) {
        inputBus.jump = true;
        haptics.jump();
      } else if (quickVertical && dy >= SWIPE_PX) {
        inputBus.roll = true;
        haptics.roll();
      } else if (dist <= TAP_SLOP && elapsed < TAP_MS) {
        onTapRef.current(e.clientX, e.clientY);
      }
    };

    const onUp = (e: PointerEvent) => finish(e, false);
    const onCancel = (e: PointerEvent) => finish(e, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      const h = holdRef.current;
      if (h) window.clearTimeout(h.timer);
      holdRef.current = null;
      pointers.current.clear();
      pinchRef.current = null;
    };
  }, []);

  const active = touchDevice && !buildMode && camera !== 'iso' && !openBuilding && !mapOpen && !emoteOpen && !shopOpen && !inviteOpen && !focusPickerOpen && !seatedSeatId;

  if (!active) return null;

  return (
    <div
      data-testid="touch-gesture-layer"
      aria-hidden="true"
      className="absolute inset-0 z-10 touch-none select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        e.stopPropagation();
        if (pointers.current.size >= 2) return;
        const now = performance.now();
        const p: TrackedPointer = {
          id: e.pointerId,
          startX: e.clientX, startY: e.clientY,
          x: e.clientX, y: e.clientY,
          lastX: e.clientX, lastY: e.clientY,
          startT: now,
          moved: false, looking: false, swipeCandidate: false,
          twoFinger: false, longPressed: false,
        };
        pointers.current.set(e.pointerId, p);

        if (pointers.current.size === 1) {
          twoFingerEver.current = false;
          const id = e.pointerId;
          const timer = window.setTimeout(() => {
            const cur = pointers.current.get(id);
            if (!cur || cur.moved || cur.looking || cur.swipeCandidate || cur.twoFinger) return;
            cur.longPressed = true;
            holdRef.current = null;
            haptics.emote();
            useWorldUI.getState().setEmoteOpen(true);
          }, LONG_PRESS_MS);
          holdRef.current = { id, timer };
        } else {
          // Second finger: any pinch/twist cancels swipe, tap and long-press.
          cancelHold();
          twoFingerEver.current = true;
          pointers.current.forEach((pt) => {
            pt.twoFinger = true;
            pt.looking = false;
            pt.swipeCandidate = false;
            pt.moved = true;
          });
          pinchRef.current = null;
          const pts = Array.from(pointers.current.values());
          const [a, b] = pts;
          pinchRef.current = {
            dist: Math.hypot(b!.x - a!.x, b!.y - a!.y),
            angle: Math.atan2(b!.y - a!.y, b!.x - a!.x),
          };
        }
      }}
    />
  );
}
