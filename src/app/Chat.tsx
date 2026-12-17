import { locale, t, translateError } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { usePrefs } from "../state/prefs";
import { Composer, type Agent, type AccessModes } from "./Composer";
import { greet } from "../state/greeting";
import { Mark } from "../ui/Mark";
import { providerColor, providerNames, type AgentAccess, type ProviderStatus } from "../ipc";
import { timeAgo, tildePath, type Project } from "../state/projects";
import { timeline, userMsg, type Msg, type Tool } from "../state/chat";
import { CopyFlight } from "@/components/ui/copy-flight";
import StreamingMessage from "@/components/ui/streaming-message";
import { UserMessage } from "./Attachments";
import { copyText, openContextMenu, withSelection } from "../ui/ContextMenu";
import { toast } from "../ui/toast";

export function NoProject({ recent, user, open, openRecent, title = t("No project open") }: { recent: Project[]; user: string; open: () => void; openRecent: (p: Project) => void; title?: string }) {
  return (
    <main className="scroll-area" style={{ padding: "48px 24px", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ maxWidth: 520, width: "100%", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="empty-state">
          <div className="empty-state-icon"><Icon name="folder-open" /></div>
          <div>
            <h1 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>{title}</h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t("Open a local repository to assign tasks and run coding agents.")}</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={open}>{t("Open a project")}</button>
        </div>
        {recent.length > 0 && (
          <section className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>{t("Recent projects")}</div>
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

const fmtSecs = (ms?: number) => (ms === undefined ? "" : t("{0}s", (ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })));

function ToolRow({ tool, running }: { tool: Tool; running: boolean }) {
  if (tool.thought) return (
    <details className="tool-thought">
      <summary>{t("Thinking")}<Icon name="chevron-right" size={14} /></summary>
      <p>{tool.summary}</p>
    </details>
  );
  // La salida solo se enseña de comandos; de las demás herramientas, solo si fallan.
  const output = tool.command || tool.failed ? tool.output : undefined;
  return (
    <div className="tool" data-state={tool.failed ? "failed" : running ? "running" : "done"}
      onContextMenu={(e) => openContextMenu(e, withSelection([
        ...(tool.command ? [{ label: t("Copy command"), onSelect: () => copyText(tool.command!) }] : []),
        ...(output ? [{ label: t("Copy output"), onSelect: () => copyText(output) }] : []),
        { label: t("Copy summary"), onSelect: () => copyText(tool.summary) },
      ]))}>
      <div className="tool-head">
        <b>{tool.name}</b><span title={tool.summary}>{tool.summary}</span>
        {tool.command && tool.output === "" && <small>{t("No output")}</small>}
      </div>
      {(tool.command || output) && (
        <pre className="tool-io" tabIndex={0}>
          {tool.command && <code><span aria-hidden="true">$ </span>{tool.command}</code>}
          {output && <samp>{output}</samp>}
        </pre>
      )}
    </div>
  );
}

function Working() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="working">
      <span className="working-orbit" aria-hidden="true"><i /></span>
      <span role="status">{t("Working…")}</span>
      {seconds > 0 && <span className="tabular-nums" aria-hidden="true">{t("{0}s", seconds)}</span>}
    </div>
  );
}

function Assistant({ m, access, onRetry }: { access: AgentAccess; m: Extract<Msg, { role: "assistant" }>; onRetry?: () => void }) {
  const { timeFormat } = usePrefs();
  const streaming = m.status === "streaming";
  const parts = timeline(m);
  const turn = useRef<HTMLDivElement>(null);
  const answer = parts.flatMap((part) => ("text" in part ? [part.text.trim()] : [])).join("\n\n");
  return (
    <div className="turn" ref={turn} onContextMenu={(e) => openContextMenu(e, withSelection([
      { label: t("Copy response"), disabled: !answer, onSelect: () => copyText(answer) },
      ...(onRetry && !streaming ? [{ label: t("Retry"), onSelect: onRetry }] : []),
    ]))}>
      {parts.map((part, i) => "text" in part
        ? <StreamingMessage key={i} content={part.text} reviewDiff={access !== "auto" && m.status === "done" && !m.local} streaming={streaming && i === parts.length - 1} />
        : <ToolRow key={i} tool={part.tool} running={streaming && part.tool.output === undefined && (!!part.tool.id || i === parts.length - 1)} />)}
      {streaming && <Working />}
      {m.status === "error" && (
        <div className="banner banner-error" role="alert">
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <span style={{ flexShrink: 0, marginTop: 2 }}><Icon name="alert-circle" /></span>
            <div>
              <div style={{ fontWeight: 500 }}>{t("Turn failed")}</div>
              <div style={{ fontSize: 12, marginTop: 2, overflowWrap: "anywhere" }}>{m.error && translateError(m.error)}</div>
            </div>
          </div>
          {onRetry && <button type="button" className="btn btn-primary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={onRetry}>{t("Retry")}</button>}
        </div>
      )}
      {!streaming && !m.split && (
        <footer className="turn-foot">
          <span className="turn-meta">
            {m.local === "git" ? "Phobos Git" : <><span className="dot-6" style={{ background: providerColor(m.provider) }} /><span>{providerNames[m.provider]}</span>{m.model && <span className="turn-model" title={m.model}>{m.model}</span>}</>}
            {m.durationMs !== undefined && <span className="tabular-nums">{fmtSecs(m.durationMs)}</span>}
          </span>
          {m.ts !== undefined && <time className="tabular-nums" dateTime={new Date(m.ts).toISOString()}>{new Date(m.ts).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", hour12: timeFormat === "system" ? undefined : timeFormat === "12h" })}</time>}
          {answer && <CopyFlight size="xs" label={false} value={answer} from={turn} aria-label={t("Copy response")} />}
        </footer>
      )}
    </div>
  );
}

function Conversation({ agent, access }: { agent: Agent; access: AccessModes }) {
  const end = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLElement>(null);
  const copied = useRef("");
  // Al terminar de seleccionar texto del chat (ratón o Shift+flechas) se copia solo y se avisa con las líneas.
  function copySelection() {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? "";
    if (!text || !area.current || !sel?.anchorNode || !area.current.contains(sel.anchorNode) || text === copied.current) return;
    copied.current = text;
    const lines = text.split(/\r?\n/).length;
    navigator.clipboard.writeText(text).then(() => toast(lines === 1 ? t("1 line copied!") : t("{0} lines copied!", lines), "ok", "copy"), () => toast(t("Could not copy"), "error"));
  }
  // Seleccionar otra cosa (o nada) rearma la copia para poder volver a copiar el mismo texto.
  useEffect(() => {
    const rearm = () => { if (!window.getSelection()?.toString().trim()) copied.current = ""; };
    document.addEventListener("selectionchange", rearm);
    return () => document.removeEventListener("selectionchange", rearm);
  }, []);
  const n = agent.chat.messages.length;
  const last = agent.chat.messages[n - 1];
  const progress = last?.role === "assistant" ? `${last.text.length}:${last.tools.length}:${last.tools.filter((tool) => tool.output !== undefined).length}` : "";
  const pending = agent.chat.steers?.length;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [n, progress, pending]);
  return (
    <main ref={area} className="scroll-area" style={{ padding: 24 }} onMouseUp={() => setTimeout(copySelection)} onKeyUp={(e) => { if (e.shiftKey) copySelection(); }}>
      <div className="chat-col" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {agent.chat.messages.map((m, i) =>
          m.role === "user" ? (
            <UserMessage key={i} message={m} />
          ) : (
            <Assistant key={i} m={m} access={access[m.provider]} onRetry={i === n - 1 && !m.local ? () => agent.retry(access[m.provider]) : undefined} />
          ),
        )}
        {agent.chat.steers?.map((steer) => (
          <div key={steer.id} className="pending-steer">
            <UserMessage message={userMsg(steer.request) as Extract<Msg, { role: "user" }>} />
            <small>{t("Sent. Claude reads it at its next step.")}</small>
          </div>
        ))}
        <div ref={end} />
      </div>
    </main>
  );
}

export function Chat(p: { project: Project | null; recent: Project[]; user: string; providers: ProviderStatus[] | null; agent: Agent; open: () => void; openRecent: (p: Project) => void; openSettings: (page: string) => void; access: AccessModes; setAccess: (provider: keyof AccessModes, value: AgentAccess) => void }) {
  const prefs = usePrefs();
  // Una frase por chat nuevo: se elige al montar el estado vacío y no cambia mientras se escribe.
  const [seed, setSeed] = useState(Math.random);
  const empty = p.agent.chat.messages.length === 0;
  const wasEmpty = useRef(empty);
  useEffect(() => { if (empty && !wasEmpty.current) setSeed(Math.random()); wasEmpty.current = empty; }, [empty]);
  if (!p.project) return <NoProject recent={p.recent} user={p.user} open={p.open} openRecent={p.openRecent} />;
  const composer = <Composer project={p.project} recent={p.recent} user={p.user} openProject={p.openRecent} pickFolder={p.open} providers={p.providers} agent={p.agent} access={p.access} setAccess={p.setAccess} openSettings={p.openSettings} />;
  if (!empty) return (<><Conversation agent={p.agent} access={p.access} />{composer}</>);
  // Chat nuevo: la barra queda en el centro y el saludo sobre ella.
  return (
    <main className="scroll-area chat-hero">
      <div className="chat-hero-top">
        <div className="chat-hero-mark"><Mark size={40} /></div>
        <h1>{greet(prefs.profileName.trim() || p.user, undefined, () => seed, p.project.name)}</h1>
      </div>
      {composer}
      <div className="chat-hero-bottom" />
    </main>
  );
}
