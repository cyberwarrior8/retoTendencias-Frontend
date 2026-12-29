import { brand, icons } from "./brand";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { access, authenticate, settings } from "./support";

test.skip(process.env.PACC_ENTRADAS !== "1", "Ejecutar tests/fixtures/entradas.py");

test("15 · la misma marca identifica los dos accesos y la cabecera del portal", async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem("pacc.tema", "system"));
  for (const path of ["institucion", "plataforma"]) {
    await page.goto("/" + path);
    await expect(page.locator("#kc-form-login")).toBeVisible();
    await icons(page);
    for (const width of [1280, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 860 });
      await page.emulateMedia({ colorScheme: width === 768 || width === 375 ? "dark" : "light",
        forcedColors: width === 320 ? "active" : "none" });
      await brand(page, true);
      await expect(page.locator(".brand img")).toHaveCSS("background-color", "rgb(255, 255, 255)");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath("marca-" + path + "-" + width + ".png"), fullPage: true });
    }
    await page.emulateMedia({ colorScheme: "light", forcedColors: "none" });
  }
  await access(page, "plataforma", "PLATFORM");
  await expect(page.locator("header")).toContainText("Plataforma PACC");
  await icons(page);
  await page.locator("header .settings-link").click();
  const picker = page.getByRole("combobox", { name: "Tema", exact: true });
  await picker.selectOption("system");
  for (const width of [1280, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 860 });
    const dark = width === 768 || width === 375;
    await page.emulateMedia({ colorScheme: dark ? "dark" : "light", forcedColors: width === 320 ? "active" : "none" });
    await brand(page);
    await expect(page.locator(".brand img")).toHaveCSS("background-color",
      dark || width === 320 ? "rgb(255, 255, 255)" : "rgba(0, 0, 0, 0)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("marca-portal-" + width + ".png"), fullPage: true });
  }
});

test("15 · el nombre sigue visible si el navegador bloquea la imagen", async ({ page }) => {
  const logo = /\/brand\/pacc-09-v2-(128|256)\.png$/;
  await page.route(logo, route => route.abort());
  await page.goto("/");
  await expect(page.locator("#kc-form-login")).toBeVisible();
  await expect(page.locator(".access-scene .brand")).toHaveText("PACC");
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.locator("header .brand")).toHaveText("PACC");
  await page.unroute(logo);
  await page.reload();
  await expect(page.locator("header")).toContainText("Institución A");
  await brand(page);
  await icons(page);
});

test("solo habilita una institución verificada y descarta respuestas anteriores", async ({ page }) => {
  await page.goto("/institucion");
  await expect(page.locator("#description")).toBeHidden();
  await expect(page.locator("#institution")).toHaveAttribute("placeholder", "Sigla o nombre");
  await expect(page.locator("#username[placeholder], #password[placeholder]")).toHaveCount(0);
  const company = page.getByLabel("Institución", { exact: true });
  const login = page.getByRole("button", { name: "Iniciar sesión" });
  await page.getByLabel("Usuario o correo electrónico").fill("planificador-a");
  await expect(page).toHaveTitle("Acceso a PACC");
  await page.getByLabel("Contraseña", { exact: true }).fill("texto-de-prueba");
  await expect(login).toBeDisabled();
  const route = "**/api/v1/acceso/institucion";
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let seen!: () => void;
  const arrived = new Promise<void>(resolve => { seen = resolve; });
  await page.route(route, async request => {
    const response = await request.fetch();
    seen();
    await held;
    await request.fulfill({ response });
  }, { times: 1 });
  await company.fill("A");
  await arrived;
  await company.fill("Ausente");
  await expect(page.locator("#invalid")).toBeVisible();
  release();
  await expect(company).toHaveAttribute("aria-invalid", "true");
  await expect(login).toBeDisabled();
  await company.press("Enter");
  await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", "institution");
  await page.screenshot({ path: "test-results/no-encontrada.png" });
  await company.fill("  Institución A ");
  await expect(page.locator("#verified")).toBeVisible();
  await expect(login).toBeEnabled();
  await expect(company).toHaveAccessibleDescription("Institución verificada");
  await expect(page.locator("#institution-status")).toHaveAttribute("aria-label", "Institución verificada");
  await expect(page.locator("#company")).toHaveText("Institución");
  await expect(page.getByText("Institución verificada", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: "test-results/verificada.png" });
  await page.route(route, r => r.abort(), { times: 1 });
  await login.click();
  await expect(page.locator("#retry")).toBeVisible();
  await expect(login).toBeDisabled();
  await page.getByRole("button", { name: "Volver a consultar" }).click();
  await expect(login).toBeEnabled();
  await expect(company).toHaveValue("  Institución A ");
});

