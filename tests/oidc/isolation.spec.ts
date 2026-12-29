import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { access } from "./support";

test.skip(process.env.PACC_AISLAMIENTO !== "1", "Ejecutar tests/fixtures/aislamiento.py");

async function enter(page: Page, user: string) {
  await page.goto("/#reportes");
  await access(page, user, user, { open: "reportes" });
  await expect(page.getByRole("heading", { name: "Resultados de compras" })).toBeVisible();
}

async function exportCsv(page: Page, tenant: string) {
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar CSV", exact: true }).click();
  await (await file).saveAs(join(process.env.PACC_FILES!, tenant + ".csv"));
  await writeFile(join(process.env.PACC_FILES!, tenant + ".txt"), await page.locator("time").innerText());
}

async function audit(page: Page) {
  await page.goto("/#auditoria");
  await expect(page.getByRole("status")).toContainText("Página 1");
  await page.getByLabel("Actor", { exact: true }).fill(process.env.PACC_ACTOR!);
  await page.getByLabel("Acción", { exact: true }).fill("AprobarArea");
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
}

test("QA-01-02 · dos instituciones leen, exportan y consultan el mismo actor a la vez", async ({ page, context }) => {
  const other = await context.newPage();
  try {
    await enter(page, "auditor-reportes");
    // Retener el archivo de A ya generado hasta completar la descarga de B en otra pestaña.
    let release!: () => void;
    let arrived!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { arrived = resolve; });
    await page.route("**/api/v1/reportes/compras/exportar?*", async route => {
      const response = await route.fetch();
      arrived();
      await hold;
      await route.fulfill({ response });
    }, { times: 1 });
    const first = exportCsv(page, "a");
    try {
      await Promise.race([ready, first.then(() => { throw new Error("A terminó antes de la segunda pestaña"); })]);
      await enter(other, "captura-b");
      await exportCsv(other, "b");
    } finally {
      release();
      await first;
    }
    await expect(page.locator("header")).toContainText("Institución A");
    await expect(other.locator("header")).toContainText("Institución B");
    await expect(page.locator("dl dd")).toHaveText(["27.54 DOP", "4.00 DOP", "12.51 DOP", "11.00 DOP", "6.00 DOP"]);
    await expect(other.locator("dl dd")).toHaveText(["2.50 DOP", "0.00 DOP", "2.50 DOP", "2.50 DOP", "2.50 DOP"]);
    await expect(page.locator(".order-rows")).toContainText("OC-1");
    await expect(other.locator(".order-rows")).toContainText("OC-1");
    await expect(page.locator("main")).not.toContainText("Solo B");
    await expect(other.locator("main")).not.toContainText("Oficina, Norte");
    await Promise.all([audit(page), audit(other)]);
    await expect(other.getByRole("status")).toContainText("No hay eventos");
    await expect(other.getByRole("article")).toHaveCount(0);
    await expect(other.locator("main")).not.toContainText(process.env.PACC_TARGET!);
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("article")).toContainText(process.env.PACC_TARGET!);
    await page.getByRole("button", { name: /^Ver detalle del evento/ }).click();
    const detail = page.getByRole("dialog");
    for (const value of ["en_revision", "aprobado_area", "30.03", process.env.PACC_TRACE!]) {
      await expect(detail).toContainText(value);
    }
    await expect(detail).not.toContainText("Motivo privado de A");
  } finally {
    await other.close();
  }
});
