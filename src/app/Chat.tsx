import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { usePrefs } from "../state/prefs";
import { Composer, type Agent, type EditModes } from "./Composer";
import { greet } from "../state/greeting";
import { Mark } from "../ui/Mark";
import { providerColor, providerNames, type ProviderStatus } from "../ipc";
import { timeAgo, tildePath, type Project } from "../state/projects";
import type { Msg } from "../state/chat";
import AIReasoning from "../components/ui/kokonut-ai-reasoning";
import { MessageText } from "./MessageText";
import { Attachment, PastedText } from "./Attachments";

export function NoProject({ recent, user, open, openRecent, title = "No project open" }: { recent: Project[]; user: string; open: () => void; openRecent: (p: Project) => void; title?: string }) {
  return (
    <main className="scroll-area" style={{ padding: "48px 24px", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ maxWidth: 520, width: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="empty-state">
          <div className="empty-state-icon"><Icon name="folder-open" /></div>
          <div>
            <h1 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>{title}</h1>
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

const fmtSecs = (ms?: number) => (ms === undefined ? "" : `${(ms / 1000).toFixed(1)}s`);

function Assistant({ m, onRetry }: { m: Extract<Msg, { role: "assistant" }>; onRetry?: () => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(m.provider) }} /><span>{providerNames[m.provider]}</span></span>
        </div>
        {m.durationMs !== undefined && <span className="tabular-nums" style={{ fontSize: 12, color: "var(--text-muted)" }}>{fmtSecs(m.durationMs)}</span>}
      </div>
      {(m.status === "streaming" || m.tools.length > 0) && <AIReasoning activity className="max-w-none" steps={m.tools.map((tool, i) => ({ id: String(i), kind: tool.thought ? "thought" : "tool", text: tool.thought ? tool.summary : `${tool.name}${tool.summary ? `: ${tool.summary}` : ""}` }))} streaming={m.status === "streaming"} seconds={m.durationMs === undefined ? undefined : m.durationMs / 1000} />}
      {m.text && <MessageText text={m.text} />}
      {m.status === "error" && (
        <div className="banner banner-error" role="alert">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <span style={{ flexShrink: 0, marginTop: 2 }}><Icon name="alert-circle" /></span>
            <div>
              <div style={{ fontWeight: 500 }}>Turn failed</div>
              <div style={{ fontSize: 12, marginTop: 2, overflowWrap: "anywhere" }}>{m.error}</div>
            </div>
          </div>
          {onRetry && <button type="button" className="btn btn-primary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={onRetry}>Retry</button>}
        </div>
      )}
    </div>
  );
}

function Conversation({ agent, autoEdit }: { agent: Agent; autoEdit: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const n = agent.chat.messages.length;
  const lastLen = (agent.chat.messages[n - 1] as { text?: string } | undefined)?.text?.length;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [n, lastLen]);
  return (
    <main className="scroll-area" style={{ padding: 24 }}>
      <div className="chat-col" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {agent.chat.messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} style={{ display: "flex", justifyContent: "flex-end" }}>
              <div className="card user-msg">
                {(m.images || m.files) && (
                  <ul className="msg-attachments" aria-label="Attachments">
                    {m.images?.map((path, n) => <li key={path}><Attachment path={path} image={n + 1} /></li>)}
                    {m.files?.map((path) => <li key={path}><Attachment path={path} /></li>)}
                  </ul>
                )}
                {m.text && <div className="msg-text"><PastedText text={m.text} pasted={m.pasted} /></div>}
              </div>
            </div>
          ) : (
            <Assistant key={i} m={m} onRetry={i === n - 1 ? () => agent.retry(autoEdit) : undefined} />
          ),
        )}
        <div ref={end} />
      </div>
    </main>
  );
}

export function Chat(p: { project: Project | null; recent: Project[]; user: string; branch: string | null; refreshBranch: () => void; providers: ProviderStatus[] | null; agent: Agent; open: () => void; openRecent: (p: Project) => void; openSettings: (page: string) => void }) {
  const [autoEdit, setAutoEdit] = useState<EditModes>({ claude: false, codex: true });
  const prefs = usePrefs();
  // Una frase por chat nuevo: se elige al montar el estado vacío y no cambia mientras se escribe.
  const [phrase, setPhrase] = useState(() => greet(prefs.profileName.trim() || p.user, undefined, undefined, p.project?.name));
  const empty = p.agent.chat.messages.length === 0;
  const wasEmpty = useRef(empty);
  useEffect(() => { if (empty && !wasEmpty.current) setPhrase(greet(prefs.profileName.trim() || p.user, undefined, undefined, p.project?.name)); wasEmpty.current = empty; }, [empty, prefs.profileName, p.user, p.project?.name]);
  if (!p.project) return <NoProject recent={p.recent} user={p.user} open={p.open} openRecent={p.openRecent} />;
  const composer = <Composer project={p.project} recent={p.recent} user={p.user} branch={p.branch} refreshBranch={p.refreshBranch} openProject={p.openRecent} pickFolder={p.open} providers={p.providers} agent={p.agent} autoEdit={autoEdit} openSettings={p.openSettings}
    setAutoEdit={(provider, enabled) => setAutoEdit((modes) => ({ ...modes, [provider]: enabled }))} />;
  const lastProvider = p.agent.chat.lastTurn?.provider;
  const retryAutoEdit = lastProvider === "codex" ? autoEdit.codex : lastProvider === "claude" && autoEdit.claude;
  if (!empty) return (<><Conversation agent={p.agent} autoEdit={retryAutoEdit} />{composer}</>);
  // Chat nuevo: la barra queda en el centro y el saludo sobre ella.
  return (
    <main className="scroll-area chat-hero">
      <div className="chat-hero-top">
        <div className="chat-hero-mark"><Mark size={40} /></div>
        <h1>{phrase}</h1>
      </div>
      {composer}
      <div className="chat-hero-bottom" />
    </main>
  );
}
