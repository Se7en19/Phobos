import { expect, test } from "vitest";
import { matches } from "./keys";

const press = (key: string, o: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });

test("matches: exige exactamente los modificadores del atajo", () => {
  expect(matches(press("M", { ctrlKey: true, shiftKey: true }), "Mod+Shift+M")).toBe(true);
  expect(matches(press("m", { ctrlKey: true }), "Mod+Shift+M")).toBe(false);
  expect(matches(press("`", { ctrlKey: true }), "Ctrl+`")).toBe(true);
  expect(matches(press("p"), "Mod+P")).toBe(false);
});
