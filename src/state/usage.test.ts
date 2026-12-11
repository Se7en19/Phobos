import { expect, test } from "vitest";
import { lastWeek } from "./usage";

test("lastWeek agrupa por día y proveedor, con hoy al final", () => {
  const now = new Date(2026, 11, 11, 15).getTime();
  const at = (daysAgo: number, hour = 9) => new Date(2026, 11, 11 - daysAgo, hour).getTime();
  const week = lastWeek([
    { ts: at(0), provider: "claude", ok: true }, { ts: at(0, 10), provider: "claude", ok: false },
    { ts: at(0, 11), provider: "codex", ok: true }, { ts: at(6), provider: "codex", ok: true }, { ts: at(7), provider: "codex", ok: true },
  ], now);
  expect(week).toHaveLength(7);
  expect(week[6].counts).toEqual({ claude: 2, codex: 1 });
  expect(week[0].counts).toEqual({ codex: 1 });
});
