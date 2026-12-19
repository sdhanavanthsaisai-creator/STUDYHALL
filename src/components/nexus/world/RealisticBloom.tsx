'use client';

// ─── Realistic shader post-processing: subtle bloom ───────────────────────────
// Only mounted while the Realistic preset is active. Phones get a cheaper
// half-resolution bloom; software renderers (SwiftShader / llvmpipe) and
// contexts without HDR render-target support skip the whole composer so the
// plain renderer stays in charge. A React error boundary also unmounts the
// composer if a pass throws, which hands rendering straight back to R3F.

import { Component, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

/** True when the WebGL context can run an HDR (half-float) bloom chain. */
export function canUseHdrBloom(gl: THREE.WebGLRenderer): boolean {
  try {
    const ctx = gl.getContext();
    if (typeof WebGL2RenderingContext === 'undefined' || !(ctx instanceof WebGL2RenderingContext)) return false;
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|software|llvmpipe|basic render/i.test(name)) return false;
    // HalfFloat color buffers need one of these color-buffer extensions.
    return Boolean(
      ctx.getExtension('EXT_color_buffer_float') || ctx.getExtension('EXT_color_buffer_half_float'),
    );
  } catch {
    return false;
  }
}

class BloomBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn('[RealisticBloom] post-processing unavailable, using plain renderer:', error);
    }
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function RealisticBloom({ realistic, light }: { realistic: boolean; light: boolean }) {
  const gl = useThree((s) => s.gl);
  const supported = useMemo(() => canUseHdrBloom(gl), [gl]);
  const [failed, setFailed] = useState(false);

  // A lost context or failed pass must never keep a dead composer mounted.
  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = () => setFailed(true);
    canvas.addEventListener('webglcontextlost', onLost);
    return () => canvas.removeEventListener('webglcontextlost', onLost);
  }, [gl]);

  // Skip the composer when a phone cannot run it: the campus keeps rendering
  // through the plain pipeline (ACES tone mapping + shadows from ShaderAtmosphere).
  if (!realistic || failed || !supported) return null;

  return (
    <BloomBoundary>
      <EffectComposer
        multisampling={0}
        frameBufferType={THREE.HalfFloatType}
        resolutionScale={light ? 0.6 : 1}
      >
        <Bloom
          mipmapBlur
          intensity={light ? 0.3 : 0.4}
          luminanceThreshold={0.82}
          luminanceSmoothing={0.25}
          radius={light ? 0.45 : 0.6}
        />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </BloomBoundary>
  );
}
