'use client';

// ─── /world — direct Game Mode entry ─────────────────────────────────────────
// A companion-route launcher for the voxel campus: subdomains, home-screen
// shortcuts and invite links can open the campus without a single click in the
// app shell. Renders the same auth-gated workspace; NexusApp notices the route
// and boots Game Mode. `?room=NEX-402` on this URL auto-joins a study room.

import { Suspense } from 'react';
import dynamic from 'next/dynamic';

function Splash() {
  return (
    <div className="grid-bg flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
      <div className="animate-pulse-glow text-gradient text-3xl font-black tracking-tight">STUDYCRAFT</div>
      <div className="flex items-center gap-1.5" aria-label="Loading Study Hall">
        {[0, 1, 2].map((i) => (
          <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${i * 140}ms` }} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Loading the campus…</p>
    </div>
  );
}

const NexusApp = dynamic(() => import('@/components/nexus/nexus-app'), {
  ssr: false,
  loading: () => <Splash />,
});

const AuthGate = dynamic(() => import('@/components/nexus/auth-gate'), {
  ssr: false,
  loading: () => <Splash />,
});

export default function WorldPage() {
  return (
    <Suspense fallback={<Splash />}>
      <AuthGate>
        <NexusApp />
      </AuthGate>
    </Suspense>
  );
}
