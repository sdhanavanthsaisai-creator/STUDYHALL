// ─── World input bus ──────────────────────────────────────────────────────────
// A tiny mutable bus the HUD's virtual thumbstick and the canvas's keyboard /
// mouse listeners both write into. The player controller reads (and partially
// consumes) it once per frame — no React state, no re-renders at 60fps.

export const inputBus = {
  /** Move axes, −1..1 (x strafe, z forward). */
  moveX: 0,
  moveZ: 0,
  /** Look deltas accumulated since the last frame (radians-ish units). */
  lookDX: 0,
  lookDY: 0,
  /** Accumulated wheel/pinch delta since the last frame (positive = zoom out). */
  wheelDelta: 0,
  pinchDelta: 0,
  twistDelta: 0,
  mapDX: 0,
  mapDY: 0,
  mapRotateDX: 0,
  jump: false,
  roll: false,
  sprint: false,
};

export function resetInput(): void {
  inputBus.moveX = 0;
  inputBus.moveZ = 0;
  inputBus.lookDX = 0;
  inputBus.lookDY = 0;
  inputBus.wheelDelta = 0;
  inputBus.pinchDelta = 0;
  inputBus.twistDelta = 0;
  inputBus.mapDX = 0;
  inputBus.mapDY = 0;
  inputBus.mapRotateDX = 0;
  inputBus.jump = false;
  inputBus.roll = false;
  inputBus.sprint = false;
}
