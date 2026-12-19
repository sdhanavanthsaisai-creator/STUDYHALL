'use client';

// ─── Stylized anime student avatar ────────────────────────────────────────────
// A lightweight, fully procedural voxel-chibi anime character — zero external
// models, instant load, ~35 primitives per avatar. Built from the wardrobe
// config (character archetype, outfit, hairstyle, hair color, accessory) with
// a canvas-drawn expressive anime face (layered eyes, blink, blush, character
// marks) and four poses: idle breathing, walk/run cycle, SEATED STUDYING with
// a glowing book whenever a Pomodoro focus runs, and a cheer/sing pose for the
// break hangout. The player, remote peers and the boutique preview all render
// through this one rig.

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CHARACTERS, HAIR_COLORS, OUTFITS, type AvatarConfig,
} from '@/lib/nexus/wardrobe-catalog';
import { useNexus } from '@/lib/nexus/store';
import { useEffectiveMotion } from '@/lib/nexus/motion-runtime';
import { armMotionScale, companionAt, emoteAt, type CompanionMood } from './CharacterRig';

export type AvatarPose = 'idle' | 'walking' | 'studying' | 'seated' | 'singing' | 'jump';

export interface AnimeAvatarProps {
  config: AvatarConfig;
  /** Static pose (peers, shop preview). Ignored while `poseRef` is provided. */
  pose?: AvatarPose;
  /** Live pose channel from the player controller (read every frame, no re-render). */
  poseRef?: MutableRefObject<AvatarPose>;
  /** Shared walk-cycle phase (0 when still). */
  walkRef?: MutableRefObject<number>;
  /** Running emote (id + start timestamp); blended over the current pose. */
  emote?: { id: string; start: number } | null;
  /** AI companion acting state; overrides arm/head targets when set. */
  companionMood?: CompanionMood | null;
}

// ─── Face canvas ───────────────────────────────────────────────────────────────

interface FaceTexture { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture }

