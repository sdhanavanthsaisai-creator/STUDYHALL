'use client';

/**
 * Last-resort error screen. It uses inline styles (allowed by the app CSP) so a
 * fatal render or chunk error is still readable even when no stylesheet loaded.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#000000',
          color: '#f1f1f1',
          fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
          padding: '24px',
          boxSizing: 'border-box',
        }}
      >
        <main style={{ maxWidth: '440px', textAlign: 'center' }}>
          <p style={{ margin: '0 0 8px', fontSize: '12px', letterSpacing: '0.2em', color: '#c9c9c9' }}>STUDY HALL</p>
          <h1 style={{ margin: '0 0 12px', fontSize: '26px', lineHeight: 1.2 }}>Something went wrong</h1>
          <p style={{ margin: '0 0 22px', fontSize: '14px', lineHeight: 1.6, color: '#c9c9c9' }}>
            The page could not finish loading. Check your connection, then reload to try again.
          </p>
          <button
            type="button"
            onClick={() => { reset(); window.location.reload(); }}
            style={{
              minHeight: '44px',
              padding: '0 22px',
              borderRadius: '12px',
              border: '1px solid rgba(255,255,255,0.22)',
              background: '#ffffff',
              color: '#000000',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload Study Hall
          </button>
        </main>
      </body>
    </html>
  );
}
