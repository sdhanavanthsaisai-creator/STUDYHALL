'use client';

// ─── Reserved sponsor / ad billboard stands (placeholders only) ───────────────
// Neat wooden Japanese-style billboard frames around the outer ring road.
// Purely local placeholder art — zero external scripts, zero AdSense, zero
// tracking, zero redirects. Future sponsor images can replace the canvas.

import { useMemo } from 'react';
import * as THREE from 'three';
import { AD_SLOTS, type ReservedAdSlot } from '@/lib/nexus/ad-slots';

let placeholderTexture: THREE.CanvasTexture | null = null;

function getPlaceholderTexture(label: string): THREE.CanvasTexture {
  if (placeholderTexture) return placeholderTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Soft matte washi-paper surface with a subtle border and torii crest.
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#f3eee2');
    grad.addColorStop(1, '#e4dccb');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#9c8763';
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, 484, 228);
    ctx.strokeStyle = 'rgba(168,52,40,0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(29, 29, 454, 198);
    ctx.fillStyle = 'rgba(168,52,40,0.14)';
    ctx.beginPath();
    ctx.arc(256, 96, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6d5a3e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 36px Georgia, "Times New Roman", serif';
    ctx.fillText(label.toUpperCase(), 256, 100, 420);
    ctx.fillStyle = 'rgba(109,90,62,0.75)';
    ctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('RESERVED · SPONSOR SLOT', 256, 180, 400);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  placeholderTexture = tex;
  return tex;
}

function Billboard({ slot }: { slot: ReservedAdSlot }) {
  const tex = getPlaceholderTexture(slot.label);
  const w = slot.width;
  const h = slot.height;
  const boardY = 3.25;
  const postH = 2.15;
  const postX = w / 2 - 0.32;
  return (
    <group position={[slot.position[0], slot.position[1] + 1, slot.position[2]]} rotation-y={slot.rotation}>
      {[-postX, postX].map((px) => (
        <group key={px} position={[px, 0, 0]}>
          <mesh position={[0, 0.18, 0]}>
            <boxGeometry args={[0.55, 0.36, 0.55]} />
            <meshLambertMaterial color="#6e6a63" />
          </mesh>
          <mesh position={[0, postH / 2 + 0.25, 0]}>
            <boxGeometry args={[0.26, postH + 0.5, 0.26]} />
            <meshLambertMaterial color="#4a3520" />
          </mesh>
          <mesh position={[0, postH - 0.15, 0.16]}>
            <boxGeometry args={[0.2, 0.24, 0.2]} />
            <meshBasicMaterial color="#ffd88a" toneMapped={false} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, boardY + h / 2 + 0.18, 0.02]}>
        <boxGeometry args={[w + 0.7, 0.26, 0.34]} />
        <meshLambertMaterial color="#4a3520" />
      </mesh>
      <mesh position={[0, boardY + h / 2 + 0.46, 0.08]} rotation-x={0.12}>
        <boxGeometry args={[w + 1.1, 0.16, 0.6]} />
        <meshLambertMaterial color="#2f2418" />
      </mesh>
      <mesh position={[0, boardY - h / 2 - 0.14, 0.02]}>
        <boxGeometry args={[w + 0.5, 0.22, 0.3]} />
        <meshLambertMaterial color="#4a3520" />
      </mesh>
      {[-w / 2 - 0.14, w / 2 + 0.14].map((fx) => (
        <mesh key={fx} position={[fx, boardY, 0.02]}>
          <boxGeometry args={[0.22, h + 0.2, 0.3]} />
          <meshLambertMaterial color="#4a3520" />
        </mesh>
      ))}
      <mesh position={[0, boardY, 0.09]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      <mesh position={[0, boardY, 0]}>
        <boxGeometry args={[w, h, 0.12]} />
        <meshLambertMaterial color="#b9ad95" />
      </mesh>
    </group>
  );
}

export default function ReservedAdBanners() {
  const slots = useMemo(() => AD_SLOTS, []);
  return (
    <group name="reserved-ad-banners">
      {slots.map((slot) => <Billboard key={slot.id} slot={slot} />)}
    </group>
  );
}
