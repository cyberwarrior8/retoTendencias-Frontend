import { expect, type Page } from "@playwright/test";

export async function brand(page: Page, login = false) {
  const width = await page.evaluate(() => innerWidth);
  const side = width <= 800 ? (login ? 48 : 40) : (login ? 64 : 44);
  const mark = page.getByRole("img", { name: "PACC", exact: true });
  await expect(mark).toHaveCount(1);
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute("src", /\/brand\/pacc-09-v2-128\.png$/);
  await expect(mark).toHaveCSS("width", side + "px");
  await expect(mark).toHaveCSS("height", side + "px");
  await expect(mark).toHaveCSS("filter", "none");
  await expect(page.locator(".brand")).toHaveText("");
  await expect(page.locator(".brand svg")).toHaveCount(0);
  await expect(page).toHaveTitle(/PACC/);
  await expect.poll(() => mark.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
}

export async function icons(page: Page) {
  const links = page.locator('link[rel="icon"], link[rel="apple-touch-icon"]');
  await expect(links).toHaveCount(4);
  const results = await links.evaluateAll(async nodes => Promise.all(nodes.map(async node => {
    const link = node as HTMLLinkElement;
    const url = new URL(link.href);
    if (url.origin !== location.origin) throw new Error("Icono externo");
    const icon = new Image();
    icon.src = link.href;
    await icon.decode();
    return [link.rel, link.sizes.value, url.pathname.split("/").pop(), icon.naturalWidth, icon.naturalHeight];
  })));
  expect(results).toEqual([16, 32, 48, 180].map(n => [
    n === 180 ? "apple-touch-icon" : "icon", n + "x" + n, "pacc-09-v2-" + n + ".png", n, n,
  ]));
}
