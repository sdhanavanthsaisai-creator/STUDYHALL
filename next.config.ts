import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  // The dev-only asset origin also answers as 127.0.0.1; without this Next
  // refuses to serve its own /_next/* chunks from that host.
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    // 'unsafe-eval' (dev only) and the local dev-server websocket keep React
    // Fast Refresh working; neither is served by a production build.
    const isDev = process.env.NODE_ENV !== "production";
    return [
      {
        source: "/:path*",
        headers: [
          // The voice panel needs same-origin microphone access. Everything else
          // is switched off: nothing here uses the camera or location.
          { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" },
          {
            key: "Content-Security-Policy",
            // BYO provider keys live in this tab's memory for the session
            // (see src/lib/nexus/store.ts), so the policy's job is to keep an
            // injected script from reading them and shipping them off-site:
            // scripts come only from this origin and Razorpay's checkout, and
            // outbound requests, frames and forms are pinned to a short list.
            // Known limit: 'unsafe-inline' is what Next's own bootstrap scripts
            // need, so an inline injection that already reached the page still
            // runs; removing it means per-request nonces, which forces every
            // route to render dynamically.
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${isDev ? " 'unsafe-eval'" : ""}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://*.supabase.co https://cdn.razorpay.com https://*.razorpay.com",
              "font-src 'self' data:",
              "media-src 'self' blob:",
              `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.razorpay.com https://checkout.razorpay.com${isDev ? " ws://localhost:* ws://127.0.0.1:*" : ""}`,
              "frame-src https://api.razorpay.com https://checkout.razorpay.com",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              "frame-ancestors 'none'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
