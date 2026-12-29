import { expect, type Page } from "@playwright/test";

export async function authenticate(page: Page, user: string, key: string, action = "Iniciar sesión",
  entry = user === "plataforma" ? "plataforma" : user.endsWith("-b") || key === "USER_B" ? "B" : "A") {
  const password = process.env[key];
  if (!password) throw new Error("Falta la cuenta sintética " + key);
  if (action === "Cambiar cuenta") {
    await settings(page);
    await page.getByRole("button", { name: action }).click();
  }
  const authority = process.env.VITE_OIDC_AUTHORITY || "http://127.0.0.1:18080/realms/pacc";
  const passwordField = page.getByLabel("Contraseña", { exact: true });
  const resume = page.locator(".access-actions .primary");
  await passwordField.or(resume).first().waitFor({ timeout: 15_000 });
  if (await resume.isVisible()) await resume.click();
  await passwordField.waitFor();
  const platform = entry === "plataforma";
  await expect(page.locator("main a:not(#restart)")).toHaveCount(0);
  await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", platform ? "platform" : "institution");
  expect(page.url().startsWith(authority + "/")).toBe(true);
  const restart = page.getByRole("link", { name: "Usar otra cuenta" });
  if (await restart.isVisible()) {
    await restart.click();
    await page.locator("#username").waitFor({ timeout: 8_000 });
    await expect(page.locator("main[data-portal]")).toHaveAttribute("data-entry", platform ? "platform" : "institution");
  }
  if (!platform) {
    await page.getByLabel("Institución", { exact: true }).fill(entry);
    await expect(page.locator("#verified")).toBeVisible();
  }
  await page.getByLabel("Usuario o correo electrónico").fill(user);
  await passwordField.fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

export async function access(page: Page, user: string, key: string,
  options: { change?: boolean; open?: string } = {}) {
  await authenticate(page, user, key, options.change ? "Cambiar cuenta" : undefined);
  await expect(page.locator("header")).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).search).toBe("");
  await expect(page).toHaveURL(/#inicio$/);
  await expect(page.locator("main h1")).toHaveText("Mi acceso");
  // La navegación al módulo es una acción posterior al inicio de sesión.
  if (options.open) {
    const url = new URL(page.url());
    url.hash = options.open;
    await page.goto(url.href);
  }
}

export async function settings(page: Page) {
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Configuración", level: 1 })).toBeVisible();
}

// Cambiar el tema desde otra pestaña conserva la edición y los diálogos del escenario.
export async function appearance(page: Page, value: "system" | "dark" | "light") {
  const opened = page.waitForEvent("popup", { timeout: 8_000 });
  await page.evaluate(() => { window.open(location.pathname + "#configuracion", "_blank"); });
  const tab = await opened;
  try {
    await tab.getByRole("combobox", { name: "Tema", exact: true }).selectOption(value);
    await expect(tab.locator(".theme-picker [role=status]")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", await tab.locator("html").getAttribute("data-theme") ?? "");
  } finally {
    await tab.close();
    await page.bringToFront();
  }
}

export async function answerExit(page: Page, exit: () => Promise<unknown>, discard = false) {
  const response = page.waitForEvent("dialog", { timeout: 5_000 }).then(async dialog => {
    const type = dialog.type();
    const message = dialog.message();
    if (discard) await dialog.accept();
    else await dialog.dismiss();
    expect(type).toBe("confirm");
    expect(message).toContain("sin guardar");
  });
  await Promise.all([response, exit()]);
}
