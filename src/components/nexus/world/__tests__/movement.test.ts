import { describe, expect, test } from 'bun:test';
import {
  cameraRelativeMove, forwardVector, rightVector, joystickToMove, rigCameraYaw,
} from '../movement';

const YAW_CASES = [
  { yaw: 0, forward: { x: 0, z: -1 }, right: { x: 1, z: 0 } },
  { yaw: Math.PI / 2, forward: { x: -1, z: 0 }, right: { x: 0, z: -1 } },
  { yaw: Math.PI, forward: { x: 0, z: 1 }, right: { x: -1, z: 0 } },
  { yaw: -Math.PI / 2, forward: { x: 1, z: 0 }, right: { x: 0, z: 1 } },
];

function near(a: { x: number; z: number }, b: { x: number; z: number }) {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.z).toBeCloseTo(b.z, 6);
}

describe('camera-relative movement basis', () => {
  test('forward and right vectors follow the Three.js right-handed convention', () => {
    for (const c of YAW_CASES) {
      near(forwardVector(c.yaw), c.forward);
      near(rightVector(c.yaw), c.right);
    }
  });

  test('right input moves along +right and left input along -right at every yaw', () => {
    for (const c of YAW_CASES) {
      near(cameraRelativeMove({ moveX: 1, moveZ: 0 }, c.yaw), c.right);
      near(cameraRelativeMove({ moveX: -1, moveZ: 0 }, c.yaw), { x: -c.right.x, z: -c.right.z });
    }
  });

  test('up input moves along +forward and down input along -forward at every yaw', () => {
    for (const c of YAW_CASES) {
      near(cameraRelativeMove({ moveX: 0, moveZ: 1 }, c.yaw), c.forward);
      near(cameraRelativeMove({ moveX: 0, moveZ: -1 }, c.yaw), { x: -c.forward.x, z: -c.forward.z });
    }
  });

  test('diagonals are normalized to length <= 1', () => {
    for (const c of YAW_CASES) {
      const d = cameraRelativeMove({ moveX: 1, moveZ: 1 }, c.yaw);
      expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 6);
    }
    // Analog magnitudes below 1 are preserved.
    const half = cameraRelativeMove({ moveX: 0.3, moveZ: 0.4 }, 0);
    expect(Math.hypot(half.x, half.z)).toBeCloseTo(0.5, 6);
  });

  test('regression: follow camera at spawn (azimuth π) maps D to screen-right +X', () => {
    // Camera orbits at azimuth π (behind the player looking toward -Z).
    const cameraYaw = rigCameraYaw(Math.PI);
    expect(cameraYaw).toBeCloseTo(0, 6);
    const right = cameraRelativeMove({ moveX: 1, moveZ: 0 }, cameraYaw);
    near(right, { x: 1, z: 0 });
    const left = cameraRelativeMove({ moveX: -1, moveZ: 0 }, cameraYaw);
    near(left, { x: -1, z: 0 });
    const forward = cameraRelativeMove({ moveX: 0, moveZ: 1 }, cameraYaw);
    near(forward, { x: 0, z: -1 });
  });

  test('joystick offsets map right to +X and up to forward without inversion', () => {
    const right = joystickToMove(44, 0, 44);
    expect(right.moveX).toBeCloseTo(1, 6);
    expect(right.moveZ).toBeCloseTo(0, 6);

    const left = joystickToMove(-44, 0, 44);
    expect(left.moveX).toBeCloseTo(-1, 6);
    expect(left.moveZ).toBeCloseTo(0, 6);

    const up = joystickToMove(0, -44, 44);
    expect(up.moveX).toBeCloseTo(0, 6);
    expect(up.moveZ).toBeCloseTo(1, 6);

    const down = joystickToMove(0, 44, 44);
    expect(down.moveX).toBeCloseTo(0, 6);
    expect(down.moveZ).toBeCloseTo(-1, 6);

    // Beyond the rim the vector is clamped to unit length.
    const over = joystickToMove(88, 0, 44);
    expect(over.moveX).toBeCloseTo(1, 6);
    expect(over.magnitude).toBeCloseTo(1, 6);
  });
});
