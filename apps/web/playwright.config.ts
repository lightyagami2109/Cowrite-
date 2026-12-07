import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests on Chromium, Firefox and WebKit (Safari's engine).
 * workers: 1 runs one browser at a time to keep RAM low on an 8 GB Mac.
 * On CI (GitHub Actions) they can run in parallel.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: false,
  workers: process.env.CI ? 3 : 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: "pnpm --filter @cowrite/server dev",
      url: "http://localhost:4000/api/health",
      reuseExistingServer: !process.env.CI,
      cwd: "../..",
      // Throwaway database and no sign-up rate limit while testing.
      env: { PGLITE_DIR: "memory://", AUTH_RATE_LIMIT: "1000", LOG_LEVEL: "warn" },
    },
    {
      command: "pnpm --filter @cowrite/web dev",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
      cwd: "../..",
    },
  ],
});
