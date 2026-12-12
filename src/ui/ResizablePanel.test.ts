import { expect, test } from "vitest";
import { resizedPanelSize } from "./ResizablePanel";

test("resizing follows the grabbed edge and stops at the panel limits", () => {
  expect(resizedPanelSize("right", 280, 40, 208, 440)).toBe(320);
  expect(resizedPanelSize("left", 340, -40, 250, 520)).toBe(380);
  expect(resizedPanelSize("top", 208, -40, 112, 400)).toBe(248);
  expect(resizedPanelSize("right", 280, -200, 208, 440)).toBe(208);
  expect(resizedPanelSize("left", 340, -300, 250, 520)).toBe(520);
});
