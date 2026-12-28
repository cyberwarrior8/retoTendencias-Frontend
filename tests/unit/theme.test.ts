import { it, expect, vi } from "vitest";
import { accountKey, readTheme, saveTheme, theme } from "../../src/shared/theme/preference";

it("solo admite las tres preferencias", () => {
  expect(["light", "dark", "system", "auto", "", null, undefined].map(theme))
    .toEqual(["light", "dark", "system", "light", "light", "light", "light"]);
});

it("separa cuentas e instituciones y recuerda el último tema de entrada sin datos de identidad", async () => {
  const subject = "sujeto-de-prueba";
  const key = (sujeto: string, tenantId: string) => accountKey({ sujeto, tenantId });
  const a = await key(subject, "101");
  const b = await key(subject, "202");
  const c = await key("otra-cuenta", "101");
  expect(new Set([a, b, c]).size).toBe(3);
  expect(a).toMatch(/^pacc\.tema\.[0-9a-f]{64}$/);
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: stored.get.bind(stored), setItem: stored.set.bind(stored) });
  try {
    expect(saveTheme(a, "dark")).toBe(true);
    expect(saveTheme(b, "system")).toBe(true);
    expect(readTheme(await key(subject, "101"))).toBe("dark");
    expect(readTheme(b)).toBe("system");
    expect(readTheme(c)).toBe("light");
    expect(stored.get("pacc.tema")).toBe("system");
    expect(JSON.stringify([...stored])).not.toContain(subject);
  } finally {
    vi.unstubAllGlobals();
  }
});
