import { defineConfig } from "@playwright/test";
const baseURL = "http://localhost:5173";
export default defineConfig({
  testDir: "tests/oidc",
  workers: 1,
  timeout: 60_000,
  outputDir: "test-results/oidc",
  use: { baseURL, trace: "off", video: "off" },
  webServer: {
    command: "npm run dev -- --host localhost --strictPort --port 5173",
    url: baseURL,
  },
});
