'use client';

// ─── Bedrock skin avatar — exact humanoid UV mapping ──────────────────────────
// Renders real Minecraft Bedrock skins (.mcpack packs or plain skin PNGs) on a
// humanoid rig whose boxes are UV-mapped to the standard 64×64 skin atlas:
// head + hat/hair overlay, torso + jacket overlay, arms (4px classic / 3px
// slim) + sleeve overlays, legs + pants overlays. Overlay boxes are inflated
// by +0.04 scale and drawn with alphaTest + DoubleSide so 3D hair, hoodies and
// collars pop cleanly with zero z-fighting. Textures use NearestFilter and
// sRGB so every texel stays razor sharp. Legacy 64×32 (and 128×64) skins are
// remapped on a canvas: right-limb texels are mirrored into the left-limb
// slots (faces flipped, inner/outer sides swapped) exactly like the game does.
//
// The rig mirrors the procedural AnimeAvatar's motion system (idle breathing,
// walk swing, seated studying with a glowing book, break cheer/sing, jump) so
// the two avatars are drop-in replacements for each other — see CharacterAvatar.

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AnimeAvatar, type AvatarPose } from './AnimeAvatar';
import type { AvatarConfig } from '@/lib/nexus/wardrobe-catalog';
import type { AvatarSkin } from '@/lib/nexus/skin-catalog';

export type { AvatarSkin };

/** World units per skin pixel — the rig is 32px tall ≈ the AnimeAvatar's 1.86. */
const PIXEL = 1.86 / 32;
/** Overlay (second layer) inflation, per the campus spec: +0.04 scale. */
const OVERLAY_SCALE = 1.04;

// ─── Box UV mapping (standard Bedrock atlas, 64-space × scale) ────────────────

/**
 * A BoxGeometry with per-face UVs mapped onto the classic box unwrap:
 *   row 1:  top | bottom      (u+D … u+D+2W, v … v+D)
 *   row 2:  right | front | left | back
 * `u`/`v` are the region origin in 64-space; `s` scales for 128px skins.
 * The geometry dims may differ from the UV dims (overlays are inflated but
 * sample the very same texels).
 */
function boxWithUV(
  geoW: number, geoH: number, geoD: number,
  u: number, v: number, uvW: number, uvH: number, uvD: number,
  s: number,
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(geoW, geoH, geoD);
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  const P = (n: number) => n * s;

  // BoxGeometry face order is px, nx, py, ny, pz, nz and every face's four
  // vertices default to (0,1) (1,1) (0,0) (1,0) — i.e. top-left, top-right,
  // bottom-left, bottom-right as seen from OUTSIDE the face. The character
  // faces +z, so its right side is −x: the atlas "right" region lands on the
  // nx face and the atlas "left" region on the px face.
  const faces: Array<[number, number, number, number]> = [
    [P(u + uvD + uvW), P(v + uvD), P(u + uvD + uvW + uvD), P(v + uvD + uvH)], // px: left side
    [P(u), P(v + uvD), P(u + uvD), P(v + uvD + uvH)],                         // nx: right side
    [P(u + uvD), P(v), P(u + uvD + uvW), P(v + uvD)],                         // py: top
    [P(u + uvD + uvW), P(v), P(u + uvD + 2 * uvW), P(v + uvD)],               // ny: bottom
    [P(u + uvD), P(v + uvD), P(u + uvD + uvW), P(v + uvD + uvH)],             // pz: front
    [P(u + 2 * uvD + uvW), P(v + uvD), P(u + 2 * uvD + 2 * uvW), P(v + uvD + uvH)], // nz: back
  ];
  const texSize = 64 * s;
  faces.forEach(([x1, y1, x2, y2], f) => {
    // Image-space y grows downward; GL v grows upward.
    const corners: Array<[number, number]> = [
      [x1 / texSize, 1 - y1 / texSize],
      [x2 / texSize, 1 - y1 / texSize],
      [x1 / texSize, 1 - y2 / texSize],
      [x2 / texSize, 1 - y2 / texSize],
    ];
    for (let i = 0; i < 4; i += 1) uvAttr.setXY(f * 4 + i, corners[i]![0], corners[i]![1]);
  });
  uvAttr.needsUpdate = true;
  return geo;
}

// ─── Texture pipeline (load → legacy remap → nearest-neighbour CanvasTexture) ─

