import { t } from "@/state/i18n";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { listFiles, readDocument, saveDocument, type FileEntry } from "../ipc";
import { agentTouched, markSaved, type Workspace } from "../state/editor";
import { canSteer, publishingGit, type ChatState } from "../state/chat";
import { gitPublishRequest } from "../state/git";
import { providerColor, providerNames, type ProviderId } from "../ipc";
import { tildePath, type Project } from "../state/projects";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Mark } from "../ui/Mark";
import { toast } from "../ui/toast";
import { Icon } from "../ui/Icon";
import { ResizablePanel } from "../ui/ResizablePanel";
import { copyText, openContextMenu, type ContextItem } from "../ui/ContextMenu";
import { CodeEditor, type Cursor, type Selection } from "./CodeEditor";
import { FollowUps } from "./FollowUps";
import "../styles/editor.css";

const Terminal = lazy(() => import("./Terminal"));
const MOD = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";
const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// Two-letter file badge instead of a generic icon: the hue says the kind of file at a glance.
const KINDS: Record<string, string> = {
  ts: "code", tsx: "code", js: "code", jsx: "code", mjs: "code", rs: "native", go: "native", py: "native", c: "native", cpp: "native", java: "native",
  css: "style", html: "style", scss: "style", svg: "style", json: "data", yaml: "data", yml: "data", toml: "data", lock: "data",
  md: "doc", txt: "doc", sh: "shell", fish: "shell", zsh: "shell",
};
function FileBadge({ name }: { name: string }) {
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return <i className="file-badge" data-kind={KINDS[ext] ?? "other"} aria-hidden="true">{(ext || "·").slice(0, 4)}</i>;
}
// A moon in orbit marks what the agent changed in this chat.
const Moon = ({ label }: { label: string }) => <i className="agent-moon" role="img" aria-label={label} title={label} />;

type TreeProps = { project: string; active: string | null; refresh: number; open: (path: string) => void; touched: Set<string>; menu: (e: React.MouseEvent, path: string, directory: boolean, extra?: ContextItem[]) => void };

function Folder({ entry, path, level, ...tree }: TreeProps & { entry: FileEntry; path: string; level: number }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" className="editor-tree-row" style={{ paddingInlineStart: 8 + level * 12 }} aria-expanded={open} onClick={() => setOpen(!open)}
        onContextMenu={(e) => tree.menu(e, path, true, [{ label: open ? t("Collapse folder") : t("Expand folder"), onSelect: () => setOpen(!open) }])}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} /><span>{entry.name}</span>
        {!open && [...tree.touched].some((file) => file.startsWith(`${path}/`)) && <Moon label={t("Changed by the agent")} />}
      </button>
      {open && <Directory {...tree} directory={path} level={level + 1} />}
    </li>
  );
}

