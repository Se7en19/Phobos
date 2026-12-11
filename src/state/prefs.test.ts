import { expect, test } from "vitest";
import { resolveTheme } from "./prefs";

test("resolveTheme: system sigue al sistema; light/dark fijan", () => {
  expect(resolveTheme("system", true)).toBe("dark");
  expect(resolveTheme("system", false)).toBe("light");
  expect(resolveTheme("light", true)).toBe("light");
  expect(resolveTheme("dark", false)).toBe("dark");
});
