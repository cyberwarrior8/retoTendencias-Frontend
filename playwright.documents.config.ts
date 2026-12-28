import { defineConfig } from "@playwright/test";

const port = 5202;
const baseURL = "http://localhost:" + port;
export default defineConfig({
  testDir: "tests/oidc",
  testMatch: "documents.spec.ts",
  workers: 1,
  timeout: 90_000,
  outputDir: "test-results/documentos-" + process.env.DOCUMENT_STEP,
  use: { baseURL, trace: "off", video: "off" },
  webServer: {
    command: "npm run dev -- --bypass-lock --host localhost --strictPort --port " + port,
    url: baseURL,
  },
});
