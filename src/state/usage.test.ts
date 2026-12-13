import { describe, expect, it, test } from "vitest";
import { usageReport, usageByModel, lastWeek } from "./usage";

describe("usageReport", () => {
  it("shows all reported Codex windows and their used percentages", () => {
    const { groups } = usageReport("codex", { rateLimitsByLimitId: { codex: { limitName: "Codex", primary: { usedPercent: 25, windowDurationMins: 300 }, secondary: { usedPercent: 80, windowDurationMins: 10080 } }, extra: { normalModelSlug: "model-x", primary: { usedPercent: 100 } } } });
    expect(groups).toMatchObject([
      { name: "Codex", windows: [{ label: "Session (5 hours)", percent: 25 }, { label: "Weekly (7 days)", percent: 80 }] },
      { name: "model-x", windows: [{ percent: 100 }] },
    ]);
  });

  it("does not invent quota when none is reported", () => {
    expect(usageReport("codex", { rateLimits: { primary: null } }).groups).toEqual([]);
  });

  it("keeps Claude limits, recommendations and timeframe shares out of account data", () => {
    const report = usageReport("claude", {
      subscription_type: "test plan",
      rate_limits: { five_hour: { utilization: 11, resets_at: "2026-12-12T03:09:00Z" }, seven_day: { utilization: 100 } },
      behaviors: {
        day: { recommendations: [{ title: "Compact", detail: "run /compact", pct: 14 }], skills: [{ name: "/design", pct: 12 }] },
        week: { plugins: [{ name: "design", pct: 5 }] },
      },
    });
    expect(report.groups[0].windows).toMatchObject([{ percent: 11, reset: new Date("2026-12-12T03:09:00Z") }, { percent: 100 }]);
    expect(report.breakdown?.day).toMatchObject({ recommendations: [{ name: "Compact", percent: 14 }], skills: [{ name: "/design", percent: 12 }] });
    expect(report.breakdown?.week?.plugins).toMatchObject([{ name: "design", percent: 5 }]);
    expect(JSON.stringify(report)).not.toContain("test plan");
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

test("groups selected models separately without inventing missing measurements", () => {
  const turn = { ts: 1, provider: "codex", ok: true } as const;
  const rows = usageByModel([turn, { ...turn, model: "a", tokens: 9, costUsd: 0 }, { ...turn, model: "a", ok: false }, { ...turn, provider: "claude", model: "a" }]);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ count: 2, reported: 1, tokens: 9, failed: 1, cost: 0 });
  expect(rows[1].cost).toBeUndefined();
  expect(rows[1].reported).toBe(0);
});