const textureCache = new Map<string, THREE.Texture>();

/** Copy a skin image to a square canvas; legacy 64×32/128×64 skins get their
 *  right-limb texels mirrored into the left-limb slots, faces flipped and
 *  inner/outer sides swapped — the exact vanilla conversion. */
function normalizeSkinCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const s = w / 64;
  const canvas = document.createElement('canvas');
  canvas.width = 64 * s;
  canvas.height = 64 * s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
  if (h === w) return canvas; // modern square layout — nothing to remap

  const R = (n: number) => n * s;
  const mirror = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number) => {
    ctx.save();
    ctx.translate(R(dx + sw), R(dy));
    ctx.scale(-1, 1);
    ctx.drawImage(img, R(sx), R(sy), R(sw), R(sh), 0, 0, R(sw), R(sh));
    ctx.restore();
  };
  // Right leg (0,16) → left leg (16,48): outer↔outer, inner↔inner, mirrored.
  mirror(4, 16, 4, 4, 20, 48);    // top
  mirror(8, 16, 4, 4, 24, 48);    // bottom
  mirror(0, 20, 4, 12, 24, 52);   // l.left  ← r.right (outer side)
  mirror(8, 20, 4, 12, 16, 52);   // l.right ← r.left  (inner side)
  mirror(4, 20, 4, 12, 20, 52);   // front
  mirror(12, 20, 4, 12, 28, 52);  // back
  // Right arm (40,16) → left arm (32,48).
  mirror(44, 16, 4, 4, 36, 48);   // top
  mirror(48, 16, 4, 4, 40, 48);   // bottom
  mirror(40, 20, 4, 12, 40, 52);  // l.left  ← r.right (outer side)
  mirror(48, 20, 4, 12, 32, 52);  // l.right ← r.left  (inner side)
  mirror(44, 20, 4, 12, 36, 52);  // front
  mirror(52, 20, 4, 12, 44, 52);  // back
  return canvas;
}

/** Loads (and caches) a skin texture with pixel-perfect sampling. Cache hits
 *  resolve synchronously at render time; only cold loads go through state. */
function useSkinTexture(url: string | null): THREE.Texture | null {
  const [asyncHit, setAsyncHit] = useState<{ url: string; texture: THREE.Texture } | null>(null);

  useEffect(() => {
    if (!url || textureCache.has(url)) return; // nothing to load
    let disposed = false;
    const loader = new THREE.TextureLoader();
    loader.load(url, (loaded) => {
      const image = loaded.image as HTMLImageElement | undefined;
      loaded.dispose(); // we build our own CanvasTexture from the pixels
      if (!image) return;
      const texture = new THREE.CanvasTexture(normalizeSkinCanvas(image));
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      textureCache.set(url, texture);
      if (!disposed) setAsyncHit({ url, texture });
    }, undefined, () => {
      // Load failure: leave uncached — the caller renders the fallback.
    });
    return () => { disposed = true; };
  }, [url]);

  if (!url) return null;
  return textureCache.get(url) ?? (asyncHit && asyncHit.url === url ? asyncHit.texture : null);
}

// ─── Rig pieces ───────────────────────────────────────────────────────────────

interface SkinBoxProps {
  dims: [number, number, number];
  uv: [number, number];
  uvDims: [number, number, number];
  material: THREE.Material;
  position?: [number, number, number];
  scale: number;
}

/** One body box (base layer or inflated overlay) with its atlas region. */
function SkinBox({ dims, uv, uvDims, material, position, scale }: SkinBoxProps) {
  const geometry = useMemo(
    () => boxWithUV(dims[0], dims[1], dims[2], uv[0], uv[1], uvDims[0], uvDims[1], uvDims[2], scale),
    [dims, uv, uvDims, scale],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material} position={position} />;
}

// ─── Pose system (mirrors the AnimeAvatar joints 1:1) ─────────────────────────

interface JointTargets {
  legL: number; legR: number;
  armLX: number; armRX: number; armLZ: number; armRZ: number;
  rootY: number; lean: number; headTilt: number;
}

