import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Dashboards are per-user and per-request, so we use standard dynamic rendering
  // instead of Cache Components. See docs/ARCHITECTURE.md ("Rendering model").
  cacheComponents: false,
  poweredByHeader: false,
  devIndicators: { position: "bottom-right" },
  serverExternalPackages: ["stripe", "sharp", "heic-convert", "heic-decode", "libheif-js"],
  experimental: {
    // Ordinary camera photos are larger than the 1 MB Server Action default.
    // The candidate routes also pass through the proxy, whose default is 10 MB.
    serverActions: { bodySizeLimit: "12mb" },
    proxyClientMaxBodySize: "12mb",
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
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
