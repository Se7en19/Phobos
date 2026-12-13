// Historial de turnos terminados, para la gráfica de uso. Solo se guardan 30 días.
import { t } from "@/state/i18n";
import { useSyncExternalStore } from "react";
import type { ProviderId } from "../ipc";

function codexQuotas(value: unknown): UsageGroup[] {
  const result = value as { rateLimits?: Quota; rateLimitsByLimitId?: Record<string, Quota> } | null;
  const buckets = Object.entries(result?.rateLimitsByLimitId ?? {});
  if (!buckets.length && result?.rateLimits) buckets.push(["Codex", result.rateLimits]);
  return buckets.flatMap(([id, quota]) => {
    if (!quota) return [];
    const windows = [quota.primary, quota.secondary].flatMap((window) => {
      const label = window?.windowDurationMins === 300 ? t("Session (5 hours)")
        : window?.windowDurationMins === 10_080 ? t("Weekly (7 days)")
        : window?.windowDurationMins ? t("{0} minute window", window.windowDurationMins) : t("Usage window");
      return meter(label, window?.usedPercent, window?.resetsAt);
    });
    return windows.length ? [{ name: quota.limitName || quota.normalModelSlug || id, windows }] : [];
  });
}

type Quota = { limitName?: string | null; normalModelSlug?: string | null; primary?: QuotaWindow | null; secondary?: QuotaWindow | null };
type QuotaWindow = { usedPercent: number; windowDurationMins?: number | null; resetsAt?: number | null };
type UsageGroup = { name: string; windows: { label: string; percent: number; reset?: Date }[] };
type UsageRow = { name: string; detail?: string; percent: number };
type UsagePeriod = "day" | "week";
type UsageBreakdown = { recommendations: UsageRow[]; skills: UsageRow[]; plugins: UsageRow[] };
type ClaudeWindow = { utilization?: number; resets_at?: string | number; display_name?: string };
type ClaudeBreakdown = Record<string, { name?: string; title?: string; detail?: string; pct?: number }[] | undefined>;
type ClaudeUsage = {
  rate_limits?: { five_hour?: ClaudeWindow; seven_day?: ClaudeWindow; model_scoped?: ClaudeWindow[] } | null;
  behaviors?: Partial<Record<UsagePeriod, ClaudeBreakdown | null>>;
};

function meter(label: string, used: unknown, resetsAt: unknown): UsageGroup["windows"] {
  if (typeof used !== "number" || !Number.isFinite(used)) return [];
  const reset = typeof resetsAt === "number" ? new Date(resetsAt * 1000) : typeof resetsAt === "string" ? new Date(resetsAt) : undefined;
  return [{ label, percent: Math.max(0, Math.min(100, used)), reset: reset && Number.isFinite(+reset) ? reset : undefined }];
}

export function usageReport(provider: ProviderId, value: unknown): { groups: UsageGroup[]; breakdown?: Partial<Record<UsagePeriod, UsageBreakdown>> } {
  if (provider === "codex") return { groups: codexQuotas(value) };
  if (provider !== "claude") return { groups: [] };
  const { rate_limits, behaviors } = (value ?? {}) as ClaudeUsage;
  const windows = [
    ...meter(t("Session (5 hours)"), rate_limits?.five_hour?.utilization, rate_limits?.five_hour?.resets_at),
    ...meter(t("Weekly (7 days)"), rate_limits?.seven_day?.utilization, rate_limits?.seven_day?.resets_at),
    ...(Array.isArray(rate_limits?.model_scoped) ? rate_limits.model_scoped.flatMap((window) =>
      meter(t("Weekly · {0}", window?.display_name || t("Model")), window?.utilization, window?.resets_at)) : []),
  ];
  const breakdown: Partial<Record<UsagePeriod, UsageBreakdown>> = {};
  for (const period of ["day", "week"] as const) {
    const data = behaviors?.[period];
    if (!data) continue;
    const rows = (key: keyof UsageBreakdown): UsageRow[] => {
      const input = data[key];
      if (!Array.isArray(input)) return [];
      return input.flatMap((row) => {
        const name = row?.title ?? row?.name;
        return typeof name === "string" && typeof row?.pct === "number" && Number.isFinite(row.pct)
          ? [{ name, detail: typeof row.detail === "string" ? row.detail : undefined, percent: row.pct }] : [];
      });
    };
    breakdown[period] = { recommendations: rows("recommendations"), skills: rows("skills"), plugins: rows("plugins") };
  }
  return { groups: windows.length ? [{ name: "Claude Code", windows }] : [], breakdown };
}

export type Turn = { ts: number; provider: ProviderId; model?: string; tokens?: number; ok: boolean; costUsd?: number; durationMs?: number };
export function usageByModel(turns: Turn[]) {
  const rows = new Map<string, { id: ProviderId; model?: string; count: number; failed: number; ms: number; cost?: number; tokens: number; reported: number }>();
  for (const turn of turns) {
    const model = typeof turn.model === "string" ? turn.model.trim() || undefined : undefined;
    const key = turn.provider + ":" + (model ?? "");
    const row = rows.get(key) ?? { id: turn.provider, model, count: 0, failed: 0, ms: 0, tokens: 0, reported: 0, cost: undefined };
    row.count++;
    if (!turn.ok) row.failed++;
    row.ms += turn.durationMs ?? 0;
    if (typeof turn.costUsd === "number") row.cost = (row.cost ?? 0) + turn.costUsd;
    if (typeof turn.tokens === "number" && Number.isSafeInteger(turn.tokens) && turn.tokens >= 0) {
      row.tokens += turn.tokens;
      row.reported++;
    }
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count);
}

const KEY = "phobos.usage";
const DAY = 86_400_000;
const listeners = new Set<() => void>();
let turns: Turn[] = read();

function read(): Turn[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((t) => t && typeof t.ts === "number" && typeof t.provider === "string") : [];
  } catch { return []; }
}
function commit(next: Turn[]) {
  turns = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sin persistencia */ }
  listeners.forEach((l) => l());
}

export const recordTurn = (turn: Turn) => commit([...turns, turn].filter((t) => t.ts > Date.now() - 30 * DAY));
export const clearUsage = () => commit([]);
export const useUsage = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => turns);

/** Turnos por día de los últimos 7 días (el último elemento es hoy), por proveedor. */
export function lastWeek(all: Turn[], now = Date.now()) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => start.getTime() - (6 - i) * DAY);
  return days.map((day) => {
    const counts: Partial<Record<ProviderId, number>> = {};
    for (const t of all) if (t.ts >= day && t.ts < day + DAY) counts[t.provider] = (counts[t.provider] ?? 0) + 1;
    return { day, counts };
  });
}
