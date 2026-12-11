import { Icon } from "../ui/Icon";
import { Mark } from "../ui/Mark";
import { providerColor, isReady, type ProviderStatus } from "../ipc";
import { timeAgo, tildePath, type Project } from "../state/projects";

const SOON = "Sending tasks arrives in phase 3";

function NoProject({ recent, user, open, openRecent }: { recent: Project[]; user: string; open: () => void; openRecent: (p: Project) => void }) {
  return (
    <main className="scroll-area" style={{ padding: "48px 24px", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ maxWidth: 520, width: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="empty-state">
          <div className="empty-state-icon"><Icon name="folder-open" /></div>
          <div>
            <h1 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>No project open</h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>Open a local repository to assign tasks and run coding agents.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={open}>Open a project</button>
        </div>
        {recent.length > 0 && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>Recent projects</div>
            {recent.map((p) => (
              <a key={p.path} href="#" className="recent-row" onClick={(e) => { e.preventDefault(); openRecent(p); }}>
                <div>
                  <div style={{ fontWeight: 500 }}>{p.name}</div>
                  <div className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>{tildePath(p.path, user)}</div>
                </div>
                <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>{timeAgo(p.openedAt)}</span>
              </a>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}

function Composer({ project, providers }: { project: Project; providers: ProviderStatus[] | null }) {
  const ready = providers?.filter(isReady) ?? [];
  const lead = ready.find((p) => p.id === "claude") ?? ready[0];
  return (
    <section aria-label="Task composer" style={{ padding: "0 24px 24px", flexShrink: 0 }}>
      <div className="chat-col composer">
        <div className="composer-env">
          <span>Workspace <span className="font-mono" style={{ color: "var(--text-primary)", marginLeft: 6 }}>{project.name}</span></span>
          <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
            {providers ? `${ready.length} provider${ready.length === 1 ? "" : "s"} ready` : "Checking providers…"}
          </span>
        </div>
        <div className="composer-body">
          <label htmlFor="composer" className="sr-only">Ask anything or assign a task</label>
          <textarea id="composer" rows={2} placeholder="Ask anything or assign a task…" />
        </div>
        <div className="composer-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button type="button" aria-label="Attach" className="btn btn-secondary btn-icon" disabled title={SOON}><Icon name="plus" /></button>
            <button type="button" className="btn btn-secondary" disabled title={SOON}>Ask for approval</button>
            {lead && (
              <button type="button" className="btn btn-secondary" disabled title={SOON}>
                <span className="dot-6" style={{ background: providerColor(lead.id) }} />
                <span>{lead.name}</span>
              </button>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" aria-label="Voice input" className="btn btn-ghost btn-icon" disabled title={SOON}><Icon name="mic" /></button>
            <button type="button" aria-label="Send task" className="btn btn-primary btn-icon" style={{ borderRadius: 9999 }} disabled title={SOON}><Icon name="arrow-up" /></button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Chat(p: { project: Project | null; recent: Project[]; user: string; providers: ProviderStatus[] | null; open: () => void; openRecent: (p: Project) => void }) {
  if (!p.project) return <NoProject recent={p.recent} user={p.user} open={p.open} openRecent={p.openRecent} />;
  return (
    <>
      <main className="scroll-area" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Mark size={28} />
          </div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: "36px", letterSpacing: "-0.02em" }}>What should we build?</h1>
        </div>
      </main>
      <Composer project={p.project} providers={p.providers} />
    </>
  );
}
