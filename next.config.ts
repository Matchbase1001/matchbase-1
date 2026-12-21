import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Location is allowed for this site only: clock in and out checks the phone is at the venue.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  // Dashboards are per-user and per-request, so we use standard dynamic rendering
  // instead of Cache Components. See docs/ARCHITECTURE.md ("Rendering model").
  cacheComponents: false,
  poweredByHeader: false,
  // Leave bottom-right free for the persistent messaging dock.
  devIndicators: { position: "bottom-left" },
  serverExternalPackages: ["stripe", "sharp", "heic-convert", "heic-decode", "libheif-js"],
  experimental: {
    // Ordinary camera photos are larger than the 1 MB Server Action default.
    // The candidate routes also pass through the proxy, whose default is 10 MB.
    serverActions: { bodySizeLimit: "12mb" },
    proxyClientMaxBodySize: "12mb",
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // Document routes need SAMEORIGIN framing so PDF resumes can preview in-app.
    // Everything else keeps DENY.
    const frameable = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      { source: "/employer/candidates/:id/resume", headers: frameable },
      { source: "/employer/candidates/:id/documents/:docId", headers: frameable },
      { source: "/candidate/profile/resume", headers: frameable },
      // Negative lookahead so DENY doesn't override SAMEORIGIN on file routes above.
      {
        source: "/:path((?!employer/candidates/.+/resume$|employer/candidates/.+/documents/.+$|candidate/profile/resume$).*)",
        headers: securityHeaders,
      },
    ];
  },
  // The main site is for job seekers; employer marketing moved to its own site under /employers.
  async redirects() {
    return [
      { source: "/features", destination: "/employers/features", permanent: true },
      { source: "/solutions", destination: "/employers/solutions", permanent: true },
      // Platform pricing lives at /pricing; keep employer deep page as an alias.
      { source: "/employers/pricing", destination: "/pricing", permanent: false },
      { source: "/for-employers", destination: "/employers", permanent: true },
      { source: "/for-candidates", destination: "/", permanent: true },
      // Authenticated product homes are /app/*; public /hiring and /teams are marketing.
      { source: "/workplace", destination: "/app/teams", permanent: false },
      { source: "/employer/workplace", destination: "/employer/teams", permanent: false },
    ];
  },
};

export default nextConfig;