function makeFaceTexture(): FaceTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx: ctx!, tex };
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.min(255, Math.round(((n >> 16) & 255) * f))},${Math.min(255, Math.round(((n >> 8) & 255) * f))},${Math.min(255, Math.round((n & 255) * f))})`;
}

function drawAnimeEye(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, eyeColor: string, closed: boolean,
): void {
  if (closed) {
    ctx.strokeStyle = '#3a2e2a';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy + 3);
    ctx.quadraticCurveTo(cx, cy - 5, cx + 11, cy + 3);
    ctx.stroke();
    return;
  }
  // Sclera.
  ctx.fillStyle = '#fdfdff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 12, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  // Iris — layered anime gradient with a dark top edge.
  const iris = ctx.createLinearGradient(0, cy - 12, 0, cy + 12);
  iris.addColorStop(0, shade(eyeColor, 0.55));
  iris.addColorStop(0.55, eyeColor);
  iris.addColorStop(1, shade(eyeColor, 1.45));
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, 9.5, 12.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Pupil + reflections.
  ctx.fillStyle = '#22181c';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, 4.2, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(cx - 3.5, cy - 4, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath();
  ctx.arc(cx + 4, cy + 5, 1.8, 0, Math.PI * 2);
  ctx.fill();
  // Top lash line.
  ctx.strokeStyle = '#3a2e2a';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy - 8);
  ctx.quadraticCurveTo(cx, cy - 17, cx + 12, cy - 8);
  ctx.stroke();
}

function drawFace(
  ctx: CanvasRenderingContext2D, tex: THREE.CanvasTexture,
  opts: { eyeColor: string; faceMark: string; closed: boolean },
): void {
  ctx.clearRect(0, 0, 128, 128);
  drawAnimeEye(ctx, 43, 66, opts.eyeColor, opts.closed);
  drawAnimeEye(ctx, 85, 66, opts.eyeColor, opts.closed);
  // Eyebrows.
  ctx.strokeStyle = 'rgba(58,46,42,0.75)';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(33, 44); ctx.quadraticCurveTo(43, 39, 53, 44); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(75, 44); ctx.quadraticCurveTo(85, 39, 95, 44); ctx.stroke();
  // Mouth — a small confident smile.
  ctx.strokeStyle = '#b06a5e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(57, 97);
  ctx.quadraticCurveTo(64, 103, 71, 97);
  ctx.stroke();
  // Blush.
  ctx.fillStyle = 'rgba(255,138,150,0.34)';
  ctx.beginPath(); ctx.ellipse(31, 84, 8, 4.5, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(97, 84, 8, 4.5, 0.2, 0, Math.PI * 2); ctx.fill();
  // Character face marks.
  if (opts.faceMark === 'star') {
    ctx.fillStyle = '#ffe08a';
    ctx.save();
    ctx.translate(99, 74);
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * 7, Math.sin(a) * 7);
      const b = a + Math.PI / 4;
      ctx.lineTo(Math.cos(b) * 2.4, Math.sin(b) * 2.4);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (opts.faceMark === 'shadow') {
    ctx.fillStyle = 'rgba(60,45,70,0.30)';
    ctx.beginPath(); ctx.ellipse(43, 54, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(85, 54, 11, 4, 0, 0, Math.PI * 2); ctx.fill();
  } else if (opts.faceMark === 'visor') {
    ctx.fillStyle = 'rgba(140,180,190,0.85)';
    ctx.fillRect(24, 54, 80, 14);
    ctx.fillStyle = 'rgba(230,250,255,0.9)';
    ctx.fillRect(28, 57, 26, 3);
    ctx.fillRect(74, 57, 18, 3);
  }
  tex.needsUpdate = true;
}

// ─── Hair pieces (per-style extras; sway groups found by name) ────────────────

function HairStyle({ style, color }: { style: AvatarConfig['hair']; color: string }) {
  // Shared: cap + bangs on every style. Swayable groups carry stable names —
  // the rig resolves them once per mount and animates them in useFrame (no
  // ref objects cross component boundaries, which the compiler forbids).
  return (
    <group>
      {/* hair cap — hemisphere shell over the skull */}
      <mesh position={[0, 0.06, -0.02]} scale={[1.04, 1.02, 1.06]}>
        <sphereGeometry args={[0.355, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
        <meshLambertMaterial color={color} side={THREE.DoubleSide} />
      </mesh>
      {/* bangs */}
      {[-0.2, -0.07, 0.07, 0.2].map((x, i) => (
        <mesh key={x} position={[x, 0.17, 0.24 - Math.abs(x) * 0.3]} rotation={[0.45, 0, x * 0.8]}>
          <boxGeometry args={[0.13, 0.3, 0.08]} />
          <meshLambertMaterial color={shade(color, i % 2 === 0 ? 1.08 : 0.92)} />
        </mesh>
      ))}
      {style === 'spiky' && (
        <group>
          {[[-0.18, 0.3, -0.05, -0.5], [0, 0.36, 0.02, 0], [0.18, 0.3, -0.05, 0.5], [-0.1, 0.26, -0.22, -0.9], [0.1, 0.26, -0.22, 0.9]].map(([x, y, z, r], i) => (
            <mesh key={i} position={[x, y, z]} rotation={[0.25, 0, r]}>
              <coneGeometry args={[0.09, 0.3, 5]} />
              <meshLambertMaterial color={shade(color, 1.05)} />
            </mesh>
          ))}
        </group>
      )}
      {style === 'twintails' && (
        <>
          <group name="hair-sway-a" position={[-0.34, 0.08, -0.1]}>
            <mesh position={[0, -0.26, 0]}>
              <coneGeometry args={[0.11, 0.55, 6]} />
              <meshLambertMaterial color={color} />
            </mesh>
            <mesh position={[0, -0.5, 0.03]}>
              <sphereGeometry args={[0.075, 8, 6]} />
              <meshLambertMaterial color={shade(color, 1.15)} />
            </mesh>
          </group>
          <group name="hair-sway-b" position={[0.34, 0.08, -0.1]}>
            <mesh position={[0, -0.26, 0]}>
              <coneGeometry args={[0.11, 0.55, 6]} />
              <meshLambertMaterial color={color} />
            </mesh>
            <mesh position={[0, -0.5, 0.03]}>
              <sphereGeometry args={[0.075, 8, 6]} />
              <meshLambertMaterial color={shade(color, 1.15)} />
            </mesh>
          </group>
        </>
      )}
      {style === 'bob' && (
        <group>
          {[-0.3, -0.15, 0, 0.15, 0.3].map((x, i) => (
            <mesh key={x} position={[x, -0.1 - (i % 2) * 0.04, -0.16 - Math.abs(x) * 0.35]} rotation={[0.1, 0, x * 0.35]}>
              <boxGeometry args={[0.16, 0.34, 0.2]} />
              <meshLambertMaterial color={i % 2 === 0 ? color : shade(color, 0.92)} />
            </mesh>
          ))}
        </group>
      )}
      {style === 'ponytail' && (
        <group name="hair-sway-a" position={[0, 0.24, -0.28]}>
          <mesh position={[0, -0.3, -0.08]} rotation={[0.35, 0, 0]}>
            <coneGeometry args={[0.12, 0.62, 6]} />
            <meshLambertMaterial color={color} />
          </mesh>
        </group>
      )}
      {style === 'wavy' && (
        <group>
          {[[-0.2, -0.02, -0.26], [0.05, -0.08, -0.3], [0.24, 0, -0.22]].map(([x, y, z], i) => (
            <mesh key={i} position={[x, y, z]}>
              <sphereGeometry args={[0.17 - i * 0.02, 8, 6]} />
              <meshLambertMaterial color={i === 1 ? shade(color, 0.9) : color} />
            </mesh>
          ))}
        </group>
      )}
      {style === 'fluffy' && (
        <group>
          {[[-0.28, 0.18, 0.06], [0.28, 0.18, 0.06], [-0.2, 0.26, -0.18], [0.2, 0.26, -0.18], [0, 0.32, -0.06]].map(([x, y, z], i) => (
            <mesh key={i} position={[x, y, z]}>
              <sphereGeometry args={[0.14, 8, 6]} />
              <meshLambertMaterial color={i % 2 === 0 ? shade(color, 1.08) : color} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
}

// ─── Accessories ───────────────────────────────────────────────────────────────

function Accessory({ id, accent }: { id: AvatarConfig['accessory']; accent: string }) {
  if (id === 'glasses') {
    return (
      <group position={[0, 0.02, 0.3]}>
        <mesh position={[-0.12, 0, 0]}>
          <torusGeometry args={[0.09, 0.016, 8, 20]} />
          <meshBasicMaterial color="#3a3a40" />
        </mesh>
        <mesh position={[0.12, 0, 0]}>
          <torusGeometry args={[0.09, 0.016, 8, 20]} />
          <meshBasicMaterial color="#3a3a40" />
        </mesh>
        <mesh>
          <boxGeometry args={[0.13, 0.02, 0.02]} />
          <meshBasicMaterial color="#3a3a40" />
        </mesh>
      </group>
    );
  }
  if (id === 'headphones') {
    return (
      <group position={[0, 0.08, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.37, 0.035, 8, 20, Math.PI]} />
          <meshLambertMaterial color="#2c2f36" />
        </mesh>
        <mesh position={[-0.36, -0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.11, 0.11, 0.09, 12]} />
          <meshLambertMaterial color={accent} />
        </mesh>
        <mesh position={[0.36, -0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.11, 0.11, 0.09, 12]} />
          <meshLambertMaterial color={accent} />
        </mesh>
      </group>
    );
  }
  if (id === 'foxears') {
    return (
      <group position={[0, 0.24, 0]}>
        <mesh position={[-0.16, 0.08, 0]} rotation={[0, 0, -0.3]}>
          <coneGeometry args={[0.09, 0.26, 5]} />
          <meshLambertMaterial color="#d9a06b" />
        </mesh>
        <mesh position={[0.16, 0.08, 0]} rotation={[0, 0, 0.3]}>
          <coneGeometry args={[0.09, 0.26, 5]} />
          <meshLambertMaterial color="#d9a06b" />
        </mesh>
        <mesh position={[-0.16, 0.07, 0.05]} rotation={[0, 0, -0.3]}>
          <coneGeometry args={[0.05, 0.16, 5]} />
          <meshLambertMaterial color="#f6e3d3" />
        </mesh>
        <mesh position={[0.16, 0.07, 0.05]} rotation={[0, 0, 0.3]}>
          <coneGeometry args={[0.05, 0.16, 5]} />
          <meshLambertMaterial color="#f6e3d3" />
        </mesh>
      </group>
    );
  }
  if (id === 'scarf') {
    return (
      <group position={[0, -0.24, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.2, 0.07, 10, 18]} />
          <meshLambertMaterial color={accent} />
        </mesh>
        <group name="scarf-tail" position={[0.08, -0.12, 0.12]}>
          <mesh rotation={[0.3, 0, 0.2]}>
            <boxGeometry args={[0.11, 0.34, 0.05]} />
            <meshLambertMaterial color={shade(accent, 0.9)} />
          </mesh>
        </group>
      </group>
    );
  }
  if (id === 'lantern') {
    // The lantern is rendered by the rig itself (it floats beside the body,
    // not on the head) — nothing to draw here.
    return null;
  }
  return null;
}

// ─── The rig ───────────────────────────────────────────────────────────────────

interface JointTargets {
  legL: number; legR: number;
  armLX: number; armRX: number; armLZ: number; armRZ: number;
  rootY: number; lean: number; headTilt: number;
}

const POSE_TARGETS: Record<AvatarPose, JointTargets> = {
  idle:     { legL: 0, legR: 0, armLX: 0.08, armRX: 0.08, armLZ: 0.1, armRZ: -0.1, rootY: 0, lean: 0, headTilt: 0 },
  walking:  { legL: 0, legR: 0, armLX: 0, armRX: 0, armLZ: 0.08, armRZ: -0.08, rootY: 0, lean: 0.04, headTilt: 0 },
  studying: { legL: -1.42, legR: -1.3, armLX: -1.15, armRX: -1.05, armLZ: 0.18, armRZ: -0.18, rootY: -0.36, lean: 0.14, headTilt: 0.1 },
  // Chair / cushion sit: hips and knees at ~90°, torso upright, hands resting on the lap.
  seated:   { legL: -1.5, legR: -1.48, armLX: -0.62, armRX: -0.62, armLZ: 0.12, armRZ: -0.12, rootY: -0.44, lean: 0.05, headTilt: 0.03 },
  singing:  { legL: 0.1, legR: -0.1, armLX: -2.45, armRX: -2.45, armLZ: -0.55, armRZ: 0.55, rootY: 0, lean: -0.06, headTilt: 0 },
  jump:     { legL: -0.5, legR: -0.35, armLX: -0.5, armRX: -0.5, armLZ: -0.85, armRZ: 0.85, rootY: 0, lean: 0.08, headTilt: -0.1 },
};

export function AnimeAvatar({ config, pose = 'idle', poseRef, walkRef, emote, companionMood }: AnimeAvatarProps) {
  const character = CHARACTERS.find((c) => c.id === config.character) ?? CHARACTERS[0];
  const outfit = OUTFITS.find((o) => o.id === config.outfit) ?? OUTFITS[0];
  const hairColor = HAIR_COLORS.find((h) => h.id === config.hairColor) ?? HAIR_COLORS[0];
  const reduce3d = useNexus((s) => s.settings.reduce3d);
  const motion = useEffectiveMotion();
  // Arm / emote motion: only runs at full motion without reduce3d.
  const armAmp = armMotionScale(reduce3d, motion);

  // Face texture + blink driver.
  const face = useMemo(() => makeFaceTexture(), []);
  const closedRef = useRef(false);
  const drawRef = useRef<() => void>(() => {});
  useEffect(() => () => face.tex.dispose(), [face]);
  useEffect(() => {
    drawRef.current = () => drawFace(face.ctx, face.tex, {
      eyeColor: character.eyeColor, faceMark: character.faceMark, closed: closedRef.current,
    });
    drawRef.current();
  }, [face, character.eyeColor, character.faceMark]);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const blink = () => {
      if (!alive) return;
      closedRef.current = true;
      drawRef.current();
      window.setTimeout(() => {
        if (!alive) return;
        closedRef.current = false;
        drawRef.current();
      }, 130);
      timer = window.setTimeout(blink, 2400 + Math.random() * 3200);
    };
    timer = window.setTimeout(blink, 1800 + Math.random() * 2000);
    return () => { alive = false; window.clearTimeout(timer); };
  }, []);

  // Joint refs (all animation happens here, never through React state).
  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const elbowL = useRef<THREE.Group>(null);
  const elbowR = useRef<THREE.Group>(null);
  const wristL = useRef<THREE.Group>(null);
  const wristR = useRef<THREE.Group>(null);
  const fingerL = useRef<THREE.Group>(null);
  const fingerR = useRef<THREE.Group>(null);
  const lantern = useRef<THREE.Group>(null);
  const book = useRef<THREE.Group>(null);
  const joints = useRef<JointTargets>({ ...POSE_TARGETS.idle });
  /** Sway nodes resolved once per mount by name (compiler-safe, no ref props). */
  const sway = useRef<{ a?: THREE.Object3D; b?: THREE.Object3D; scarf?: THREE.Object3D; coat?: THREE.Object3D }>({});

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const step = Math.min(1, dt * 11);
    const currentPose: AvatarPose = poseRef ? poseRef.current : pose;
    const target = POSE_TARGETS[currentPose];
    const j = joints.current;
    j.legL += (target.legL - j.legL) * step;
    j.legR += (target.legR - j.legR) * step;
    j.armLX += (target.armLX - j.armLX) * step;
    j.armRX += (target.armRX - j.armRX) * step;
    j.armLZ += (target.armLZ - j.armLZ) * step;
    j.armRZ += (target.armRZ - j.armRZ) * step;
    j.lean += (target.lean - j.lean) * step;
    j.rootY += (target.rootY - j.rootY) * step;
    j.headTilt += (target.headTilt - j.headTilt) * step;

    // Resolve named sway nodes lazily (hair styles and accessories come and go
    // with the config; the lookup is skipped once found).
    if (root.current) {
      if (!sway.current.a) sway.current.a = root.current.getObjectByName('hair-sway-a') ?? undefined;
      if (!sway.current.b) sway.current.b = root.current.getObjectByName('hair-sway-b') ?? undefined;
      if (!sway.current.scarf) sway.current.scarf = root.current.getObjectByName('scarf-tail') ?? undefined;
      if (!sway.current.coat) sway.current.coat = root.current.getObjectByName('coat-tail') ?? undefined;
    }

    const phase = walkRef?.current ?? 0;
    const walking = currentPose === 'walking';
    const legSwing = walking ? Math.sin(phase) : 0;
    const armSwing = legSwing * armAmp;
    const bounce = currentPose === 'singing' ? Math.abs(Math.sin(t * 5)) * 0.08 * armAmp : 0;

    // ── Articulated arm defaults: breathing shoulders, soft elbows, live wrists ──
    const lerp = THREE.MathUtils.lerp;
    let armLX = j.armLX - (walking ? armSwing * 0.55 : 0);
    let armRX = j.armRX + (walking ? armSwing * 0.55 : 0);
    let armLZ = j.armLZ;
    let armRZ = j.armRZ;
    let elbowLX = -0.14 + Math.sin(t * 1.6) * 0.03 * armAmp;
    let elbowRX = -0.14 + Math.sin(t * 1.6 + 0.7) * 0.03 * armAmp;
    let wristLX = 0;
    let wristRX = 0;
    let wristLZ = Math.sin(t * 1.3) * 0.05 * armAmp;
    let wristRZ = Math.sin(t * 1.3 + 0.6) * 0.05 * armAmp;
    let fingerLX = 0;
    let fingerRX = 0;
    let headX = j.headTilt;
    let headZ = 0;
    let twist = 0;
    let rootY = j.rootY + bounce + (walking ? Math.abs(Math.sin(phase * 2)) * 0.03 * armAmp : 0);
    let lean = j.lean;

    if (walking) {
      // Forward swing bends the elbow forward (negative X); wrist follows.
      elbowLX -= Math.max(0, armSwing) * 0.4;
      elbowRX -= Math.max(0, -armSwing) * 0.4;
      wristLX = armSwing * 0.16;
      wristRX = -armSwing * 0.16;
    }
    if (currentPose === 'studying') {
      // Right hand writes, left hand steadies the book (forearms fold forward).
      elbowRX = -0.78;
      elbowLX = -0.85;
      wristRX = Math.sin(t * 9) * 0.3 * armAmp;
      wristRZ = Math.sin(t * 9 + 0.6) * 0.12 * armAmp;
      fingerRX = 0.4 + Math.abs(Math.sin(t * 9)) * 0.35 * armAmp;
      wristLX = Math.sin(t * 1.4) * 0.06 * armAmp;
    }
    if (currentPose === 'seated') {
      // Relaxed lap rest with a slow breathing sway and a soft head turn.
      elbowLX = -1.02 + Math.sin(t * 1.5) * 0.03 * armAmp;
      elbowRX = -0.98 + Math.sin(t * 1.5 + 0.5) * 0.03 * armAmp;
      wristLX = 0.08;
      wristRX = 0.08;
      headX = headX + Math.sin(t * 1.4 + 0.3) * 0.035 * armAmp;
      headZ = Math.sin(t * 1.1) * 0.05 * armAmp;
    }
    if (currentPose === 'singing') {
      // Rhythmic hand taps + open-palm sway.
      elbowLX = -0.35 - Math.abs(Math.sin(t * 3)) * 0.3 * armAmp;
      elbowRX = -0.35 - Math.abs(Math.sin(t * 3 + 0.5)) * 0.3 * armAmp;
      wristLZ = Math.sin(t * 3) * 0.28 * armAmp;
      wristRZ = Math.sin(t * 3 + 0.4) * 0.28 * armAmp;
      headZ = Math.sin(t * 2.2) * 0.14 * armAmp;
    }

    // Emote blend (eased in/out by the shared rig helper). Stopped motion skips
    // the emote entirely.
    const em = emote && armAmp > 0 ? emoteAt(emote.id, performance.now() - emote.start) : null;
    if (em) {
      const q = em.joints;
      const w = em.weight * armAmp;
      armLX = lerp(armLX, q.armLX, w);
      armRX = lerp(armRX, q.armRX, w);
      armLZ = lerp(armLZ, q.armLZ, w);
      armRZ = lerp(armRZ, q.armRZ, w);
      elbowLX = lerp(elbowLX, q.elbowL, w);
      elbowRX = lerp(elbowRX, q.elbowR, w);
      wristLX = lerp(wristLX, q.wristLX, w);
      wristRX = lerp(wristRX, q.wristRX, w);
      wristLZ = lerp(wristLZ, q.wristLZ, w);
      wristRZ = lerp(wristRZ, q.wristRZ, w);
      fingerLX = lerp(fingerLX, q.fingerL, w);
      fingerRX = lerp(fingerRX, q.fingerR, w);
      headX = lerp(headX, q.headX, w);
      headZ = lerp(headZ, q.headZ, w);
      twist = lerp(twist, q.twist, w);
      lean = lerp(lean, q.lean, w);
      rootY = lerp(rootY, q.rootY, w);
    }

    // AI companion acting: same articulated joints, driven by the conversation.
    if (companionMood && armAmp > 0) {
      const q = companionAt(companionMood, t);
      const w = companionMood === 'idle' ? 0.65 : 0.92;
      armLX = lerp(armLX, q.armLX, w);
      armRX = lerp(armRX, q.armRX, w);
      armLZ = lerp(armLZ, q.armLZ, w);
      armRZ = lerp(armRZ, q.armRZ, w);
      elbowLX = lerp(elbowLX, q.elbowL, w);
      elbowRX = lerp(elbowRX, q.elbowR, w);
      wristLX = lerp(wristLX, q.wristLX, w);
      wristRX = lerp(wristRX, q.wristRX, w);
      wristLZ = lerp(wristLZ, q.wristLZ, w);
      wristRZ = lerp(wristRZ, q.wristRZ, w);
      fingerLX = lerp(fingerLX, q.fingerL, w);
      fingerRX = lerp(fingerRX, q.fingerR, w);
      headX = lerp(headX, q.headX, w);
      headZ = lerp(headZ, q.headZ, w);
      twist = lerp(twist, q.twist, w);
      lean = lerp(lean, q.lean, w);
      rootY = lerp(rootY, q.rootY, w);
    }

    if (legL.current) legL.current.rotation.x = j.legL + (walking ? legSwing * 0.62 : 0);
    if (legR.current) legR.current.rotation.x = j.legR - (walking ? legSwing * 0.62 : 0);
    if (armL.current) {
      armL.current.rotation.x = armLX;
      armL.current.rotation.z = armLZ;
    }
    if (armR.current) {
      armR.current.rotation.x = armRX;
      armR.current.rotation.z = armRZ;
    }
    if (elbowL.current) elbowL.current.rotation.x = elbowLX;
    if (elbowR.current) elbowR.current.rotation.x = elbowRX;
    if (wristL.current) {
      wristL.current.rotation.x = wristLX;
      wristL.current.rotation.z = wristLZ;
    }
    if (wristR.current) {
      wristR.current.rotation.x = wristRX;
      wristR.current.rotation.z = wristRZ;
    }
    if (fingerL.current) fingerL.current.rotation.x = -fingerLX;
    if (fingerR.current) fingerR.current.rotation.x = -fingerRX;
    if (root.current) root.current.position.y = rootY;
    if (torso.current) {
      // Idle / seated breathing + walk lean + emote twist.
      const breathing = (currentPose === 'idle' || currentPose === 'seated') && !em;
      torso.current.rotation.x = lean + (breathing ? Math.sin(t * 2.1) * (currentPose === 'seated' ? 0.018 : 0.012) * armAmp : 0);
      torso.current.rotation.y = twist;
      torso.current.scale.y = breathing ? 1 + Math.sin(t * 2.1) * 0.015 * armAmp : 1;
    }
    if (head.current) {
      head.current.rotation.x = headX;
      head.current.rotation.z = headZ;
    }
    // Hair + scarf sway.
    const swayAmp = walking ? 0.16 : 0.07;
    if (sway.current.a) sway.current.a.rotation.z = Math.sin(t * 1.7) * swayAmp;
    if (sway.current.b) sway.current.b.rotation.z = -Math.sin(t * 1.7 + 0.4) * swayAmp;
    if (sway.current.scarf) sway.current.scarf.rotation.x = 0.2 + Math.sin(t * 2.2) * 0.1;
    if (sway.current.coat) {
      // Coat tails lag behind the walk cycle so the silhouette reads from behind.
      const coatSwing = walking ? Math.sin(phase * 2) * 0.14 : Math.sin(t * 1.8) * 0.05;
      sway.current.coat.rotation.x = 0.12 + coatSwing * armAmp;
    }
    if (lantern.current) {
      lantern.current.position.y = 1.34 + Math.sin(t * 1.5) * 0.07;
      lantern.current.rotation.y = t * 0.8;
    }
    if (book.current) {
      book.current.visible = currentPose === 'studying';
      // Gentle glow pulse on the open pages.
      const pages = book.current.children[1] as THREE.Mesh | undefined;
      if (pages) {
        const mat = pages.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.75 + Math.sin(t * 3.2) * 0.2;
      }
    }
  });

  const skin = character.skin;
  const top = outfit.top;
  const bottom = outfit.bottom;
  const trim = outfit.trim;
  const torsoW = outfit.wide ? 0.68 : 0.58;

  return (
    <group ref={root}>
      {/* Legs — pivot at the hip. */}
      <group ref={legL} position={[-0.15, 0.74, 0]}>
        <mesh position={[0, -0.34, 0]}>
          <boxGeometry args={[0.2, 0.7, 0.23]} />
          <meshLambertMaterial color={bottom} />
        </mesh>
        <mesh position={[0, -0.66, 0.03]}>
          <boxGeometry args={[0.22, 0.12, 0.3]} />
          <meshLambertMaterial color={shade(bottom, 0.55)} />
        </mesh>
      </group>
      <group ref={legR} position={[0.15, 0.74, 0]}>
        <mesh position={[0, -0.34, 0]}>
          <boxGeometry args={[0.2, 0.7, 0.23]} />
          <meshLambertMaterial color={bottom} />
        </mesh>
        <mesh position={[0, -0.66, 0.03]}>
          <boxGeometry args={[0.22, 0.12, 0.3]} />
          <meshLambertMaterial color={shade(bottom, 0.55)} />
        </mesh>
      </group>

      {/* Skirts & robes. */}
      {outfit.cut >= 1 && (
        <mesh position={[0, outfit.cut === 2 ? 0.6 : 0.78, 0]}>
          <cylinderGeometry args={[outfit.cut === 2 ? 0.33 : 0.28, outfit.cut === 2 ? 0.58 : 0.46, outfit.cut === 2 ? 0.9 : 0.42, 10]} />
          <meshLambertMaterial color={outfit.cut === 2 ? shade(bottom, 1.1) : bottom} />
        </mesh>
      )}
      {outfit.cut === 2 && (
        <mesh position={[0, 1.02, 0]}>
          <cylinderGeometry args={[0.34, 0.36, 0.08, 10]} />
          <meshLambertMaterial color={trim} />
        </mesh>
      )}

      {/* Torso. */}
      <group ref={torso} position={[0, 0.74, 0]}>
        <mesh position={[0, 0.32, 0]}>
          <boxGeometry args={[torsoW, 0.62, 0.34]} />
          <meshStandardMaterial color={top} roughness={0.72} metalness={0.04} />
        </mesh>
        {/* Collar — softly lit trim keeps the head/shoulder line readable at night. */}
        <mesh position={[0, 0.58, 0.08]}>
          <boxGeometry args={[0.3, 0.08, 0.2]} />
          <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.35} roughness={0.5} metalness={0.12} />
        </mesh>
        {/* Shoulder epaulettes: crisp accent trim on both sides. */}
        {[-1, 1].map((sx) => (
          <mesh key={sx} position={[sx * (torsoW / 2 - 0.04), 0.615, 0]}>
            <boxGeometry args={[0.16, 0.05, 0.3]} />
            <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.45} roughness={0.5} metalness={0.12} />
          </mesh>
        ))}
        {/* Button row. */}
        {[0.14, 0.3, 0.46].map((y) => (
          <mesh key={y} position={[0, y, 0.18]}>
            <boxGeometry args={[0.05, 0.05, 0.03]} />
            <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.4} roughness={0.5} />
          </mesh>
        ))}
        {/* Back crest above the backpack — a bright anchor from behind at night. */}
        <mesh position={[0, 0.6, -0.185]}>
          <boxGeometry args={[0.2, 0.12, 0.04]} />
          <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.75} roughness={0.45} metalness={0.2} />
        </mesh>
        {/* Coat tails / haori hem — sway behind the hips while walking. */}
        <group name="coat-tail" position={[0, 0.06, -0.16]}>
          {[-0.17, 0.17].map((cx) => (
            <mesh key={cx} position={[cx, -0.2, -0.04]} rotation-x={-0.08}>
              <boxGeometry args={[0.26, 0.46, 0.06]} />
              <meshStandardMaterial color={shade(top, 0.92)} roughness={0.78} />
            </mesh>
          ))}
          <mesh position={[0, -0.45, -0.075]}>
            <boxGeometry args={[0.6, 0.055, 0.06]} />
            <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.5} roughness={0.5} />
          </mesh>
        </group>
        {/* Backpack — the student tell. */}
        <mesh position={[0, 0.3, -0.25]}>
          <boxGeometry args={[0.4, 0.44, 0.16]} />
          <meshStandardMaterial color={character.accent} roughness={0.68} metalness={0.05} emissive={character.accent} emissiveIntensity={0.12} />
        </mesh>
        {/* Backpack pocket highlight. */}
        <mesh position={[0, 0.26, -0.335]}>
          <boxGeometry args={[0.26, 0.18, 0.04]} />
          <meshStandardMaterial color={trim} emissive={character.accent} emissiveIntensity={0.4} roughness={0.55} />
        </mesh>

        {/* Arms — shoulder → upper arm → elbow → forearm → wrist/hand → fingers. */}
        <group ref={armL} position={[-(torsoW / 2 + 0.09), 0.52, 0]}>
          <mesh position={[0, -0.18, 0]}>
            <boxGeometry args={[0.17, 0.36, 0.19]} />
            <meshLambertMaterial color={top} />
          </mesh>
          <group ref={elbowL} position={[0, -0.36, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <boxGeometry args={[0.15, 0.26, 0.17]} />
              <meshLambertMaterial color={top} />
            </mesh>
            <mesh position={[0, -0.25, 0]}>
              <boxGeometry args={[0.165, 0.05, 0.185]} />
              <meshLambertMaterial color={shade(top, 0.85)} />
            </mesh>
            <group ref={wristL} position={[0, -0.27, 0]}>
              <mesh position={[0, -0.06, 0]}>
                <boxGeometry args={[0.12, 0.11, 0.14]} />
                <meshLambertMaterial color={skin} />
              </mesh>
              <mesh position={[0.065, -0.05, 0.04]}>
                <boxGeometry args={[0.045, 0.06, 0.055]} />
                <meshLambertMaterial color={skin} />
              </mesh>
              <group ref={fingerL} position={[0, -0.115, 0]}>
                <mesh position={[0.028, -0.035, 0.025]}>
                  <boxGeometry args={[0.042, 0.075, 0.045]} />
                  <meshLambertMaterial color={skin} />
                </mesh>
                <mesh position={[-0.028, -0.035, 0.015]}>
                  <boxGeometry args={[0.042, 0.075, 0.045]} />
                  <meshLambertMaterial color={skin} />
                </mesh>
              </group>
            </group>
          </group>
        </group>
        <group ref={armR} position={[torsoW / 2 + 0.09, 0.52, 0]}>
          <mesh position={[0, -0.18, 0]}>
            <boxGeometry args={[0.17, 0.36, 0.19]} />
            <meshLambertMaterial color={top} />
          </mesh>
          <group ref={elbowR} position={[0, -0.36, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <boxGeometry args={[0.15, 0.26, 0.17]} />
              <meshLambertMaterial color={top} />
            </mesh>
            <mesh position={[0, -0.25, 0]}>
              <boxGeometry args={[0.165, 0.05, 0.185]} />
              <meshLambertMaterial color={shade(top, 0.85)} />
            </mesh>
            <group ref={wristR} position={[0, -0.27, 0]}>
              <mesh position={[0, -0.06, 0]}>
                <boxGeometry args={[0.12, 0.11, 0.14]} />
                <meshLambertMaterial color={skin} />
              </mesh>
              <mesh position={[-0.065, -0.05, 0.04]}>
                <boxGeometry args={[0.045, 0.06, 0.055]} />
                <meshLambertMaterial color={skin} />
              </mesh>
              <group ref={fingerR} position={[0, -0.115, 0]}>
                <mesh position={[0.028, -0.035, 0.025]}>
                  <boxGeometry args={[0.042, 0.075, 0.045]} />
                  <meshLambertMaterial color={skin} />
                </mesh>
                <mesh position={[-0.028, -0.035, 0.015]}>
                  <boxGeometry args={[0.042, 0.075, 0.045]} />
                  <meshLambertMaterial color={skin} />
                </mesh>
              </group>
            </group>
          </group>
        </group>

        {/* Head. */}
        <group ref={head} position={[0, 0.78, 0]}>
          <mesh position={[0, -0.1, 0]}>
            <cylinderGeometry args={[0.09, 0.1, 0.12, 8]} />
            <meshLambertMaterial color={shade(skin, 0.85)} />
          </mesh>
          <mesh scale={[1, 0.96, 0.94]}>
            <sphereGeometry args={[0.34, 20, 16]} />
            <meshLambertMaterial color={skin} />
          </mesh>
          {/* Face plane (canvas: layered eyes + blink + blush). */}
          <mesh position={[0, 0.01, 0.3]}>
            <planeGeometry args={[0.5, 0.5]} />
            <meshBasicMaterial map={face.tex} transparent depthWrite={false} />
          </mesh>
          <HairStyle style={config.hair} color={hairColor.hex} />
          <Accessory id={config.accessory} accent={character.accent} />
        </group>
      </group>

      {/* Floating lantern rides outside the torso so the scarf ref is free. */}
      {config.accessory === 'lantern' && (
        <group ref={lantern} position={[0.52, 1.34, 0.08]}>
          <mesh>
            <boxGeometry args={[0.16, 0.2, 0.16]} />
            <meshBasicMaterial color="#ffcf7d" />
          </mesh>
          <mesh position={[0, 0.13, 0]}>
            <boxGeometry args={[0.2, 0.05, 0.2]} />
            <meshLambertMaterial color="#3a3a40" />
          </mesh>
        </group>
      )}

      {/* The glowing study book — visible only in the studying pose. */}
      <group ref={book} position={[0, 0.94, 0.42]} visible={false}>
        <mesh rotation={[0.5, 0, 0]}>
          <boxGeometry args={[0.4, 0.07, 0.3]} />
          <meshLambertMaterial color="#7a4a2d" />
        </mesh>
        <mesh position={[0, 0.05, 0.02]} rotation={[0.42, 0, 0]}>
          <planeGeometry args={[0.34, 0.24]} />
          <meshBasicMaterial color="#ffe9b0" transparent opacity={0.85} />
        </mesh>
      </group>
    </group>
  );
}
