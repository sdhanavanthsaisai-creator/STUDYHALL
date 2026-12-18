'use client';

// ─── Sanctuary Photo Mode capture ────────────────────────────────────────────
// The HUD's Photo Mode button fires `nexus:world-photo`. This bridge lives
// inside the R3F Canvas, renders one fresh frame so the drawing buffer is valid,
// reads the canvas as PNG and opens the native share sheet when the browser can
// share files. Otherwise it downloads the PNG as a fallback.

import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { toast } from 'sonner';

export const WORLD_PHOTO_EVENT = 'nexus:world-photo';

interface ShareCapableNavigator {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/png';
  const binary = atob(body ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function fileName(stamp: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `studyhall-sanctuary-${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}.png`;
}

/** Ask the 3D campus to capture and share/download one frame. */
export function captureWorldPhoto(): void {
  window.dispatchEvent(new CustomEvent(WORLD_PHOTO_EVENT));
}

/** Headless helper shared by share + download tests. */
export async function deliverWorldPhoto(dataUrl: string): Promise<'share' | 'download' | 'cancelled' | 'error'> {
  try {
    const stamp = new Date();
    const blob = dataUrlToBlob(dataUrl);
    const name = fileName(stamp);
    const file = new File([blob], name, { type: 'image/png' });
    const nav = navigator as unknown as ShareCapableNavigator;

    if (typeof nav.share === 'function') {
      const payload: ShareData = {
        files: [file],
        title: 'Study Hall — Sanctuary',
        text: 'My Sanctuary in Study Hall',
      };
      const canShareFiles = typeof nav.canShare === 'function' ? nav.canShare(payload) : true;
      if (canShareFiles) {
        try {
          await nav.share(payload);
          return 'share';
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
          // Any other share failure falls through to the download fallback.
        }
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return 'download';
  } catch {
    return 'error';
  }
}

export function PhotoCaptureBridge() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    let busy = false;
    const onCapture = () => {
      if (busy) return;
      busy = true;
      try {
        // Render a fresh frame synchronously so the buffer is valid even when
        // preserveDrawingBuffer is off.
        gl.render(scene, camera);
        const dataUrl = gl.domElement.toDataURL('image/png');
        void deliverWorldPhoto(dataUrl).then((mode) => {
          if (mode === 'download') {
            toast.success('Sanctuary photo saved', { description: 'Saved as a PNG in your downloads.' });
          } else if (mode === 'share') {
            toast.success('Sanctuary photo ready to share');
          } else if (mode === 'error') {
            toast.error('Could not capture the Sanctuary view');
          }
        }).finally(() => {
          busy = false;
        });
      } catch {
        busy = false;
        toast.error('Could not capture the Sanctuary view');
      }
    };
    window.addEventListener(WORLD_PHOTO_EVENT, onCapture);
    return () => window.removeEventListener(WORLD_PHOTO_EVENT, onCapture);
  }, [gl, scene, camera]);

  return null;
}
