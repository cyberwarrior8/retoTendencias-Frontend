import { expect, test, type Page } from "@playwright/test";
import { access } from "./support";

const rid = process.env.CU030_CASE!;
const rejected = process.env.CU030_REJECT!;
const events = (page: Page) => page.locator(".review-history li");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const caseCard = (page: Page, id: string) => page.getByRole("article").filter({ hasText: id });
const review = (page: Page, id = rid) => button(page, "Revisar solicitud " + id);
const endpoint = "**/api/v1/requerimientos/" + rid + "/acciones";

async function login(page: Page, account: string, key: string) {
  await page.goto(account === "planificador-a" ? "/#correcciones" : "/#bandeja");
  await access(page, account, key, { open: account === "planificador-a" ? "correcciones" : "bandeja" });
}

async function history(page: Page, revision: number, action: string, actor: string, note?: string) {
  const item = events(page).first();
  await expect(events(page)).toHaveCount(revision);
  await expect(item.locator("strong")).toHaveText("Revisión " + revision + ". " + action);
  await expect(item).toContainText("Autor " + actor);
  if (note) await expect(item.locator("p")).toHaveText(note);
}

async function choose(page: Page, action: string, text: string) {
  await page.getByRole("combobox", { name: "Acción", exact: true }).selectOption(action);
  if (action === "Observar") {
    await page.getByLabel("¿Qué debe corregirse?").selectOption("linea");
    await page.getByLabel("Línea afectada").selectOption("1");
  }
  await page.getByRole("textbox", { name: /Motivo obligatorio|Indica el cambio necesario|Comentario opcional/ }).fill(text);
}

async function confirm(page: Page) {
  await button(page, "Revisar decisión").click();
  await button(page, "Confirmar decisión").click();
}

async function result(page: Page, id: string, state: string) {
  const receipt = page.locator(".decision-result");
  await expect(receipt).toContainText(id);
  await expect(receipt).toContainText(state);
  await expect(button(page, "Actualizar bandeja")).toBeEnabled();
  await expect(review(page, id)).toHaveCount(0);
}

