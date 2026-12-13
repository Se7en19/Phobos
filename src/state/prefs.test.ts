import { expect, test } from "vitest";
import { importedPreference, resolveTheme } from "./prefs";

test("resolveTheme: system sigue al sistema; light/dark fijan", () => {
  expect(resolveTheme("system", true)).toBe("dark");
  expect(resolveTheme("system", false)).toBe("light");
  expect(resolveTheme("light", true)).toBe("light");
  expect(resolveTheme("dark", false)).toBe("dark");
});

test("migrate only unchanged personal rules and respect a reset", () => {
  const migrated = (current: string | undefined, first = false) => importedPreference(current, "compact", "original", first);
  expect(migrated(undefined, true)).toBe("compact");
  expect(migrated(undefined)).toBeUndefined();
  expect(migrated("original")).toBe("compact");
  for (const custom of ["", "original ", "compact", "my rules"]) {
    expect(migrated(custom)).toBe(custom);
  }
  expect(importedPreference("original", "compact", undefined, false)).toBe("original");
});

test("never replace edited or cleared MCP preferences", () => {
  const migrate = (mcp?: string) => importedPreference(mcp, "filtered", "original", false);
  expect(migrate("original")).toBe("filtered");
  expect(migrate("[]")).toBe("[]");
  expect(migrate("custom")).toBe("custom");
  expect(migrate()).toBeUndefined();
});