for (const [account, password, entry] of [
  ["planificador-a", "USER_A", "B"], ["planificador-a", "USER_A", "plataforma"], ["plataforma", "PLATFORM", "A"],
]) {
  test("deniega " + account + " en " + entry, async ({ page }) => {
    await page.goto(entry === "plataforma" ? "/plataforma#inicio" : "/institucion#inicio");
    await authenticate(page, account, password, "Iniciar sesión", entry);
    await expect(page.locator("h1")).toHaveText("Acceso denegado");
    await page.setViewportSize({ width: 834, height: 768 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    await expect(page.locator(".access-scene p")).toBeHidden();
    await expect(page.locator(".access-scene .brand")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Acceso denegado" })).toBeVisible();
    await brand(page, true);
    await expect(page.locator("main a")).toHaveCount(0);
    await expect(page.getByRole("button", { name: entry === "plataforma" ? "Volver al acceso" : "Usar otra cuenta" })).toBeVisible();
    if (entry === "plataforma") await expect(page.getByRole("button", { name: "Usar otra cuenta" })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText(entry === "plataforma" ? "administración de plataforma" : "tu institución");
    await expect(page.locator("header")).toHaveCount(0);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header")).toHaveCount(0);
  });
}

test("reflujo, contraste y navegación por teclado en ambas entradas", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pacc.tema", "system"));
  for (const path of ["/plataforma", "/institucion"]) {
    await page.goto(path);
    await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", path === "/plataforma" ? "platform" : "institution");
    await expect(page.locator("main a:not(#restart)")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("pacc_destino")).toBe(false);
    const company = page.getByLabel("Institución", { exact: true });
    await expect(company).toHaveCount(path === "/plataforma" ? 0 : 1);
    await page.locator("#kc-form-login").waitFor();
    await page.keyboard.press("Tab");
    if (path === "/institucion") {
      await expect(company).toBeFocused();
      await company.fill("desconocida");
      await expect(company).toHaveAttribute("aria-invalid", "true");
      await page.keyboard.press("Tab");
    }
    await expect(page.getByLabel("Usuario o correo electrónico")).toBeFocused();
    for (const width of [320, 390, 834, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      await page.emulateMedia({ colorScheme: width === 834 ? "dark" : "light",
        contrast: width === 390 ? "more" : "no-preference", reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveCSS("color-scheme", width === 834 ? "dark" : "light");
      await page.evaluate(zoom => document.documentElement.style.fontSize = zoom, width === 320 ? "200%" : "100%");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 834 || width === 1440)
        await page.screenshot({ path: "test-results/login-" + path.slice(1) + "-" + width + ".png", fullPage: true });
      const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
    }
  }
});

for (const action of ["Reintentar", "Iniciar sesión"]) {
  test("recupera el acceso de plataforma tras una interrupción del retorno con " + action, async ({ page }) => {
    await page.goto("/plataforma/#instituciones");
    await page.route("**/protocol/openid-connect/token", route => route.abort(), { times: 1 });
    await authenticate(page, "plataforma", "PLATFORM");
    await expect(page.locator("h1")).toHaveText("No se pudo verificar el acceso");
    await expect(page).toHaveURL(/\/plataforma#inicio$/);
    await expect(page.locator("main[data-entry=platform]")).toBeVisible();
    await expect(page.locator("header, nav, main a")).toHaveCount(0);
    await page.getByRole("button", { name: action }).click();
    await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", "platform");
    await expect(page.locator("#institution")).toHaveCount(0);
    await access(page, "plataforma", "PLATFORM");
    await expect(page.locator("h1")).toHaveText("Mi acceso");
    expect(await page.evaluate(() => sessionStorage.getItem("pacc.retorno"))).toBeNull();
  });
}

test("cada URL mantiene su acceso sin ofrecer el otro portal", async ({ page }) => {
  for (const path of ["/", "/institucion", "/institucion/", "/plataforma", "/plataforma/"]) {
    const platform = path.startsWith("/plataforma");
    await page.goto(path + "#inicio");
    await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", platform ? "platform" : "institution");
    await expect(page.locator("#institution")).toHaveCount(platform ? 0 : 1);
    await expect(page.locator("main a:not(#restart)")).toHaveCount(0);
    await expect(page.locator(".access-scene")).toHaveCSS("background-image",
      platform ? /platform\.svg/ : /institution\.svg/);
  }
});

test("acepta barras finales y descarta una sesión del otro acceso", async ({ page }) => {
  const institution = page.getByLabel("Institución", { exact: true });
  await page.goto("/plataforma/?desde=portal#inicio");
  await expect(page.locator("h1")).toHaveText("Acceso de plataforma");
  await expect(institution).toHaveCount(0);
  await access(page, "plataforma", "PLATFORM");
  await page.goto("/plataforma//#inicio");
  await expect(page.locator("header")).toContainText("Plataforma PACC");
  await page.goto("/institucion/#inicio");
  await expect(institution).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
  await access(page, "planificador-a", "USER_A");
  await page.goto("/plataforma/#inicio");
  await expect(page.locator("h1")).toHaveText("Acceso de plataforma");
  await expect(institution).toHaveCount(0);
  await expect(page.locator("header")).toHaveCount(0);
});

test("al limpiar la búsqueda sin resultados el foco vuelve al campo de borradores", async ({ page }) => {
  await page.route("**/api/v1/requerimientos", route => route.fulfill({ json: [{
    requerimientoId: "A-101", ejercicioId: 1001, periodoId: 1, anio: 2026, moneda: "DOP",
    revision: 1, estado: "borrador", estadoPeriodo: "abierto", departamentoId: 11, montoAnual: "0.00", numeroLineas: 0,
    proyectoId: null, fuenteId: null, areaId: null, responsableId: null,
  }] }));
  await page.goto("/institucion/#requerimientos");
  await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
  const search = page.getByRole("searchbox", { name: "Buscar borradores" });
  await search.fill("sin-datos");
  await page.getByRole("button", { name: "Limpiar búsqueda" }).press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(page.getByRole("button", { name: "Detalle trimestral" })).toBeVisible();
});

for (const action of ["cerrar", "cerrar sin escritura", "denegar"]) {
  test("retira el portal al " + action + " con almacenamiento bloqueado", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.name));
    await page.goto("/institucion/#requerimientos");
    await access(page, "planificador-a", "USER_A", { open: "requerimientos" });
    await expect(page.getByRole("button", { name: "Actualizar lista" })).toBeEnabled();
    await page.evaluate(blockWrites => {
      window.name = "pestana-de-prueba";
      const deny = () => { throw new DOMException("Bloqueado", "SecurityError"); };
      Storage.prototype.removeItem = deny;
      if (blockWrites) Storage.prototype.setItem = deny;
    }, action === "cerrar sin escritura");
    if (action.startsWith("cerrar")) {
      await settings(page);
      await page.getByRole("button", { name: "Cerrar sesión" }).click();
      if (action === "cerrar sin escritura") {
        await expect(page.locator("h1")).toHaveText("No pudimos confirmar el cierre de sesión.");
        await page.getByRole("button", { name: "Reintentar" }).click();
        await expect(page.locator("h1")).toHaveText("No pudimos confirmar el cierre de sesión.");
      } else await expect(page.locator("#institution")).toBeVisible();
    } else {
      await page.route("**/api/v1/sesion", route => route.fulfill({ status: 403 }));
      await page.getByText("Actualizar acceso").click();
      await expect(page.locator("h1")).toHaveText("Acceso denegado");
    }
    await expect(page.locator("header, nav")).toHaveCount(0);
    // Una navegación crea una entrada de historial distinta antes de recargar.
    await page.goto("/institucion/?volver=1");
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header, nav")).toHaveCount(0);
    await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", "institution");
    await page.reload();
    await expect(page.locator("form")).toBeVisible();
    await expect(page.locator("header, nav")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("una sola pantalla de plataforma, sin directorio y con contraseña visible a petición", async ({ page }) => {
  let directory = 0;
  let submissions = 0;
  page.on("request", r => {
    if (r.url().endsWith("/acceso/institucion")) directory++;
    if (r.method() === "POST" && r.url().includes("/login-actions/authenticate")) submissions++;
  });
  await page.goto("/plataforma#instituciones");
  const password = page.getByLabel("Contraseña", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await expect(page.locator("#institution")).toHaveCount(0);
  await page.getByRole("button", { name: "Mostrar contraseña" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar contraseña" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await access(page, "plataforma", "PLATFORM");
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  expect(directory).toBe(0);
  expect(submissions).toBe(1);
});

test("al cambiar la institución durante la comprobación final se cancela el envío", async ({ page }) => {
  await page.goto("/institucion");
  const company = page.getByLabel("Institución", { exact: true });
  await company.fill("A");
  await expect(page.locator("#verified")).toBeVisible();
  await page.getByLabel("Usuario o correo electrónico").fill("planificador-a");
  await expect(page).toHaveTitle("Acceso a PACC");
  await page.getByLabel("Contraseña", { exact: true }).fill("muestra");
  const login = page.getByRole("button", { name: "Iniciar sesión" });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/acceso/institucion", async route => {
    const request = route.request().postDataJSON();
    expect(Object.keys(request).sort()).toEqual(["codigoEsperado", "institucion", "referencia"]);
    await gate;
    await route.abort();
  }, { times: 1 });
  const sent = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/acceso/institucion"));
  await login.click();
  await sent;
  await company.fill("No existe");
  release();
  await expect(page.locator("#invalid")).toBeVisible();
  await expect(login).toBeDisabled();
  await expect(page.locator("#password")).toHaveValue("muestra");
});

test("un error de contraseña conserva la entrada y el acceso correcto abre Mi acceso", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pacc.tema", "dark"));
  await page.goto("/institucion#requerimientos");
  await page.getByLabel("Institución", { exact: true }).fill("A");
  await page.locator("#verified").waitFor();
  await page.locator("#username").fill("planificador-a");
  await page.locator("#password").fill("muestra-invalida");
  await page.locator("#kc-login").click();
  await expect(page.getByRole("alert")).toContainText("No se pudo iniciar sesión");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator("#password")).toHaveValue("");
  await expect(page.locator("#institution")).toBeVisible();
  await access(page, "planificador-a", "USER_A");
  await expect(page.locator("h1")).toHaveText("Mi acceso");
});

test("la plataforma solo ofrece apariencia y cierre de sesión incluso desde la raíz", async ({ page }) => {
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.goto("/#instituciones");
  await settings(page);
  await expect(page.getByRole("button", { name: "Cambiar cuenta" })).toHaveCount(0);
  await expect(page.locator(".preference-row h2")).toHaveText(["Apariencia", "Sesión"]);
  await expect(page.locator("#account-change")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toHaveAccessibleDescription(
    "Se cerrará en todas las pestañas que comparten esta sesión.");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  const portal = page.locator("main[data-portal]");
  await expect(portal).toHaveAttribute("data-entry", "platform");
  await expect(page.locator("#institution")).toHaveCount(0);
  await access(page, "plataforma", "PLATFORM");
  await settings(page);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(portal).toHaveAttribute("data-entry", "platform");
  await expect(page.locator("#institution")).toHaveCount(0);
});

test("13 · la configuración recuerda el tema y conserva ambas entradas", async ({ page }, info) => {
  const root = page.locator("html");
  const picker = page.getByRole("combobox", { name: "Tema", exact: true });
  const gear = page.getByRole("link", { name: "Configuración", exact: true });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/institucion#usuarios");
  await expect(page.locator("#kc-form-login")).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "light");
  await access(page, "admin-a", "ADMIN_A", { open: "usuarios" });
  await expect(page.locator("header")).toContainText("Institución A");
  await expect(page.locator("header button, header select")).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  await gear.focus();
  await gear.press("Enter");
  await expect(page).toHaveURL(/#configuracion$/);
  await expect(page.locator("h1")).toHaveText("Configuración");
  await expect(page.locator("h1")).toBeFocused();
  await expect(gear).toHaveAttribute("aria-current", "page");
  await expect(picker).toHaveValue("light");
  await expect(page.locator(".preference-row h2")).toHaveText(["Apariencia", "Cuenta", "Sesión"]);
  const change = page.getByRole("button", { name: "Cambiar cuenta" });
  const close = page.getByRole("button", { name: "Cerrar sesión" });
  await expect(change).toHaveAccessibleDescription("Identifícate con otra cuenta en esta pestaña. Entrarás en Mi acceso.");
  await expect(close).toHaveAccessibleDescription("Se cerrará en todas las pestañas que comparten esta sesión.");
  if (process.env.PACC_CAPTURAS === "1") await page.screenshot({ path: info.outputPath("ajustes-institucion.png") });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(page.locator("#account-change")).toBeVisible();
  await expect(page.locator("#session-close")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(scan.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
  await page.screenshot({ path: info.outputPath("configuracion-institucion-320.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await picker.focus();
  await picker.press("ArrowDown");
  await expect(picker).toHaveValue("dark");
  await expect(picker).toBeFocused();
  await page.emulateMedia({ colorScheme: "light", contrast: "more" });
  await expect(root).toHaveCSS("color-scheme", "dark");
  await expect(root).toHaveCSS("--accent", "#b2dcff");
  await page.emulateMedia({ contrast: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: info.outputPath("configuracion-oscura.png"), fullPage: true });
  await page.goBack();
  await expect(page.locator("h1")).toHaveText("Usuarios y roles");
  await page.reload();
  await expect(page.getByRole("button", { name: "Crear usuario" })).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.screenshot({ path: "test-results/tema-oscuro.png" });
  await settings(page);
  await page.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Usuarios y roles");
  await settings(page);
  await expect(page.getByRole("heading", { name: "Cuenta", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cambiar cuenta" }).click();
  await expect(page.locator("#kc-form-login")).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.goto("/plataforma#configuracion");
  await access(page, "plataforma", "PLATFORM", { open: "configuracion" });
  await expect(picker).toHaveValue("light");
  await expect(root).toHaveCSS("color-scheme", "light");
  await expect(page.getByRole("button", { name: "Cambiar cuenta" })).toHaveCount(0);
  await expect(page.locator(".preference-row h2")).toHaveText(["Apariencia", "Sesión"]);
  if (process.env.PACC_CAPTURAS === "1") await page.screenshot({ path: info.outputPath("ajustes-plataforma.png") });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator('main[data-portal][data-entry="platform"] #kc-form-login')).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "light");
  await expect(page.locator("main a:not(#restart)")).toHaveCount(0);
  await page.goto("/institucion#configuracion");
  await expect(page.locator("#institution")).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.goto("/plataforma#configuracion");
  await access(page, "plataforma", "PLATFORM", { open: "configuracion" });
  await expect(picker).toHaveValue("light");
  await picker.selectOption("system");
  await page.reload();
  await expect(picker).toHaveValue("system");
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.setViewportSize({ width: 320, height: 820 });
  await expect(page.locator("main h1")).toHaveText("Configuración");
  await expect(page.getByRole("link", { name: "Usuarios y roles" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(report.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
  await page.screenshot({ path: "test-results/tema-sistema.png" });
  await page.screenshot({ path: info.outputPath("configuracion-320.png"), fullPage: true });
  await page.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("Mi acceso");
  await settings(page);
  await expect(page.getByRole("button", { name: "Cambiar cuenta" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator("#kc-form-login")).toBeVisible();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.goto("/institucion#configuracion");
  await access(page, "admin-a", "ADMIN_A", { open: "configuracion" });
  await expect(picker).toHaveValue("dark");
  await picker.selectOption("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(picker).toHaveValue("light");
  await expect(root).toHaveCSS("color-scheme", "light");
  await page.setViewportSize({ width: 1340, height: 860 });
  await page.screenshot({ path: info.outputPath("configuracion-clara.png"), fullPage: true });
  await page.goto("/#usuarios");
  await expect(page.locator("main h1")).toHaveText("Usuarios y roles");
  await expect(page.getByRole("button", { name: "Crear usuario" })).toBeVisible();
  await page.screenshot({ path: "test-results/tema-claro.png" });
});

test("06 · una salida incierta oculta los datos al volver y permite reintentar desde la plataforma", async ({ page }) => {
  let sent = 0;
  let logoutPages = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith("/openid-connect/logout")) logoutPages++;
  });
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  await page.route("**/api/v1/sesion/cerrar", async route => {
    sent++;
    if (sent === 1) return route.abort();
    if (sent === 2) {
      const response = await route.fetch();
      expect(response.status()).toBe(204);
      return route.abort();
    }
    return route.continue();
  });
  await settings(page);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  const failure = page.getByRole("heading", { name: "No pudimos confirmar el cierre de sesión." });
  await expect(failure).toBeVisible();
  await expect(page.locator("main[data-entry=platform]")).toBeVisible();
  await expect(page.locator("header, nav, .access-actions a")).toHaveCount(0);
  await page.goto("/#instituciones");
  await expect(failure).toBeVisible();
  await expect(page.locator("header, nav")).toHaveCount(0);
  await page.reload();
  await expect(failure).toBeVisible();
  await expect(page.locator("main[data-entry=platform]")).toBeVisible();
  expect(sent).toBe(1);
  const retry = page.getByRole("button", { name: "Reintentar" });
  await retry.click();
  await expect(failure).toBeVisible();
  await retry.click();
  await expect(page.locator("main[data-portal][data-entry=platform]")).toBeVisible();
  await expect(page.locator("#institution")).toHaveCount(0);
  expect(sent).toBe(3);
  expect(logoutPages).toBe(0);
  await access(page, "plataforma", "PLATFORM");
  await expect(page.locator("h1")).toHaveText("Mi acceso");
});

test("06 · solo se descartan los cambios tras la confirmación y el cierre se envía una vez", async ({ page }) => {
  await page.goto("/#inicio");
  await access(page, "admin-a", "ADMIN_A");
  await page.locator("nav").getByRole("link", { name: "Usuarios y roles", exact: true }).click();
  await page.getByRole("button", { name: "Crear usuario" }).click();
  const name = page.getByRole("textbox", { name: "Nombre de la persona", exact: true });
  await name.fill("Sesión anterior");
  await page.getByRole("button", { name: "Guardar para después" }).click();
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await expect(name).toHaveValue("Sesión anterior");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Sesión anterior");
  await name.fill("Edición pendiente");
  const gear = page.getByRole("link", { name: "Configuración", exact: true });
  let sent = 0;
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  await page.route("**/api/v1/sesion/cerrar", async route => {
    sent++;
    await wait;
    return route.continue();
  });
  await gear.click();
  await expect(page.getByRole("dialog")).toContainText("Tienes cambios sin guardar");
  await page.goBack();
  await expect(page).toHaveURL(/#usuarios$/);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Seguir editando" }).click();
  await expect(name).toHaveValue("Edición pendiente");
  await expect(gear).toBeFocused();
  await expect(page).toHaveURL(/#usuarios$/);
  expect(sent).toBe(0);
  await gear.click();
  await page.getByRole("button", { name: "Descartar y continuar" }).click();
  await expect(page.locator("h1")).toHaveText("Configuración");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cambiar cuenta" })).toHaveAccessibleDescription(
    /Se eliminarán las copias temporales de esta pestaña\./);
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toHaveAccessibleDescription(
    /Se eliminarán las copias temporales\./);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator("header, nav, dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Cerrando sesión…" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("pacc.formularios.v1"))).toBeNull();
  await expect(page.getByRole("button")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#usuarios$/);
  await expect(page.locator("header, nav, #contenido")).toHaveCount(0);
  release();
  await expect(page.locator("#institution")).toHaveValue("");
  await expect(page.locator("#username")).toHaveValue("");
  await expect(page.locator("#kc-login")).toBeDisabled();
  expect(sent).toBe(1);
  await access(page, "admin-a", "ADMIN_A");
  await expect(page.locator("h1")).toHaveText("Mi acceso");
  await page.locator("nav").getByRole("link", { name: "Usuarios y roles", exact: true }).click();
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await expect(name).toHaveValue("");
});

test("06 · la salida se propaga a una copia de la pestaña y conserva la otra cuenta", async ({ page, context }) => {
  await page.goto("/#usuarios");
  await access(page, "admin-a", "ADMIN_A");
  const opened = page.waitForEvent("popup");
  await page.evaluate(() => { window.open("/#inicio", "_blank"); });
  const copy = await opened;
  await expect(copy.locator("header")).toContainText("Institución A");
  const separate = await context.newPage();
  await separate.goto("/#inicio");
  await access(separate, "planificador-b", "USER_B");
  await settings(page);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  for (const tab of [page, copy]) {
    await expect(tab.locator("#institution")).toHaveValue("", { timeout: 18_000 });
    await expect(tab.locator("header, nav")).toHaveCount(0);
  }
  await separate.reload();
  await expect(separate.locator("header")).toContainText("Institución B");
});

test("06 · la caducidad tras un cierre incierto no prueba la salida del proveedor", async ({ page }) => {
  await page.goto("/plataforma#instituciones");
  await access(page, "plataforma", "PLATFORM");
  let count = 0;
  await page.route("**/api/v1/sesion/cerrar", route => route.fulfill({ status: ++count === 1 ? 503 : 401 }));
  await settings(page);
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("heading")).toHaveText("No pudimos confirmar el cierre de sesión.");
  await page.clock.setFixedTime(new Date(Date.now() + 86_400_000));
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("status")).toContainText("podría seguir activa");
  await expect(page.locator("header, nav, #kc-form-login")).toHaveCount(0);
  await page.getByRole("button", { name: "Volver al acceso" }).click();
  await expect(page.locator("main[data-portal][data-entry=platform]")).toBeVisible();
  await expect(page.locator("#institution")).toHaveCount(0);
  expect(count).toBe(2);
});

test("06 · recargar un cierre pendiente conserva el tema de su propia pestaña", async ({ page, context }) => {
  await page.goto("/#inicio");
  await access(page, "admin-a", "ADMIN_A");
  await settings(page);
  await page.getByRole("combobox", { name: "Tema" }).selectOption("dark");
  const other = await context.newPage();
  await other.goto("/#inicio");
  await access(other, "planificador-b", "USER_B");
  await settings(other);
  const picker = other.getByRole("combobox", { name: "Tema" });
  await picker.selectOption("system");
  await picker.selectOption("light");
  await page.route("**/api/v1/sesion/cerrar", route => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("heading")).toHaveText("No pudimos confirmar el cierre de sesión.");
  await page.reload();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator("#institution")).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(other.locator("html")).toHaveCSS("color-scheme", "light");
});
