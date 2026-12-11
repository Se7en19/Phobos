import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import { usePrefs } from "../state/prefs";
import { TrustDialog } from "./TrustDialog";
import { Mark } from "../ui/Mark";
import { providerColor, providerNames, isReady, type ProjectConfig, type ProviderId, type ProviderStatus } from "../ipc";
import { timeAgo, tildePath, type Project } from "../state/projects";
import type { ChatState, Msg, TurnRequest } from "../state/chat";

const chatProviders: ProviderId[] = ["claude", "codex", "opencode", "command"];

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

type Agent = { chat: ChatState; trust: "yes" | "no" | "changed"; hasSharedConfig: boolean; skills: string[]; onTrust: (config: ProjectConfig) => void; send: (request: TurnRequest, autoEdit: boolean) => void; stop: () => void; retry: (autoEdit: boolean) => void };

const fmtSecs = (ms?: number) => (ms === undefined ? "" : `${(ms / 1000).toFixed(1)}s`);

function Assistant({ m, onRetry }: { m: Extract<Msg, { role: "assistant" }>; onRetry?: () => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(m.provider) }} /><span>{providerNames[m.provider]}</span></span>
          {m.status === "streaming" && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)" }}>
              <svg className="spinner" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="6" stroke="var(--border)" strokeWidth="1.5" />
                <path d="M 8 2 A 6 6 0 0 1 14 8" stroke="var(--accent)" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              {m.text ? "Streaming response" : "Thinking"}
            </span>
          )}
        </div>
        {m.durationMs !== undefined && <span className="tabular-nums" style={{ fontSize: 12, color: "var(--text-muted)" }}>{fmtSecs(m.durationMs)}</span>}
      </div>
      {m.tools.map((t, i) => (
        <div key={i} className="font-mono" style={{ fontSize: 12, color: "var(--text-secondary)", display: "flex", gap: 8, minWidth: 0 }}>
          <Icon name="terminal" />
          <span style={{ color: "var(--text-primary)" }}>{t.name}</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.summary}</span>
        </div>
      ))}
      {m.text && <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</p>}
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
              <div className="card" style={{ maxWidth: 580, padding: "12px 16px", background: "var(--surface-high)", borderColor: "var(--border-strong)" }}>
                <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</p>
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

