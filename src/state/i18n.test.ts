import { afterEach, expect, it } from "vitest";
import { catalogs, logMessage, resolveLocale, setLanguage, t, translateError } from "./i18n";

afterEach(() => setLanguage("en-US"));

it("keeps the same placeholders in every translation and covers static calls", () => {
  const keys = new Set<string>();
  const tokens = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort();
  for (const catalog of Object.values(catalogs)) {
    for (const [key, row] of Object.entries(catalog)) {
      expect(keys.has(key), key).toBe(false);
      keys.add(key);
      expect([4, 5], key).toContain(row.length);
      for (const value of row) {
        expect(value.trim(), key).toBeTruthy();
        expect(tokens(value), key).toEqual(tokens(key));
      }
    }
  }
  const files = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.*"], { eager: true, query: "?raw", import: "default" });
  for (const [file, source] of Object.entries(files)) {
    for (const [, key] of source.matchAll(/\bt\("([^"]+)"/g)) expect(keys.has(key), file + " " + key).toBe(true);
  }
});

it("uses Mexican Spanish for Latin America and respects an explicit region", () => {
  expect(resolveLocale("system", "es-419")).toBe("es-MX");
  expect(resolveLocale("es")).toBe("es-MX");
  expect(resolveLocale("es_ES")).toBe("es-ES");
  expect(resolveLocale("en-GB")).toBe("en-US");
  setLanguage("es-MX");
  expect(t("Settings")).toBe("Configuración");
  setLanguage("es-ES");
  expect(t("Settings")).toBe("Ajustes");
});

it("keeps paths isolated in Arabic and preserves external output", () => {
  setLanguage("ar-EG");
  expect(t("{0} is not installed", "/bin/demo")).toContain("\u2068/bin/demo\u2069");
  expect(translateError("external: file missing")).toBe("external: file missing");
  setLanguage("es-MX");
  expect(translateError("Invalid hooks JSON (line 1, column 23)")).toContain("línea 1, columna 23");
  expect(logMessage("Codex: turn started with demo")).toContain("Inició el turno · demo");
});
