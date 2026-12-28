import { expect, type Page } from "@playwright/test";

export async function authenticate(page: Page, user: string, key: string, action = "Iniciar sesión",
  entry = user === "plataforma" ? "plataforma" : user.endsWith("-b") || key === "USER_B" ? "B" : "A") {
  const password = process.env[key];
  if (!password) throw new Error("Falta la cuenta sintética " + key);
  if (action === "Cambiar cuenta") await page.getByRole("button", { name: action }).click();
  const authority = process.env.VITE_OIDC_AUTHORITY || "http://127.0.0.1:18080/realms/pacc";
  const passwordField = page.getByLabel("Contraseña", { exact: true });
  const resume = page.locator(".access-actions .primary");
  await passwordField.or(resume).first().waitFor({ timeout: 15_000 });
  if (await resume.isVisible()) await resume.click();
  await passwordField.waitFor();
  const platform = entry === "plataforma";
  if (platform !== (await page.locator("main").getAttribute("data-entry") === "platform")) {
    await page.getByRole("link", { name: platform ? "Acceso de plataforma" : "Acceso institucional" }).click();
  }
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

export async function access(page: Page, user: string, key: string, action?: string) {
  await authenticate(page, user, key, action);
  await expect(page.locator("header")).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).search).toBe("");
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
