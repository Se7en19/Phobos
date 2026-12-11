import { describe, expect, it, test } from "vitest";
import { formatQuota, lastWeek } from "./usage";

describe("formatQuota", () => {
  it("shows all reported quota windows and their remaining percentages", () => {
    const text = formatQuota({ rateLimitsByLimitId: { codex: { limitName: "Codex", primary: { usedPercent: 25, windowDurationMins: 300 }, secondary: { usedPercent: 80, windowDurationMins: 10080 } }, extra: { normalModelSlug: "model-x", primary: { usedPercent: 100 } } } });
    expect(text).toContain("75% remaining (300 min)");
    expect(text).toContain("20% remaining (10080 min)");
    expect(text).toContain("**model-x**\n- 0% remaining");
  });

  it("does not invent quota when none is reported", () => {
    expect(formatQuota({ rateLimits: { primary: null } })).toContain("did not report");
  });
});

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
