import type { NextConfig } from "next";

const CATCH_PLATFORMS = {
  x: "x",
  f: "facebook",
  i: "instagram",
  r: "reddit",
  l: "linkedin",
  t: "tiktok",
  y: "youtube",
  h: "threads",
  p: "pinterest",
} as const;

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@typing-game/shared"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      ...Object.entries(CATCH_PLATFORMS).map(([letter, platform]) => ({
        source: `/${letter}`,
        destination: `/?utm_source=${platform}&utm_campaign=heycatch&utm_content=${letter}`,
        permanent: false,
      })),
      {
        source: "/:l([a-z0-9])",
        destination: "/?utm_campaign=heycatch&utm_content=:l",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
