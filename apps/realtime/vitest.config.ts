import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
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
          COUNTDOWN_MS: "250",
          DISCONNECT_GRACE_MS: "400",
          MAX_RACE_MS: "5000",
          IDLE_CLEANUP_MS: "2000",
        },
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
