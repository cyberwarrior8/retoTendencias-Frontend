import { defineConfig } from "@playwright/test";

const port = 5199;
const baseURL = "http://localhost:" + port;
export default defineConfig({
  testDir: "tests/oidc",
  testMatch: "cu030.spec.ts",
  workers: 1,
  timeout: 60_000,
  outputDir: "test-results/cu030-" + process.env.CU030_STEP,
  use: { baseURL, trace: "off", video: "off" },
  webServer: {
    command: "npm run dev -- --bypass-lock --host localhost --strictPort --port " + port,
    url: baseURL,
  },
});
