'use client';

import type { ReactNode } from 'react';

/**
 * The frame shared by every screen that stands outside a signed-in workspace:
 * the aurora backdrop, the brand header, one card and the tagline.
 *
 * The sign-in and policy-consent screens used to carry identical copies of this
 * markup, which is how one of them could drift from the other unnoticed. Both
 * now render their own contents inside this shell.
 */
export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10 text-foreground">
      <div className="aurora-stage pointer-events-none" aria-hidden="true">
        <div className="aurora-stars" />
        <div className="aurora-blob aurora-blob-a" />
        <div className="aurora-blob aurora-blob-c" />
        <div className="aurora-vignette" />
        <div className="aurora-grain" />
      </div>
      <div className="relative z-10 w-full max-w-md">
        <div className="mb-7 flex items-center justify-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border/70 bg-card/60 text-primary shadow-lg backdrop-blur-xl">
            <img src="/logo.svg" alt="" width={26} height={26} aria-hidden="true" />
          </span>
          <div>
            <p className="text-lg font-black tracking-tight text-gradient">STUDY HALL</p>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Your study workspace</p>
          </div>
        </div>

        <section className="glass-strong rounded-[28px] border border-border/60 p-6 shadow-2xl shadow-black/20 sm:p-8">
          {children}
        </section>

        <p className="mt-5 text-center text-[11px] text-muted-foreground">Built for focus. Designed for your flow.</p>
      </div>
    </main>
  );
}
