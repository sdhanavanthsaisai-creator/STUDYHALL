// ─── Camera-relative movement basis ──────────────────────────────────────────
// Pure math shared by the player controller, the virtual thumbstick and tests.
// Three.js right-handed convention: at cameraYaw = 0 the camera looks along -Z,
// so screen "forward" is -Z and screen "right" is +X.
//
//   forward = (-sin(cameraYaw), -cos(cameraYaw))
//   right   = ( cos(cameraYaw), -sin(cameraYaw))
//
// moveX > 0 (D / ArrowRight / joystick RIGHT) moves along +right (screen right).
// moveX < 0 (A / ArrowLeft  / joystick LEFT)  moves along -right (screen left).
// moveZ > 0 (W / ArrowUp    / joystick UP)    moves along +forward (away).
// moveZ < 0 (S / ArrowDown  / joystick DOWN)  moves along -forward (toward).
// Diagonals are clamped to length <= 1 so strafing is never faster.

export interface MoveVec {
  x: number;
  z: number;
}

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

/** Unit forward axis on the XZ plane for a camera yaw (Three.js convention). */
export function forwardVector(cameraYaw: number): MoveVec {
  return { x: -Math.sin(cameraYaw), z: -Math.cos(cameraYaw) };
}

/** Unit right axis on the XZ plane for a camera yaw (Three.js convention). */
export function rightVector(cameraYaw: number): MoveVec {
  return { x: Math.cos(cameraYaw), z: -Math.sin(cameraYaw) };
}

/**
 * Convert raw move input (moveX = strafe right, moveZ = forward) into a world
 * XZ direction for a camera yaw. Output length is <= 1 (normalized diagonals).
 */
export function cameraRelativeMove(input: { moveX: number; moveZ: number }, cameraYaw: number): MoveVec {
  let mx = clampAxis(input.moveX);
  let mz = clampAxis(input.moveZ);
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const fwd = forwardVector(cameraYaw);
  const right = rightVector(cameraYaw);
  return {
    x: fwd.x * mz + right.x * mx,
    z: fwd.z * mz + right.z * mx,
  };
}

/**
 * Convert a screen-space joystick offset (dx = right, dy = down) into camera
 * move axes. Pushing right gives moveX > 0; pushing up (dy < 0) gives moveZ > 0.
 * The output magnitude is clamped to 1 for analog control.
 */
export function joystickToMove(dx: number, dy: number, radius: number): { moveX: number; moveZ: number; magnitude: number } {
  const r = Math.max(1, radius);
  const raw = Math.hypot(dx, dy) / r;
  const magnitude = Math.min(1, raw);
  if (raw < 0.001) return { moveX: 0, moveZ: 0, magnitude: 0 };
  const nx = dx / Math.hypot(dx, dy);
  const ny = dy / Math.hypot(dx, dy);
  return {
    moveX: nx * magnitude,
    moveZ: -ny * magnitude, // screen up = forward
    magnitude,
  };
}

/**
 * Camera yaw for the campus rig. The follow camera sits at azimuth
 * (playerYaw + orbitYaw) and looks at the player, so its view direction matches
 * a standard camera with yaw = azimuth + π.
 */
export function rigCameraYaw(moveYaw: number): number {
  const y = moveYaw + Math.PI;
  return Math.atan2(Math.sin(y), Math.cos(y));
}