function Directory({ directory, level, ...tree }: TreeProps & { directory: string; level: number }) {
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    listFiles(tree.project, directory).then((result) => {
      if (current) { setEntries(result); setError(""); }
    }, (reason) => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [tree.project, directory, tree.refresh]);
  if (error) return <p className="editor-tree-message" role="alert">{error}</p>;
  if (!entries) return <p className="editor-tree-message" role="status">{t("Loading files…")}</p>;
  if (entries.length === 0) return <p className="editor-tree-message">{t("Empty folder")}</p>;
  return (
    <ul className="editor-tree-list">
      {entries.map((entry) => {
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        return entry.directory ? <Folder key={path} entry={entry} path={path} level={level} {...tree} /> : (
          <li key={path}>
            <button type="button" className="editor-tree-row" style={{ paddingInlineStart: 8 + level * 12 }} aria-current={tree.active === path || undefined} onClick={() => tree.open(path)} onContextMenu={(e) => tree.menu(e, path, false)}>
              <FileBadge name={entry.name} /><span>{entry.name}</span>
              {tree.touched.has(path) && <Moon label={t("Changed by the agent")} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type Quote = { file: string; text: string; from: number; to: number };
export type Panels = { explorer: boolean; terminal: boolean; agent: boolean };

function FileChat({ chat, file, quote, clearQuote, provider, ask, stop, close, removeFollowUp, resumeFollowUps }: { chat: ChatState; file: string | null; quote: Quote | null; clearQuote: () => void; provider: ProviderId; ask: (prompt: string) => void; stop: () => void; close: () => void; removeFollowUp: (id: string) => void; resumeFollowUps: () => void }) {
  const [draft, setDraft] = useState("");
  const busy = !!chat.turnId;
  const text = draft.trim();
  const git = gitPublishRequest(text);
  const local = text === "/usage" || !!git;
  const canSend = !!text && !(busy && git);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (quote) field.current?.focus(); }, [quote]);
  const send = () => {
    if (!canSend) return;
    const header = quote && !local ? `About ${quote.file} (${quote.from === quote.to ? `line ${quote.from}` : `lines ${quote.from}-${quote.to}`}):\n\`\`\`\n${quote.text}\n\`\`\`\n` : file && !local ? `About ${file}:\n` : "";
    ask(header + text);
    setDraft("");
    clearQuote();
  };
  return (
    <ResizablePanel label={t("File agent assistant")} className="agent-panel" edge="left" min={250} max={520}>
      <div className="panel-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <span className="dot-6" style={{ background: providerColor(provider) }} />
          <span style={{ color: "var(--text-primary)" }}>{providerNames[provider]}</span>
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("File chat")}</span>
        </div>
        <button type="button" aria-label={t("Collapse agent panel")} className="btn btn-ghost btn-icon" style={{ width: 26, height: 26 }} onClick={close}><Icon name="x" size={14} /></button>
      </div>
      <div className="scroll-area" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
        {file && !quote && (
          <div style={{ padding: "6px 10px", borderRadius: "var(--radius-control)", background: "var(--surface-low)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span className="font-mono" style={{ fontSize: 12, color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file}</span>
            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{t("Attached")}</span>
          </div>
        )}
        {[...chat.messages.slice(-8), ...(chat.steers ?? []).map((steer) => ({ role: "user" as const, text: steer.request.prompt }))].map((m, i) => m.role === "user" ? (
          <div key={i} style={{ padding: "10px 12px", borderRadius: "var(--radius-card)", background: "var(--surface-high)", border: "1px solid var(--border)", fontSize: 13, lineHeight: "18px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text.replace(/^About [^\n]*:\n/, "")}</div>
        ) : (
          <div key={i} style={{ fontSize: 13, lineHeight: "20px", color: m.status === "error" ? "var(--on-error-subtle)" : "var(--text-secondary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {m.text || (m.status === "streaming" ? t("Thinking…") : m.error)}
          </div>
        ))}
      </div>
      <form style={{ padding: 12, borderTop: "1px solid var(--border)" }} onSubmit={(e) => { e.preventDefault(); send(); }}>
        <FollowUps chat={chat} remove={removeFollowUp} resume={resumeFollowUps} />
        {quote && (
          <div className="quote-chip">
            <Moon label="" />
            <span className="font-mono">{basename(quote.file)}:{quote.from === quote.to ? quote.from : `${quote.from}-${quote.to}`}</span>
            <button type="button" aria-label={t("Remove selection")} onClick={clearQuote}><Icon name="x" size={12} /></button>
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 6px 6px 14px", borderRadius: "var(--radius-card)", background: "var(--surface-low)", border: "1px solid var(--border)" }}>
          <input ref={field} aria-label={t("Ask about this file")} value={draft} onChange={(e) => {
              const value = e.target.value;
              if (value.startsWith("/usage") && !draft.startsWith("/usage")) { ask("/usage"); setDraft(value.slice(6).trimStart()); }
              else setDraft(value);
            }} placeholder={file ? t("Ask about {0}…", basename(file)) : t("Ask about this project…")}
            style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", color: "var(--text-primary)", font: "inherit", fontSize: 13, outline: "none" }} />
          {busy && <button type="button" className="btn btn-secondary btn-icon" aria-label={t("Stop")} disabled={publishingGit(chat)} onClick={stop}><Icon name="square" size={14} /></button>}
          <button type="submit" className="btn btn-primary btn-icon" aria-label={busy && !local && !canSteer(chat, { provider, prompt: text }) ? t("Queue message") : t("Send")} style={{ borderRadius: 9999 }} disabled={!canSend}><Icon name="arrow-up" size={14} /></button>
        </div>
      </form>
    </ResizablePanel>
  );
}

function Welcome({ project, recent, user, openProject, openRecent, openFile, goChat }: {
  project: Project | null; recent: Project[]; user: string; openProject: () => void; openRecent: (p: Project) => void; openFile?: () => void; goChat: () => void;
}) {
  const faded = { fontSize: 12, fontWeight: 500, color: "var(--text-muted)", margin: "0 0 4px" } as const;
  return (
    <div className="scroll-area" style={{ padding: "32px 40px", display: "flex", justifyContent: "center", alignItems: "flex-start", flex: 1, minHeight: 0 }}>
      <div style={{ width: "100%", maxWidth: 820, display: "flex", flexDirection: "column", gap: 32 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <Mark size={36} />
          <div>
            <h1 style={{ margin: 0, fontSize: 24, lineHeight: "30px", fontWeight: 600, letterSpacing: "-0.02em" }}>{t("Phobos Editor")}</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>{t("Lightweight code workspace with integrated multi-agent terminals")}</p>
          </div>
        </div>
        <div className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 32 }}>
          <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={faded}>{t("Start")}</h2>
            {openFile && <button type="button" className="welcome-row" style={{ justifyContent: "flex-start" }} onClick={openFile}><Icon name="file-code" /><span>{t("Open file…")}</span></button>}
            <button type="button" className="welcome-row" style={{ justifyContent: "flex-start" }} onClick={openProject}><Icon name="folder-open" /><span>{t("Open folder…")}</span></button>
          </section>
          <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <h2 style={faded}>{t("Recent")}</h2>
            {recent.length === 0 ? <span style={{ fontSize: 13, color: "var(--text-muted)", padding: "0 10px" }}>{t("No projects yet")}</span> : recent.slice(0, 5).map((p) => (
              <button key={p.path} type="button" className="welcome-row" disabled={p.path === project?.path} onClick={() => openRecent(p)}>
                <span style={{ fontWeight: 500 }}>{p.name}</span>
                <span className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tildePath(p.path, user)}</span>
              </button>
            ))}
          </section>
        </div>
        <section className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, paddingTop: 24, borderTop: "1px solid var(--border)" }}>
          <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Icon name="file-code" /><h3 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Editor window")}</h3></div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t("Open code editor, file explorer, and integrated agent terminal.")}</p>
          </div>
          <button type="button" className="card action-card" style={{ flexDirection: "column", gap: 6 }} onClick={goChat}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Icon name="bot" /><h3 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Agents window")}</h3></div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{t("Switch to multi-provider chat and parallel sub-agent orchestration.")}</p>
          </button>
        </section>
      </div>
    </div>
  );
}

export default function Editor({ project, workspace, update, openProject, recent, user, openRecent, goChat, panels, setPanels, chat, ask, stop, removeFollowUp, resumeFollowUps }: {
  recent: Project[]; user: string; openRecent: (p: Project) => void; goChat: () => void;
  project: Project | null;
  workspace: Workspace;
  update: (change: (workspace: Workspace) => Workspace) => void;
  openProject: () => void;
  panels: Panels;
  setPanels: (change: (panels: Panels) => Panels) => void;
  chat: ChatState;
  ask: (prompt: string) => void;
  stop: () => void;
  removeFollowUp: (id: string) => void;
  resumeFollowUps: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const terminal = panels.terminal;
  const setTerminal = (open: boolean) => setPanels((p) => ({ ...p, terminal: open }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [position, setPosition] = useState<Cursor | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const request = useRef(0);
  const writing = useRef(false);
  const current = workspace.files.find((file) => file.path === workspace.active);

  if (!project) return (
    <div className="editor-workspace">
      <div className="ide-body"><main className="editor-main"><Welcome project={null} recent={recent} user={user} openProject={openProject} openRecent={openRecent} goChat={goChat} /></main></div>
    </div>
  );
  const path = project.path;
  const copyPaths = (file: string): ContextItem[] => [
    { label: t("Copy path"), separator: true, onSelect: () => copyText(`${path}/${file}`) },
    { label: t("Copy relative path"), onSelect: () => copyText(file) },
  ];
  const treeMenu = (e: React.MouseEvent, file: string, directory: boolean, extra: ContextItem[] = []) => openContextMenu(e, [
    ...(directory ? extra : [
      { label: t("Open"), onSelect: () => void openDocument(file) },
      { label: t("Ask Phobos about this file"), onSelect: () => { void openDocument(file); setPanels((p) => ({ ...p, agent: true })); } },
    ]),
    ...copyPaths(file),
    { label: t("Refresh files"), onSelect: () => setRefresh((n) => n + 1) },
  ]);
  const tabMenu = (e: React.MouseEvent, file: string) => openContextMenu(e, [
    { label: t("Close"), onSelect: () => closeDocument(file) },
    { label: t("Close others"), disabled: workspace.files.length < 2, onSelect: () => workspace.files.filter((f) => f.path !== file).forEach((f) => closeDocument(f.path)) },
    { label: t("Close all"), onSelect: () => workspace.files.forEach((f) => closeDocument(f.path)) },
    ...copyPaths(file),
  ]);

  async function openDocument(filePath: string) {
    const id = ++request.current;
    setError("");
    if (workspace.files.some((file) => file.path === filePath)) {
      update((s) => ({ ...s, active: filePath }));
      return;
    }
    try {
      const doc = await readDocument(path, filePath);
      if (request.current !== id) return;
      update((s) => ({ active: filePath, files: [...s.files, { ...doc, path: filePath, saved: doc.text }] }));
    } catch (reason) { if (request.current === id) setError(String(reason)); }
  }

  async function save() {
    if (!current || current.text === current.saved || writing.current) return;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      const revision = await saveDocument(path, current.path, { text: current.text, revision: current.revision });
      update((s) => markSaved(s, current.path, current.text, revision));
      toast(t("Saved"));
    } catch (reason) { setError(String(reason)); }
    finally { writing.current = false; setSaving(false); }
  }

  function closeDocument(filePath: string) {
    const file = workspace.files.find((item) => item.path === filePath);
    if (!file || (file.text !== file.saved && !window.confirm(t("Discard unsaved changes to {0}?", basename(filePath))))) return;
    update((s) => {
      const files = s.files.filter((item) => item.path !== filePath);
      return { files, active: s.active === filePath ? files.at(-1)?.path ?? null : s.active };
    });
  }

  const lastProvider = chat.lastTurn?.provider ?? "claude";
  const touched = agentTouched(chat.messages, path);
  const askAbout = (selection: Selection) => {
    setPanels((p) => ({ ...p, agent: true }));
    if (current && selection.text) setQuote({ file: current.path, text: selection.text.slice(0, 8000), from: selection.from, to: selection.to });
  };
  const crumbs = current ? current.path.split("/") : [];
  return (
    <div className="editor-workspace">
      <div className="ide-body">
        <aside aria-label={t("Activity bar")} className="activity-bar">
          <button type="button" aria-label={t("Explorer")} aria-pressed={panels.explorer} className={`activity-btn${panels.explorer ? " is-active" : ""}`} onClick={() => setPanels((p) => ({ ...p, explorer: !p.explorer }))}><Icon name="folder" /></button>
          <button type="button" aria-label={t("Terminal")} aria-pressed={terminal} className={`activity-btn${terminal ? " is-active" : ""}`} onClick={() => setTerminal(!terminal)}><Icon name="terminal" /></button>
          <button type="button" aria-label={t("Agents")} aria-pressed={panels.agent} className={`activity-btn${panels.agent ? " is-active" : ""}`} onClick={() => setPanels((p) => ({ ...p, agent: !p.agent }))}><Icon name="bot" /></button>
        </aside>
        {panels.explorer && (
          <ResizablePanel label={t("File explorer")} className="explorer-panel" edge="right" min={160} max={360}>
            <div className="panel-head">
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--text-secondary)" }}>{t("Explorer")}</span>
              <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                <span className="font-mono" style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{project.name}</span>
                <button type="button" className="btn btn-ghost btn-icon" style={{ width: 24, height: 24 }} aria-label={t("Refresh files")} onClick={() => setRefresh((n) => n + 1)}><Icon name="refresh-cw" size={14} /></button>
              </div>
            </div>
            <div className="editor-tree scroll-area" aria-label={t("Project files")} onContextMenu={(e) => openContextMenu(e, [{ label: t("Refresh files"), onSelect: () => setRefresh((n) => n + 1) }, { label: t("Copy path"), onSelect: () => copyText(path) }])}>
              <Directory project={path} active={workspace.active} refresh={refresh} directory="" level={0} open={openDocument} touched={touched} menu={treeMenu} />
            </div>
          </ResizablePanel>
        )}
        <main className="editor-main">
          <div className="editor-tabs">
            <div role="tablist" aria-label={t("Open files")} className="editor-files">
              {!current && <div className="editor-tab" aria-selected="true"><button type="button" role="tab" aria-selected="true"><Mark size={14} /><span>{t("Welcome")}</span></button></div>}
              {workspace.files.map((file) => (
                <div className="editor-tab" key={file.path} aria-selected={file.path === workspace.active} onContextMenu={(e) => tabMenu(e, file.path)}>
                  <button type="button" role="tab" aria-selected={file.path === workspace.active} title={file.path} onClick={() => openDocument(file.path)}>
                    <FileBadge name={file.path} /><span>{basename(file.path)}</span>
                    {touched.has(file.path) && <Moon label={t("Changed by the agent")} />}
                    {file.saved !== file.text && <span className="dot-6 editor-unsaved" aria-label={t("Unsaved changes")} />}
                  </button>
                  <button type="button" aria-label={t("Close {0}", basename(file.path))} disabled={saving} onClick={() => closeDocument(file.path)}><Icon name="x" size={12} /></button>
                </div>
              ))}
            </div>
            {current && current.text !== current.saved && <button type="button" className="btn btn-ghost" style={{ height: 26, margin: "0 8px", fontSize: 12 }} disabled={saving} onClick={save}>{saving ? t("Saving…") : t("Save ⌘S")}</button>}
          </div>
          {current && (
            <div className="editor-rail">
              <nav aria-label={t("File path")} className="editor-crumbs font-mono">
                <span>{project.name}</span>
                {crumbs.map((part, i) => <span key={i} aria-current={i === crumbs.length - 1 || undefined}><Icon name="chevron-right" size={12} />{part}</span>)}
              </nav>
              <div className="editor-rail-end">
                {position && <span className="editor-pos font-mono">{t("Ln {0}, Col {1}", position.line, position.column)}{position.selected > 0 && ` · ${t("{0} selected", position.selected)}`}</span>}
                {position && <span className="editor-lang font-mono">{position.language}</span>}
                <button type="button" className="ask-phobos" onClick={() => setPanels((p) => ({ ...p, agent: true }))} title={t("Ask Phobos about selection")}>
                  <Mark size={14} /><span>{t("Ask Phobos")}</span><kbd>{MOD}I</kbd>
                </button>
              </div>
            </div>
          )}
          {error && <div className="editor-error banner banner-error" role="alert">{error}</div>}
          <CodeEditor workspace={workspace} project={path} save={save} cursor={setPosition} ask={askAbout} change={(filePath, text) => update((s) => ({ ...s, files: s.files.map((file) => file.path === filePath ? { ...file, text } : file) }))} />
          {!current && <Welcome project={project} recent={recent} user={user} openProject={openProject} openRecent={openRecent} goChat={goChat}
            openFile={() => void openDialog({ title: t("Open file"), defaultPath: path }).then((f) => {
              if (typeof f !== "string" || !f.startsWith(`${path}/`)) { if (typeof f === "string") setError(t("Pick a file inside the project.")); return; }
              void openDocument(f.slice(path.length + 1));
            })} />}
          {terminal && <ResizablePanel as="section" label={t("Integrated terminal")} className="terminal-panel" edge="top" min={112} max={640} maxPercent={66}>
            <Suspense fallback={<div role="status">{t("Loading terminal…")}</div>}><Terminal project={path} close={() => setTerminal(false)} /></Suspense>
          </ResizablePanel>}
        </main>
        {panels.agent && <FileChat chat={chat} file={workspace.active} quote={quote} clearQuote={() => setQuote(null)} provider={lastProvider} ask={ask} stop={stop} removeFollowUp={removeFollowUp} resumeFollowUps={resumeFollowUps} close={() => setPanels((p) => ({ ...p, agent: false }))} />}
      </div>
    </div>
  );
}
