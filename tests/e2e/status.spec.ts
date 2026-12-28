import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"]) {
  for (const width of [320, 720]) {
    test("estados informativos · " + theme + " · " + width, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 740 });
      await page.goto("/tests/components/status.html");
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const badges = page.locator(".badge");
      await expect(badges).toHaveText([
        "Activo", "Pendiente de activación", "Bloqueado", "Suspendido", "Borrador",
        "Pendiente de pago 999,999,999,999.99 DOP",
      ]);
      await expect(badges.locator('svg[aria-hidden="true"]')).toHaveCount(6);
      await expect(page.getByRole("button")).toHaveCount(0);
      const measurements = await badges.evaluateAll(nodes => {
        function luminance(rgb: string) {
          const [r, g, b] = rgb.match(/\d+/g)!.map(channel => {
            const value = Number(channel) / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        const background = luminance(getComputedStyle(document.querySelector(".surface")!).backgroundColor);
        return nodes.map(node => {
          const style = getComputedStyle(node);
          const foreground = luminance(style.color);
          return {
            icon: node.querySelector("path")!.getAttribute("d"),
            contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
            neutral: style.cursor !== "pointer" && node.tabIndex === -1 && style.borderRadius === "0px" &&
              style.backgroundColor === "rgba(0, 0, 0, 0)",
            fits: node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth,
          };
        });
      });
      expect(new Set(measurements.slice(0, 5).map(item => item.icon)).size).toBe(5);
      for (const item of measurements) {
        expect(item.contrast).toBeGreaterThanOrEqual(4.5);
        expect(item.neutral && item.fits).toBe(true);
      }
      await testInfo.attach("contraste", { body: JSON.stringify(measurements), contentType: "application/json" });
      await testInfo.attach("estados", { body: await page.screenshot(), contentType: "image/png" });
    });
  }
}
