import { defineConfig } from "@playwright/test";
export default defineConfig({
  outputDir: "test-results/demo",
  testDir: "tests/e2e",
  use: { baseURL: "http://127.0.0.1:5291" },
  webServer: {
    command: "npm run dev -- --bypass-lock --mode demo --host 127.0.0.1 --strictPort --port 5291",
    url: "http://127.0.0.1:5291",
  },
});
