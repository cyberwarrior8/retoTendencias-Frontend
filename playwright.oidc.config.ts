import { defineConfig } from "@playwright/test";
const port = process.env.PACC_CONSOLIDACION_DEMO === "1" ? 5217 :
  process.env.PACC_AYUDAS ? 5216 : process.env.PACC_APPROVAL_IDS ? 5215 : process.env.PACC_CALENDARIO === "1" ? 5213 : process.env.PACC_CAPTURA === "1" ? 5214 :
  process.env.PACC_AVISOS_DEMO === "1" ? 5212 : process.env.PACC_ROLES_WEB === "1" ? 5211 : process.env.PACC_GESTION === "1" ? 5209 :
  process.env.PACC_REFERENCIAS === "1" ? 5208 :
  process.env.PACC_ENTRADAS === "1" ? 5207 : process.env.PACC_AISLAMIENTO === "1" ? 5206 : process.env.PACC_REPORTES_DEMO === "1" ? 5205 :
  process.env.PACC_CU050 ? 5204 : process.env.PACC_PANEL_DEMO === "1" ? 5203 :
  process.env.PACC_EJECUCION_DEMO === "1" ? 5201 :
  process.env.PACC_COMPRAS_DEMO === "1" ? 5200 : process.env.PACC_VERSIONES_DEMO === "1" ? 5198 :
  process.env.PACC_AUDITORIA_DEMO === "1" ? 5197 : process.env.PACC_CORRECCIONES_DEMO === "1" ? 5187 : 5173;
const baseURL = "http://localhost:" + port;
export default defineConfig({
  testDir: "tests/oidc",
  ...(process.env.PACC_ENTRADAS === "1" ? { testMatch: ["**/continuity.spec.ts", "**/entries.spec.ts", "**/portal.spec.ts", "**/session.spec.ts"] } : {}),
  workers: 1,
  timeout: 60_000,
  outputDir: process.env.PACC_CONSOLIDACION_DEMO === "1" ? "test-results/consolidacion" :
    process.env.PACC_AYUDAS === "cabecera" ? "test-results/ayudas-cabecera" :
    process.env.PACC_AYUDAS === "lineas" ? "test-results/ayudas-lineas" :
    process.env.PACC_APPROVAL_IDS ? "test-results/aprobaciones" :
    process.env.PACC_CALENDARIO === "1" ? "test-results/calendario" :
    process.env.PACC_CAPTURA === "1" ? "test-results/captura-oidc" :
    process.env.PACC_AVISOS_DEMO === "1" ? "test-results/avisos" :
    process.env.PACC_ENTRADAS === "1" ? "test-results/entradas" :
    process.env.PACC_UI_REPORTES === "1" ? "test-results/interfaz" :
    process.env.PACC_CU050 === "registro" ? "test-results/cu050-registro" :
    process.env.PACC_CU050 === "lectura" ? "test-results/cu050-lectura" :
    process.env.PACC_PRUEBAS_PARALELAS === "1" ? "test-results/oidc-" + port : "test-results/oidc",
  use: { baseURL, trace: "off", video: "off" },
  webServer: {
    command: "npm run dev -- --bypass-lock --host localhost --strictPort --port " + port,
    url: baseURL,
  },
});