const POSE_TARGETS: Record<AvatarPose, JointTargets> = {
  idle:     { legL: 0, legR: 0, armLX: 0.06, armRX: 0.06, armLZ: 0.08, armRZ: -0.08, rootY: 0, lean: 0, headTilt: 0 },
  walking:  { legL: 0, legR: 0, armLX: 0, armRX: 0, armLZ: 0.06, armRZ: -0.06, rootY: 0, lean: 0.05, headTilt: 0 },
  studying: { legL: -1.42, legR: -1.3, armLX: -1.15, armRX: -1.05, armLZ: 0.18, armRZ: -0.18, rootY: -0.36, lean: 0.14, headTilt: 0.1 },
  singing:  { legL: 0.1, legR: -0.1, armLX: -2.45, armRX: -2.45, armLZ: -0.55, armRZ: 0.55, rootY: 0, lean: -0.06, headTilt: 0 },
  jump:     { legL: -0.5, legR: -0.35, armLX: -0.5, armRX: -0.5, armLZ: -0.85, armRZ: 0.85, rootY: 0, lean: 0.08, headTilt: -0.1 },
};

export interface BedrockSkinAvatarProps {
  skin: AvatarSkin;
  /** Static pose (shop preview). Ignored while `poseRef` is provided. */
  pose?: AvatarPose;
  /** Live pose channel from the player controller. */
  poseRef?: MutableRefObject<AvatarPose>;
  /** Shared walk-cycle phase (0 when still). */
  walkRef?: MutableRefObject<number>;
}

