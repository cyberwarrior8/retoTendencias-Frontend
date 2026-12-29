import { test, expect, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, answerExit, appearance } from "./support";

const reports = process.env.PACC_UI_REPORTES === "1";
test.skip(!reports && process.env.PACC_ENTRADAS !== "1", "Ejecutar tests/fixtures/entradas.py o interfaz.py");

async function checkActive(link: Locator, id: string, width: number) {
  await expect.poll(() => link.evaluate(a => {
    const rect = a.getBoundingClientRect();
    const list = a.closest(".module-links")!.getBoundingClientRect();
    return rect.left >= list.left - 1 && rect.right <= list.right + 1;
  }), { message: id + " a " + width }).toBe(true);
}

const accounts = reports ? [
  { user: "director-a", key: "DIRECTOR", expected: ["bandeja"] },
  { user: "compras-a", key: "BUYER", expected: ["compras"] },
  { user: "auditor-reportes", key: "AUDITOR", expected: ["panel", "reportes", "auditoria", "versiones"] },
] : [
  { user: "admin-a", key: "ADMIN_A",
    expected: ["instituciones", "usuarios", "organizacion", "periodos", "catalogo", "techos", "consolidacion"] },
  { user: "plataforma", key: "PLATFORM", expected: ["instituciones"] },
  { user: "planificador-a", key: "USER_A", expected: ["avisos", "requerimientos", "correcciones"] },
];

