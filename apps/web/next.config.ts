import type { NextConfig } from "next";
import { buildContentSecurityPolicy } from "./src/lib/csp";

const isProd = process.env.NODE_ENV === "production";

const contentSecurityPolicy = buildContentSecurityPolicy({
  isProd,
  realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL,
});

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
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
  transpilePackages: ["@typing-game/shared"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
