import { useEffect, useId, useRef, useState } from "react";
import { providerNames, providerUsage, type ProviderId } from "../ipc";
import { usageReport } from "../state/usage";
import { Icon } from "../ui/Icon";

export function UsageDialog({ provider, onClose }: { provider: ProviderId; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [period, setPeriod] = useState<"day" | "week">("day");
  const [result, setResult] = useState<{ report: ReturnType<typeof usageReport> } | { error: string }>();

  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    void providerUsage(provider).then(
      (value) => { if (active) setResult({ report: usageReport(provider, value) }); },
      (error) => { if (active) setResult({ error: String(error) }); },
    );
    return () => { active = false; };
  }, [provider]);

  const report = result && "report" in result ? result.report : undefined;
  const breakdown = report?.breakdown?.[period];
  return (
    <dialog ref={ref} className="dialog usage-dialog" aria-labelledby={title} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <header className="dialog-head">
        <strong id={title}>{providerNames[provider]} usage</strong>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Close usage" autoFocus
          onClick={() => ref.current?.close()}><Icon name="x" size={16} /></button>
      </header>
      <div className="dialog-body usage-dialog-body">
        {!result && <p role="status">Loading usage…</p>}
        {result && "error" in result && <p role="alert">{result.error}</p>}
        {report && (
          <>
            {!report.groups.length && <p>Usage limits are unavailable for this session.</p>}
            {report.groups.map((group) => (
              <section key={group.name} className="usage-meters">
                {report.groups.length > 1 && <h3>{group.name}</h3>}
                {group.windows.map(({ label, percent, reset }, i) => (
                  <div key={i}>
                    <div className="usage-row"><span>{label}</span><span>{percent}%</span></div>
                    <div className="bar-track" role="progressbar" aria-label={label} aria-valuenow={percent}>
                      <div className="usage-meter-fill" data-at-limit={percent >= 100 || undefined} style={{ width: `${percent}%` }} />
                    </div>
                    {reset && <small>Resets {reset.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</small>}
                  </div>
                ))}
              </section>
            ))}
            {report.breakdown && Object.keys(report.breakdown).length > 0 && (
              <section className="usage-breakdown">
                <h3>What’s contributing to your usage?</h3>
                <div className="segmented" role="group" aria-label="Usage breakdown period">
                  <button type="button" className="segmented-item" aria-pressed={period === "day"} onClick={() => setPeriod("day")}>Day</button>
                  <button type="button" className="segmented-item" aria-pressed={period === "week"} onClick={() => setPeriod("week")}>Week</button>
                </div>
                <small>Estimated from sessions on this machine. Shares can overlap.</small>
                {(!breakdown || !Object.values(breakdown).some((rows) => rows.length > 0)) && <p>No breakdown for this period.</p>}
                {breakdown?.recommendations.map(({ name, detail, percent }, i) => (
                  <div className="usage-row" key={i}><span><strong>{name}</strong>{detail && <small> · {detail}</small>}</span><span>{percent}%</span></div>
                ))}
                {(["skills", "plugins"] as const).map((kind) => !!breakdown?.[kind].length && (
                  <div className="usage-meters" key={kind}>
                    <h4 className="usage-row"><span>{kind === "skills" ? "Skills" : "Plugins"}</span><span>% of usage</span></h4>
                    {breakdown[kind].map(({ name, percent }, i) => <div key={i} className="usage-row"><span>{name}</span><span>{percent}%</span></div>)}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
