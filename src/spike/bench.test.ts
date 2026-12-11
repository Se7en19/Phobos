import { expect, test } from "vitest";
import { frameStats } from "./frames";

test("frameStats: p95, max y validez", () => {
  const s = frameStats([16, 16, 16, 40, 16, 16, 16, 16, 16, 16, 16]);
  expect(s.maxMs).toBe(40);
  expect(s.p95Ms).toBe(40);
  expect(s.valid).toBe(true);
  expect(frameStats([16, 16, 16]).valid).toBe(false);
});
