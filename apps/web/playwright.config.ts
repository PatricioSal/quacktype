import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REALTIME_PORT = 8787;
const REALTIME_URL = `http://127.0.0.1:${REALTIME_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command:
        `corepack pnpm --filter @typing-game/realtime exec wrangler dev --local --ip 127.0.0.1 --port ${REALTIME_PORT} ` +
        "--var REALTIME_JWT_SECRET:e2e-realtime-jwt-secret-32-chars-min " +
        "--var INTERNAL_SETTLEMENT_SECRET:e2e-settlement-secret-32-chars-minimum " +
        "--var REALTIME_ALLOWED_ORIGINS:http://127.0.0.1:3100 " +
        "--var COUNTDOWN_MS:1000 " +
        "--var PACER_TICK_MS:250",
      url: `${REALTIME_URL}/health`,
      cwd: "../realtime",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `corepack pnpm exec next start -H 127.0.0.1 -p ${PORT}`,
      url: BASE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...process.env,
        PORT: String(PORT),
        NEXT_PUBLIC_REALTIME_URL: REALTIME_URL,
        DATABASE_URL: "",
        GITHUB_CLIENT_ID: "",
        GITHUB_CLIENT_SECRET: "",
        GOOGLE_CLIENT_ID: "",
        GOOGLE_CLIENT_SECRET: "",
      },
    },
  ],
});