export function BedrockSkinAvatar({ skin, pose = 'idle', poseRef, walkRef }: BedrockSkinAvatarProps) {
  const texture = useSkinTexture(skin.textureUrl);

  const baseMat = useMemo(
    () => new THREE.MeshLambertMaterial(texture ? { map: texture } : {}),
    [texture],
  );
  const overlayMat = useMemo(
    () => new THREE.MeshLambertMaterial(
      texture ? { map: texture, alphaTest: 0.5, side: THREE.DoubleSide } : { alphaTest: 0.5, side: THREE.DoubleSide },
    ),
    [texture],
  );
  useEffect(() => () => { baseMat.dispose(); overlayMat.dispose(); }, [baseMat, overlayMat]);

  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const book = useRef<THREE.Group>(null);
  const joints = useRef<JointTargets>({ ...POSE_TARGETS.idle });

  // Pixel metrics — slim arms are 3px wide instead of 4px.
  const s = skin.resolution === '128x128' || skin.resolution === '128x64' ? 2 : 1;
  const armW = skin.armModel === 'slim' ? 3 : 4;
  const armX = skin.armModel === 'slim' ? 0.5 : 1; // box centre offset from the shoulder pivot
  const inflate = (d: number): number => d * OVERLAY_SCALE;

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
    j.rootY += (target.rootY - j.rootY) * step;
    j.lean += (target.lean - j.lean) * step;
    j.headTilt += (target.headTilt - j.headTilt) * step;

    const phase = walkRef?.current ?? 0;
    const walking = currentPose === 'walking';
    const swing = walking ? Math.sin(phase) : 0;
    const idleSway = currentPose === 'idle' ? Math.sin(t * 2.1) * 0.02 : 0;
    const bounce = currentPose === 'singing' ? Math.abs(Math.sin(t * 5)) * 0.08 : 0;

    if (legL.current) legL.current.rotation.x = j.legL + (walking ? swing * 0.68 : 0);
    if (legR.current) legR.current.rotation.x = j.legR - (walking ? swing * 0.68 : 0);
    if (armL.current) {
      armL.current.rotation.x = j.armLX - (walking ? swing * 0.55 : 0);
      armL.current.rotation.z = j.armLZ + idleSway;
    }
    if (armR.current) {
      armR.current.rotation.x = j.armRX + (walking ? swing * 0.55 : 0);
      armR.current.rotation.z = j.armRZ - idleSway;
    }
    if (root.current) {
      root.current.position.y = j.rootY + bounce + (walking ? Math.abs(Math.sin(phase * 2)) * 0.03 : 0);
    }
    if (torso.current) torso.current.rotation.x = j.lean;
    if (head.current) {
      head.current.rotation.x = j.headTilt;
      head.current.rotation.z = currentPose === 'singing' ? Math.sin(t * 2.2) * 0.14 : 0;
    }
    if (book.current) {
      book.current.visible = currentPose === 'studying';
      const pages = book.current.children[1] as THREE.Mesh | undefined;
      if (pages) {
        const mat = pages.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.75 + Math.sin(t * 3.2) * 0.2;
      }
    }
  });

  if (!texture) return null; // texture is a few KB — this frame gap is imperceptible

  return (
    <group ref={root}>
      <group scale={PIXEL}>
        {/* Legs — pivot at the hip (y = 12px), boxes hang below. */}
        <group ref={legR} position={[-2, 12, 0]}>
          <SkinBox dims={[4, 12, 4]} uv={[0, 16]} uvDims={[4, 12, 4]} material={baseMat} position={[0, -6, 0]} scale={s} />
          <SkinBox dims={[inflate(4), inflate(12), inflate(4)]} uv={[0, 32]} uvDims={[4, 12, 4]} material={overlayMat} position={[0, -6, 0]} scale={s} />
        </group>
        <group ref={legL} position={[2, 12, 0]}>
          <SkinBox dims={[4, 12, 4]} uv={[16, 48]} uvDims={[4, 12, 4]} material={baseMat} position={[0, -6, 0]} scale={s} />
          <SkinBox dims={[inflate(4), inflate(12), inflate(4)]} uv={[0, 48]} uvDims={[4, 12, 4]} material={overlayMat} position={[0, -6, 0]} scale={s} />
        </group>

        {/* Upper body — pivot at the waist (y = 12px) for the study lean. */}
        <group ref={torso} position={[0, 12, 0]}>
          <SkinBox dims={[8, 12, 4]} uv={[16, 16]} uvDims={[8, 12, 4]} material={baseMat} position={[0, 6, 0]} scale={s} />
          <SkinBox dims={[inflate(8), inflate(12), inflate(4)]} uv={[16, 32]} uvDims={[8, 12, 4]} material={overlayMat} position={[0, 6, 0]} scale={s} />

          {/* Arms — shoulder pivots at y = 22px (10px above the waist). */}
          <group ref={armR} position={[-5, 10, 0]}>
            <SkinBox dims={[armW, 12, 4]} uv={[40, 16]} uvDims={[armW, 12, 4]} material={baseMat} position={[-armX, 4, 0]} scale={s} />
            <SkinBox dims={[inflate(armW), inflate(12), inflate(4)]} uv={[40, 32]} uvDims={[armW, 12, 4]} material={overlayMat} position={[-armX, 4, 0]} scale={s} />
          </group>
          <group ref={armL} position={[5, 10, 0]}>
            <SkinBox dims={[armW, 12, 4]} uv={[32, 48]} uvDims={[armW, 12, 4]} material={baseMat} position={[armX, 4, 0]} scale={s} />
            <SkinBox dims={[inflate(armW), inflate(12), inflate(4)]} uv={[48, 48]} uvDims={[armW, 12, 4]} material={overlayMat} position={[armX, 4, 0]} scale={s} />
          </group>

          {/* Head — neck pivot at y = 24px. */}
          <group ref={head} position={[0, 12, 0]}>
            <SkinBox dims={[8, 8, 8]} uv={[0, 0]} uvDims={[8, 8, 8]} material={baseMat} position={[0, 4, 0]} scale={s} />
            <SkinBox dims={[inflate(8), inflate(8), inflate(8)]} uv={[32, 0]} uvDims={[8, 8, 8]} material={overlayMat} position={[0, 4, 0]} scale={s} />
          </group>
        </group>
      </group>

      {/* The glowing study book — visible only in the studying pose
          (world units, matching the procedural avatar). */}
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

// ─── The chooser — one component, both avatar systems ─────────────────────────

export interface CharacterAvatarProps {
  /** Procedural wardrobe look (also the remote-peer fallback). */
  config: AvatarConfig;
  /** When set, a real Bedrock skin renders instead of the procedural rig. */
  skin?: AvatarSkin | null;
  pose?: AvatarPose;
  poseRef?: MutableRefObject<AvatarPose>;
  walkRef?: MutableRefObject<number>;
}

/** Renders the equipped Bedrock skin, falling back to the procedural anime
 *  avatar whenever no skin is equipped (or the texture is unavailable). */
export function CharacterAvatar({ config, skin, pose, poseRef, walkRef }: CharacterAvatarProps) {
  if (skin) {
    return <BedrockSkinAvatar skin={skin} pose={pose} poseRef={poseRef} walkRef={walkRef} />;
  }
  return <AnimeAvatar config={config} pose={pose} poseRef={poseRef} walkRef={walkRef} />;
}
