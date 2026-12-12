import { t } from "@/state/i18n";
import { useMemo } from "react";
import { isReady, providerColor, providerNames, type ProviderId, type ProviderStatus } from "../ipc";
import { lastWeek, useUsage } from "../state/usage";
import { usePrefs } from "../state/prefs";

const IDS: ProviderId[] = ["codex", "claude", "opencode", "command"];
const muted = { fontSize: 12, color: "var(--text-muted)" } as const;

export function Agents({ providers, running, openChat, viewLogs, configure }: {
  providers: ProviderStatus[] | null; running: Partial<Record<ProviderId, number>>;
  openChat: (id: ProviderId) => void; viewLogs: () => void; configure: () => void;
}) {
  const turns = useUsage();
  const prefs = usePrefs();
  const week = useMemo(() => lastWeek(turns), [turns]);
  const weekTurns = (id: ProviderId) => week.reduce((n, d) => n + (d.counts[id] ?? 0), 0);
  const total = IDS.reduce((n, id) => n + weekTurns(id), 0);
  const state = (p?: ProviderStatus) => (!p || !isReady(p) ? "offline" : (running[p.id] ?? 0) > 0 ? "running" : "idle");
  const count = (s: string) => IDS.filter((id) => state(providers?.find((p) => p.id === id)) === s).length;
  return (
    <main className="scroll-area" style={{ padding: "28px 32px" }}>
      <div style={{ maxWidth: 820, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", paddingBottom: 16, borderBottom: "1px solid var(--border)", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>{t("Runtime status & usage")}</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>{t("Live agent worker state, active models, and turns run this week.")}</p>
          </div>
          {providers && <div className="tabular-nums" style={{ display: "flex", gap: 12, ...muted }}>
            <span>{t("{0} running", count("running"))}</span><span>{t("{0} idle", count("idle"))}</span><span>{t("{0} offline", count("offline"))}</span>
          </div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {providers === null ? [0, 1, 2, 3].map((i) => <article key={i} className="conn-card" aria-hidden="true"><span className="skeleton" style={{ width: 160, height: 24 }} /><span className="skeleton skeleton-line" style={{ width: "100%" }} /></article>)
            : IDS.map((id) => {
              const p = providers.find((x) => x.id === id);
              const s = state(p);
              const n = weekTurns(id);
              const model = prefs.models[id]?.model;
              return (
                <article key={id} className="conn-card">
                  <div className="conn-top">
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(id) }} /><span>{providerNames[id]}</span></span>
                      <span style={{ fontSize: 12, color: s === "running" ? "var(--text-primary)" : s === "idle" ? "var(--text-secondary)" : "var(--text-muted)" }}>
                        {s === "running" ? t(running[id] === 1 ? "Running {0} task" : "Running {0} tasks", running[id]) : s === "idle" ? t("Idle") : p?.binary ? (p.chat_supported ? t("Not signed in") : t("Unsupported version")) : t("Offline")}
                      </span>
                      {p?.binary && <span className="font-mono" style={muted}>{model || t("CLI default")}</span>}
                      {p?.binary && <span className="font-mono tabular-nums" style={muted}>{t("{0}ms", p.check_ms)}</span>}
                    </div>
                    {s === "offline" ? <button type="button" className="btn btn-secondary" onClick={configure}>{t("Configure in Settings")}</button>
                      : s === "running" ? <button type="button" className="btn btn-secondary" onClick={viewLogs}>{t("View logs")}</button>
                      : <button type="button" className="btn btn-secondary" onClick={() => openChat(id)}>{t("Open chat")}</button>}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div className="tabular-nums" style={{ display: "flex", justifyContent: "space-between", ...muted }}>
                      <span>{t("Turns this week")}</span>
                      <span>{n === 0 ? "—" : t("{0} of {1} ({2}%)", n, total, Math.round((n / total) * 100))}</span>
                    </div>
                    <div className="bar-track">{n > 0 && <div style={{ height: "100%", width: `${(n / total) * 100}%`, background: `var(--provider-${id}-bar)` }} />}</div>
                  </div>
                </article>
              );
            })}
        </div>
      </div>
    </main>
  );
}