function ModelChip({ provider, providers, model, effort, disabled, setProvider, setModel }: {
  provider: ProviderId; providers: ProviderStatus[] | null; model: string; effort?: string; disabled: boolean; setProvider: (id: ProviderId) => void; setModel: (m: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const place = () => {
    const r = button.current!.getBoundingClientRect();
    pop.current!.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 288))}px`;
    pop.current!.style.bottom = `${innerHeight - r.top + 8}px`;
  };
  return (
    <>
      <button ref={button} type="button" className="btn btn-secondary" disabled={disabled} popoverTarget="model-pop" aria-label="Provider and model">
        <span className="dot-6" style={{ background: providerColor(provider) }} />
        <span>{providerNames[provider]}</span>
        {model && <span className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>{model}</span>}
        {effort && <span style={{ fontSize: 12, color: "var(--on-accent-subtle)" }}>{effort[0].toUpperCase() + effort.slice(1)}</span>}
      </button>
      <div ref={pop} id="model-pop" popover="auto" className="model-pop" onBeforeToggle={(e) => { if (e.newState === "open") place(); }}>
        <label className="field"><span>Provider</span>
          <select className="select" value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
            {chatProviders.map((id) => <option key={id} value={id}>{providerNames[id]}{providers && !providers.some((p) => p.id === id && isReady(p)) ? " (unavailable)" : ""}</option>)}
          </select>
        </label>
        <label className="field"><span>Model</span>
          <input className="input font-mono" type="text" placeholder="CLI default" value={model} maxLength={200} onChange={(e) => setModel(e.target.value)} />
        </label>
      </div>
    </>
  );
}

function Composer({ project, providers, agent, autoEdit, setAutoEdit }: { project: Project; providers: ProviderStatus[] | null; agent: Agent; autoEdit: boolean; setAutoEdit: (v: boolean) => void }) {
  const [text, setText] = useState("");
  const [askTrust, setAskTrust] = useState(false);
  const [selected, setSelected] = useState<ProviderId>();
  const [models, setModels] = useState<Partial<Record<ProviderId, string>>>({});
  const [planPath, setPlanPath] = useState("");
  const [skill, setSkill] = useState("");
  const last = agent.chat.lastTurn;
  const prefs = usePrefs();
  const readyId = (id: string) => providers?.some((p) => p.id === id && isReady(p));
  const provider = selected ?? last?.provider ?? chatProviders.find((id) => id === prefs.defaultChat && readyId(id)) ?? chatProviders.find((id) => readyId(id)) ?? "claude";
  const info = providers?.find((p) => p.id === provider);
  const ready = !!info && isReady(info);
  const model = models[provider] ?? (last?.provider === provider ? last.model : undefined) ?? prefs.models[provider]?.model ?? "";
  const claude = provider === "claude";
  const handoff = !!last && last.provider !== provider;
  const streaming = !!agent.chat.turnId;
  const canSend = ready && !streaming && text.trim().length > 0;
  const status = streaming ? "Streaming response…"
    : providers === null ? "Checking providers…"
    : info?.binary && !info.chat_supported ? "Chat requires OpenCode 2.5.1 or a newer 2.x release"
    : ready ? `${providerNames[provider]} ready`
    : `${providerNames[provider]} is not available`;

  // Adjuntar = escribir la ruta del archivo en el mensaje (relativa al proyecto si cae dentro), no se copia nada.
  async function attach() {
    const picked = await openDialog({ multiple: true, title: "Reference files", defaultPath: project.path });
    const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
    const refs = files.map((f) => { const rel = f.startsWith(`${project.path}/`) ? f.slice(project.path.length + 1) : f; return /\s/.test(rel) ? `"${rel}"` : rel; })
      .map((r) => (claude ? `@${r}` : r)).join(" ");
    if (refs) setText((t) => (t && !t.endsWith(" ") ? `${t} ${refs} ` : `${t}${refs} `));
  }

  function submit() {
    if (!canSend) return;
    agent.send({ provider, prompt: text.trim(), model: model.trim() || undefined, effort: prefs.models[provider]?.effort, planPath: handoff ? planPath.trim() || undefined : undefined, skill: agent.trust === "yes" && agent.skills.includes(skill) ? skill : undefined },
      claude && autoEdit && agent.trust === "yes");
    setText("");
    setPlanPath("");
    setSkill("");
  }

  return (
    <section aria-label="Task composer" style={{ padding: "0 24px 24px", flexShrink: 0 }}>
      {(claude || agent.hasSharedConfig) && agent.trust !== "yes" && (
        <div className="chat-col banner" role="status" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 500 }}>{agent.trust === "changed" ? "Project settings changed since you trusted them" : "Review project settings"}</div>
            <div style={{ fontSize: 12, marginTop: 2, color: "var(--text-secondary)" }}>
              Review the project configuration before enabling it.
            </div>
          </div>
          <button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={() => setAskTrust(true)}>Trust project</button>
        </div>
      )}
      {askTrust && <TrustDialog path={project.path} onTrust={agent.onTrust} onClose={() => setAskTrust(false)} />}
      <div className="chat-col composer">
        <div className="composer-env">
          <span>Workspace <span className="font-mono" style={{ color: "var(--text-primary)", marginLeft: 6 }}>{project.name}</span></span>
          <span className="tabular-nums" style={{ color: "var(--text-secondary)" }} aria-live="polite">{status}</span>
        </div>
        <div className="composer-body">
          {handoff && (
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 12, color: "var(--text-secondary)" }}>
              <span>Recent messages will be sent to {providerNames[provider]}.</span>
              <input className="btn btn-secondary" type="text" aria-label="Optional project plan path" placeholder="docs/plans/… (optional)"
                value={planPath} maxLength={1024} onChange={(e) => setPlanPath(e.target.value)} />
            </div>
          )}
          <label htmlFor="composer" className="sr-only">Ask anything or assign a task</label>
          <textarea id="composer" rows={2} placeholder="Ask anything or assign a task…" value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        </div>
        <div className="composer-bar">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button type="button" aria-label="Attach files" title="Reference files in your message" className="btn btn-secondary btn-icon" disabled={streaming} onClick={() => void attach()}><Icon name="plus" /></button>
            {claude ? <button type="button" className="btn btn-secondary" aria-pressed={autoEdit && agent.trust === "yes"} disabled={streaming || agent.trust !== "yes"}
              title={agent.trust !== "yes" ? "Trust the project to allow Auto-edit" : autoEdit ? "Claude edits files without asking" : "Claude asks before editing; in this mode it can only read until a prompt is supported"}
              onClick={() => setAutoEdit(!autoEdit)}>
              {autoEdit && agent.trust === "yes" ? "Auto-edit" : "Ask for approval"}
            </button> : <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{provider === "codex" ? "Read-only sandbox" : "Plan mode"}</span>}
            <ModelChip provider={provider} providers={providers} model={model} effort={prefs.models[provider]?.effort} disabled={streaming}
              setProvider={setSelected} setModel={(value) => setModels((current) => ({ ...current, [provider]: value }))} />
            {agent.trust === "yes" && agent.skills.length > 0 && (
              <select aria-label="Skill for this turn" className="btn btn-secondary" value={agent.skills.includes(skill) ? skill : ""} disabled={streaming} onChange={(e) => setSkill(e.target.value)}>
                <option value="">No skill</option>
                {agent.skills.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            )}
          </div>
          {streaming ? (
            <button type="button" className="btn btn-secondary" aria-label="Stop generation" onClick={agent.stop}>
              <Icon name="square" size={14} /><span>Stop</span>
            </button>
          ) : (
            <button type="button" aria-label="Send task" className="btn btn-primary btn-icon" style={{ borderRadius: 9999 }} disabled={!canSend} onClick={submit}>
              <Icon name="arrow-up" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function Chat(p: { project: Project | null; recent: Project[]; user: string; providers: ProviderStatus[] | null; agent: Agent; open: () => void; openRecent: (p: Project) => void }) {
  const [autoEdit, setAutoEdit] = useState(false);
  if (!p.project) return <NoProject recent={p.recent} user={p.user} open={p.open} openRecent={p.openRecent} />;
  return (
    <>
      {p.agent.chat.messages.length > 0 ? <Conversation agent={p.agent} autoEdit={autoEdit} /> : (
        <main className="scroll-area" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Mark size={28} />
            </div>
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600, lineHeight: "36px", letterSpacing: "-0.02em" }}>What should we build?</h1>
          </div>
        </main>
      )}
      <Composer project={p.project} providers={p.providers} agent={p.agent} autoEdit={autoEdit} setAutoEdit={setAutoEdit} />
    </>
  );
}
