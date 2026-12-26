import { expect, type Page } from "@playwright/test";

export async function authenticate(page: Page, user: string, key: string, action = "Iniciar sesión",
  entry = user === "plataforma" ? "plataforma" : user.endsWith("-b") || key === "USER_B" ? "B" : "A") {
  const password = process.env[key];
  if (!password) throw new Error("Falta la cuenta sintética " + key);
  if (action === "Cambiar cuenta") await page.getByRole("button", { name: action }).click();
  const platform = entry === "plataforma";
  if (platform !== (/^\/plataforma\/*$/.test(new URL(page.url()).pathname))) {
    await page.getByRole("link", { name: platform ? "Acceso de plataforma" : "Acceso institucional" }).click();
  }
  if (!platform) {
    await page.getByLabel("Institución", { exact: true }).fill(entry);
    await expect(page.getByText("Institución verificada", { exact: true })).toBeVisible();
  }
  await page.getByLabel("Usuario o correo electrónico").fill(user);
  await page.getByRole("button", { name: /Iniciar sesión|Usar otra cuenta/ }).click();
  await page.locator("#password").waitFor({ timeout: 8_000 });
  const authority = process.env.VITE_OIDC_AUTHORITY || "http://127.0.0.1:18080/realms/pacc";
  expect(page.url().startsWith(authority + "/protocol/openid-connect/auth?")).toBe(true);
  if (!(await page.locator("#username").isVisible())) {
    await page.getByRole("button", { name: "Restart login" }).click();
  }
  await page.locator("#username").fill(user, { timeout: 8_000 });
  expect(page.url().startsWith(authority + "/")).toBe(true);
  await page.locator("#password").fill(password);
  await page.locator("#kc-login").click();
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