for (const { user, key, expected } of accounts) {
  test("El portal conserva las acciones y el contexto de " + user, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(user === "plataforma" ? "/plataforma" : "/");
    await access(page, user, key);
    await appearance(page, "system");
    const menu = page.getByRole("navigation", { name: "Principal" });
    const links = await menu.getByRole("link").all();
    const sections = await menu.locator("a").evaluateAll(items => items.map(a => a.getAttribute("href")?.slice(1)));
    expect(sections).toEqual(expect.arrayContaining(["inicio", ...expected]));
    for (const link of links) {
      const id = (await link.getAttribute("href"))!.slice(1);
      await link.press("Enter");
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(page.locator("h1")).toHaveText(await link.innerText());
      if (id === "requerimientos" && (user === "director-a" || user === "planificador-a")) {
        const views = page.getByRole("group", { name: "Estado de mis requerimientos" });
        const drafts = views.getByRole("button", { name: "Borradores", pressed: true });
        const review = views.getByRole("button", { name: "En revisión", pressed: false });
        await expect(drafts).toBeVisible();
        await expect(drafts).toBeEnabled();
        await expect(review).toBeVisible();
        await expect(review).toBeEnabled();
      } else {
        await expect(page.locator("main h2").first(), id).toBeVisible();
      }
      await expect(page.locator("main").getByText(/^(Consultando|Cargando).*…$/)).toHaveCount(0);
      // La región de errores de descarga permanece montada para anunciar también el reintento.
      await expect(page.locator('main [role="alert"]:not(.order-export > .order-status:empty)'), id).toHaveCount(0);
      const emptyHistory = id === "versiones" && user === "admin-a";
      if (emptyHistory) {
        await expect(page.getByText("Aún no hay versiones consolidadas.", { exact: true })).toBeVisible();
        await expect(page.getByRole("combobox", { name: "Periodo del plan" })).toHaveCount(0);
      }
      if (id === "versiones" && user === "auditor-reportes") {
        await expect(page.locator('.versions-list [aria-current]')).toHaveAccessibleName("Seleccionada");
      }
      expect.soft(await page.locator("main button.primary:visible").count(), id).toBeLessThanOrEqual(1);
      for (const width of [1440, 834, 390, 320]) {
        await page.setViewportSize({ width, height: 920 });
        await page.emulateMedia({
          colorScheme: width === 834 ? "dark" : "light",
          contrast: width === 320 ? "more" : "no-preference",
          reducedMotion: "reduce",
        });
        await page.evaluate(zoom => {
          document.documentElement.style.fontSize = zoom ? "200%" : "";
          window.scrollTo(0, 0);
        }, width === 320);
        if (width <= 834) await checkActive(link, id, width);
        if (width === 320 && !emptyHistory && ["techos", "panel", "reportes", "consolidacion", "versiones"].includes(id)) {
          const filters = page.locator("main select:visible");
          await expect.poll(() => filters.evaluateAll(fields => fields.length > 0 && fields.every(field => {
            const label = (field as HTMLSelectElement).selectedOptions[0]?.label;
            const caption = field.nextElementSibling;
            if (!label || !(caption instanceof HTMLElement) || caption.innerText !== label) return false;
            const control = field.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(caption);
            const text = range.getBoundingClientRect();
            return text.width > 0 && text.left >= control.left && text.right <= control.right &&
              text.top >= control.top && text.bottom <= control.bottom;
          })), { message: "Valores completos en " + id }).toBe(true);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect.soft(overflow, id + " a " + width).toBeLessThanOrEqual(0);
        if (process.env.PACC_CAPTURAS === "1") await page.screenshot({
          path: "test-results/portal/" + user + "-" + id + "-" + width + ".png",
        });
        if (width !== 320) {
          const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
          expect.soft(audit.violations.map(v => [v.id, v.nodes[0].target]), id + " a " + width).toEqual([]);
        }
      }
      await page.evaluate(() => document.documentElement.style.fontSize = "");
      await page.setViewportSize({ width: 1440, height: 920 });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = menu.getByRole("button");
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    // Al navegar con Tab, el enlace enfocado puede ser distinto de la página abierta.
    await page.keyboard.press("Tab");
    await expect(links[0]).toBeFocused();
    await expect(links[0]).not.toHaveAttribute("aria-current", "page");
    for (const width of [320, 834]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(async () => {
        document.documentElement.style.fontSize = "200%";
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      await expect(links[0]).toBeFocused();
      await checkActive(links[0], "Foco en el menú", width);
    }
  });
}

if (!reports) {
  for (const { user, key, forms } of [
    { user: "admin-a", key: "ADMIN_A", forms: [
      ["organizacion", "Nuevo nivel"], ["usuarios", "Crear usuario"], ["catalogo", "Nuevo insumo"],
    ] },
    { user: "plataforma", key: "PLATFORM", forms: [["instituciones", "Nueva institución"]] },
    { user: "planificador-a", key: "USER_A", forms: [["requerimientos", "Nuevo requerimiento"]] },
  ]) {
    test("Los formularios de " + user + " admiten texto ampliado y teclado", async ({ page }) => {
      await page.goto(user === "plataforma" ? "/plataforma" : "/");
      await access(page, user, key);
      await appearance(page, "system");
      let edited = false;
      for (const [id, action] of forms) {
        const open = () => page.locator('nav a[href="#' + id + '"]').press("Enter");
        if (edited) await answerExit(page, open, true);
        else await open();
        edited = false;
        await page.getByRole("button", { name: action, exact: true }).press("Enter");
        await expect(page.locator("main form button.primary:visible")).toHaveCount(1);
        if (id === "usuarios" || id === "catalogo") {
          const select = page.getByRole("combobox", { name: id === "usuarios" ? "Departamento" : "Estado del insumo", exact: true });
          await select.selectOption({ index: 1 });
          edited = true;
          await expect(select.locator("xpath=following-sibling::span")).toHaveText(await select.locator("option:checked").innerText());
        }
        for (const width of [834, 320]) {
          await page.setViewportSize({ width, height: 860 });
          await page.emulateMedia({ colorScheme: width === 834 ? "dark" : "light", reducedMotion: "reduce" });
          await page.evaluate(zoom => document.documentElement.style.fontSize = zoom ? "200%" : "", width === 320);
          const current = page.locator('nav a[aria-current="page"]');
          await expect(current).toHaveAttribute("href", "#" + id);
          await checkActive(current, id, width);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          expect.soft(overflow, id + " a " + width).toBeLessThanOrEqual(0);
          const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
          expect.soft(audit.violations.map(v => [v.id, v.nodes[0].target]), id + " a " + width).toEqual([]);
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect(current).toBeInViewport();
          await current.click({ trial: true });
          if (process.env.PACC_CAPTURAS === "1") {
            const height = await page.evaluate(() => document.documentElement.scrollHeight);
            await page.setViewportSize({ width, height });
            await checkActive(current, id, width);
            await page.screenshot({ path: "test-results/formularios/" + id + "-" + width + ".png" });
          }
        }
        await page.evaluate(() => document.documentElement.style.fontSize = "");
        await page.setViewportSize({ width: 1440, height: 920 });
      }
    });
  }
}