test.describe("CU-030 · cadena de revisión", () => {
  test.skip(!rid || !rejected, "Ejecutar tests/fixtures/cu030.py con una base temporal");

  for (const [stage, account, key, approval] of [
    ["area", "director-a", "CU030_AREA", "AprobarArea"],
    ["presupuesto", "presupuesto-a", "CU030_BUDGET", "AprobarPresupuesto"],
  ]) {
    test("paso " + stage + " · UX-04 · motivos independientes y cancelación", async ({ page }) => {
      await login(page, account, key);
      await review(page).click();
      await expect(page.getByRole("heading", { name: "Revisar solicitud", exact: true })).toBeFocused();
      const posts: string[] = [];
      page.on("request", request => {
        if (request.method() === "POST" && request.url().endsWith("/acciones")) posts.push(request.url());
      });
      const action = page.getByRole("combobox", { name: "Acción", exact: true });
      const reason = page.getByRole("textbox", { name: /Motivo obligatorio|Indica el cambio necesario/ });
      await choose(page, approval, "Conforme con el monto");
      for (const [choice, note] of [["Observar", "Revisar cantidades"], ["Rechazar", "Fuera del plan"]]) {
        await action.selectOption(choice);
        await expect(reason).toHaveValue("");
        await button(page, "Revisar decisión").click();
        await expect(reason).toBeFocused();
        await expect(reason).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await page.keyboard.type(note[0]);
        await expect(reason).toHaveAttribute("aria-invalid", "false");
        await expect(reason).toBeFocused();
        await page.keyboard.type(note.slice(1));
        await expect(reason).toHaveValue(note);
        await button(page, "Revisar decisión").click();
        if (choice === "Observar") {
          const place = page.getByLabel("¿Qué debe corregirse?");
          await expect(place).toBeFocused();
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await expect(reason).toHaveValue(note);
          await place.selectOption("cabecera");
          await button(page, "Revisar decisión").click();
          await expect(page.getByRole("dialog")).toContainText("Cabecera");
        } else await expect(page.getByLabel("¿Qué debe corregirse?")).toHaveCount(0);
        const summary = page.getByRole("dialog", {
          name: choice === "Observar" ? "Solicitar cambios" : choice, exact: true,
        });
        await expect(summary.locator(".approval-reason")).toHaveText(note);
        await expect(summary).not.toContainText("Conforme con el monto");
        if (choice === "Rechazar") await expect(summary).not.toContainText("Revisar cantidades");
        await summary.getByRole("button", { name: "Cancelar" }).click();
        await expect(reason).toHaveValue(note);
      }
      page.once("dialog", dialog => dialog.accept());
      await button(page, "Volver a la bandeja").click();
      await expect(review(page)).toBeEnabled();
      if (stage === "area") {
        await review(page, rejected).click();
        await action.selectOption("Rechazar");
        await expect(reason).toHaveValue("");
        await button(page, "Revisar decisión").click();
        await expect(reason).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      expect(posts).toEqual([]);
    });
  }

  test("paso 1 · ámbito del director, devolución y rechazo separado", async ({ page, browser, baseURL }) => {
    const foreign = await browser.newPage({ baseURL });
    try {
      await login(foreign, "director-departamento-12", "CU030_FOREIGN");
      await expect(foreign.getByText("No hay solicitudes pendientes en tu ámbito.")).toBeVisible();
      await expect(foreign.getByRole("article")).toHaveCount(0);
    } finally { await foreign.close(); }

    await login(page, "director-a", "CU030_AREA");
    await review(page).click();
    await history(page, 3, "Envío a revisión", process.env.CU030_PLANNER_ID!);
    await expect(page.locator(".approval-overview")).toContainText("En revisión. Revisión 3");
    await choose(page, "Observar", " ");
    await button(page, "Revisar decisión").click();
    await expect(page.getByRole("textbox", { name: "Indica el cambio necesario" })).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await choose(page, "Observar", "Revisar precio unitario");
    await confirm(page);
    await result(page, rid, "Observado. Revisión 4 por 20.03 DOP");

    await review(page, rejected).click();
    await choose(page, "Rechazar", "Fuera del programa");
    await confirm(page);
    await result(page, rejected, "Rechazado. Revisión 4");
  });

  test("paso 2 · edición, respuesta, reenvío y aprobación del área", async ({ page, browser, baseURL }) => {
    const planner = process.env.CU030_PLANNER_ID!;
    await login(page, "planificador-a", "CU030_PLANNER");
    await page.getByRole("link", { name: "Avisos", exact: true }).click();
    await button(page, "Abrir requerimiento " + rid + ", revisión 4").click();
    await expect(page.locator(".review-note")).toContainText("Línea 1");
    await expect(page.locator(".review-note p")).toHaveText("Revisar precio unitario");
    await page.getByRole("link", { name: "Correcciones", exact: true }).click();
    await expect(caseCard(page, rejected)).toContainText("Rechazado. Revisión 4");
    await caseCard(page, rid).getByRole("button", { name: "Ver expediente" }).click();
    await history(page, 4, "Observación", process.env.CU030_AREA_ID!, "Revisar precio unitario");
    await expect(page.locator(".review-note")).toContainText("Línea 1");
    await expect(page.locator(".review-history")).toContainText("Línea 1");
    await expect(button(page, "Reenviar a revisión")).toHaveCount(0);
    await button(page, "Guardar corrección").click();
    await expect(page.getByRole("alert")).toContainText("Explica la corrección");
    await page.getByLabel("Respuesta a la observación").fill("Precio ajustado a 8.00");
    await button(page, "Editar líneas").click();
    await page.getByLabel("Precio unitario").fill("8.00");
    await button(page, "Guardar detalle").click();
    await expect(page.getByRole("status")).toContainText("Revisión 5");
    await button(page, "Volver al expediente").click();
    await history(page, 5, "Detalle guardado", planner);
    await expect(page.locator(".metric")).toContainText("Observado. Revisión 5");
    await expect(page.locator(".metric")).toContainText("16.00 DOP");
    await button(page, "Guardar corrección").click();
    await history(page, 6, "Corrección", planner, "Precio ajustado a 8.00");
    await expect(page.locator(".metric")).toContainText("Corregido. Revisión 6");
    await page.getByLabel("Comentario de reenvío").fill("Solicito nueva revisión");
    await button(page, "Reenviar a revisión").click();
    await button(page, "Confirmar reenvío").click();
    await expect(page.getByRole("status")).toContainText("Reenvío confirmado. Revisión 7");
    await history(page, 7, "Envío a revisión", planner, "Solicito nueva revisión");
    await page.getByRole("link", { name: "Mis requerimientos" }).click();
    await button(page, "En revisión").click();
    await expect(caseCard(page, rid)).toHaveCount(1);

    const area = await browser.newPage({ baseURL });
    try {
      await login(area, "director-a", "CU030_AREA");
      await review(area).click();
      await history(area, 7, "Envío a revisión", planner, "Solicito nueva revisión");
      await expect(area.locator(".review-lines dd")).toHaveText(["4.00 DOP", "12.00 DOP", "0.00 DOP", "0.00 DOP"]);
      await choose(area, "AprobarArea", "Conforme al ajuste");
      await confirm(area);
      await result(area, rid, "Aprobado por el área. Revisión 8 por 16.00 DOP");
    } finally { await area.close(); }
  });

  test("paso 3 · dos revisores y recuperación del recibo tras perder la respuesta", async ({ page, browser, baseURL }) => {
    const other = await browser.newPage({ baseURL });
    try {
      await login(other, "otro-director-a", "CU030_SECOND");
      await review(other).click();
      await choose(other, "Rechazar", "Propuesta desfasada");
      await login(page, "presupuesto-a", "CU030_BUDGET");
      await review(page).click();
      await history(page, 8, "Aprobación de área", process.env.CU030_AREA_ID!, "Conforme al ajuste");
      await choose(page, "AprobarPresupuesto", "Reserva de 16.00");
      const posts: string[] = [];
      const lookups: string[] = [];
      await page.route(endpoint + "/*", async route => {
        lookups.push(route.request().url().split("/").at(-1)!);
        await route.continue();
      });
      await page.route(endpoint, async route => {
        posts.push(route.request().postDataJSON().referenciaOperacion);
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ estado: "aprobado_presupuesto", montoAnual: "16.00",
          referenciaOperacion: posts[0], requerimientoId: rid });
        await route.abort();
      });
      await confirm(page);
      await result(page, rid, "Reserva confirmada");
      expect(posts).toHaveLength(1);
      expect(lookups).toEqual(posts);
      const conflict = other.waitForResponse(response => response.request().method() === "POST" &&
        response.url().endsWith("/" + rid + "/acciones"));
      await confirm(other);
      const response = await conflict;
      expect(response.status()).toBe(409);
      expect(await response.json()).toMatchObject({ code: "REVISION_OBSOLETA" });
      const warning = other.getByRole("alert");
      await expect(warning).toContainText("Tu propuesta no se aplicó");
      await expect(warning).toBeFocused();
      await expect(other.locator(".approval-overview")).toContainText("Aprobado por Presupuesto. Revisión 9");
      await expect(other.locator(".approval-previous")).toContainText("Propuesta desfasada");
      await history(other, 9, "Aprobación de Presupuesto", process.env.CU030_BUDGET_ID!, "Reserva de 16.00");
      await expect(other.getByRole("combobox", { name: "Acción" })).toHaveCount(0);
    } finally { await other.close(); }
  });
});
