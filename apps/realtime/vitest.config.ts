import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.jsonc",
      },
      miniflare: {
        bindings: {
          REALTIME_JWT_SECRET: "test-realtime-jwt-secret-32-bytes-min",
          INTERNAL_SETTLEMENT_SECRET:
            "test-internal-settlement-secret-32-bytes",
          REALTIME_ALLOWED_ORIGINS: "http://test.local",
          COUNTDOWN_MS: "250",
          DISCONNECT_GRACE_MS: "400",
          MAX_RACE_MS: "60000",
          IDLE_CLEANUP_MS: "2000",
          AUTO_START_MS: "2000",
          AUTO_START_FULL_MS: "300",
          PODIUM_MS: "500",
          PACER_TICK_MS: "500",
          SETTLEMENT_RETRY_BASE_MS: "200",
        },
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
