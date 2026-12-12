import { clock } from "../state/format";
import { log, useLog } from "../state/log";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { exportRules, graphStatus, openRules, providerColor, providerNames, readClaudeHooks, readClaudeMcp, readClaudePlugins, readClaudeRules, readSkill, refreshGraph, sharedHooksPath, sharedMcpPath, sharedPluginsPath, sharedRulesPath, sharedSkillsPath, type DiskDocument, type GraphStatus, type ProviderId } from "../ipc";
import { graphAfterTurn, setGraphAfterTurn } from "../state/projects";
import { Icon } from "../ui/Icon";

// Maquetación copiada de Stitch (settings_6 a settings_12). Los datos salen de los archivos .phobos/ del proyecto.

const allProviders = Object.keys(providerNames) as ProviderId[];
const muted = { fontSize: 12, color: "var(--text-muted)" } as const;
const secondary = { fontSize: 12, color: "var(--text-secondary)" } as const;
const mono = { fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }
  return { busy, error, run };
}

export function Section({ title, description, actions, wide, children }: { title: string; description: string; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className="settings-content" style={wide ? { maxWidth: 1080 } : undefined}>
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 600 }}>{title}</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary)" }}>{description}</p>
        </div>
        {actions && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export const NoProject = ({ what }: { what: string }) => <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>Open a project to manage its {what}.</p>;
const ErrorBanner = ({ error }: { error: string }) => error ? <p className="banner banner-error" role="alert" style={{ margin: 0 }}>{error}</p> : null;

function Preview({ label, aside, children }: { label: string; aside: ReactNode; children: ReactNode }) {
  return (
    <aside aria-label={label} className="panel" style={{ overflow: "hidden" }}>
      <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="font-mono" style={{ ...mono, color: "var(--text-primary)" }}>{label}</span>
        <span style={muted}>{aside}</span>
      </div>
      {children}
    </aside>
  );
}

const Code = ({ children }: { children: ReactNode }) => (
  <pre className="font-mono" style={{ margin: 0, padding: 14, background: "var(--bg)", fontSize: 12, lineHeight: "18px", color: "var(--text-secondary)", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 480, overflow: "auto" }}>{children}</pre>
);

function EmptyList({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon"><Icon name="plus" /></div>
      <div>
        <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>{title}</div>
        <div style={{ ...secondary, marginTop: 4 }}>{hint}</div>
      </div>
    </div>
  );
}

export function parseSharedJson(text: string | undefined): unknown {
  try { return text ? JSON.parse(text) : undefined; } catch { return undefined; }
}

export function SharedRules({ project, exists, content, edit }: { project: string | undefined; exists: boolean; content?: string; edit: (imported?: string) => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [preview, setPreview] = useState<DiskDocument | null>(null);
  const [written, setWritten] = useState<string[]>([]);

  async function importClaude() {
    const text = await readClaudeRules();
    if (!text.trim()) throw new Error("Your personal CLAUDE.md is empty.");
    await edit(text);
  }
  async function reviewExport() {
    if (!project) return;
    const doc = await openRules(project);
    if (!doc.text.trim()) throw new Error("Save some shared rules before exporting.");
    setPreview(doc);
    setWritten([]);
  }
  async function writeExport(filename: "AGENTS.md" | "CLAUDE.md") {
    if (!project || !preview) return;
    await exportRules(project, filename, preview.revision);
    setWritten((files) => [...files, filename]);
  }

  return (
    <Section title="Rules" description="Shared project instructions sent to every provider after you review them.">
      {project ? (
        <>
          <section className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span className="font-mono" style={{ ...mono, color: "var(--text-primary)" }}>{sharedRulesPath}</span>
              <span style={secondary}>{exists ? "Saved · edits need a new trust review" : "Not created"}</span>
            </div>
            <Code>{content?.trim() || "No shared rules yet. Create them, or import your personal CLAUDE.md as a draft."}</Code>
          </section>
          {preview && (
            <section className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>Export for the native CLIs</div>
              <p style={{ margin: 0, ...secondary }}>Writes a copy of the saved rules to the project root. Existing files are preserved.</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {(["AGENTS.md", "CLAUDE.md"] as const).map((file) => (
                  <button key={file} type="button" className="btn btn-secondary" disabled={busy || written.includes(file)} onClick={() => run(() => writeExport(file))}>Create {file}</button>
                ))}
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setPreview(null)}>Close</button>
              </div>
              {written.length > 0 && <p role="status" style={{ margin: 0, fontSize: 13 }}>Created {written.join(" and ")} in the project root.</p>}
            </section>
          )}
          <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={muted}>Provider mapping preview</span>
            <div className="card" style={{ overflow: "hidden" }}>
              {allProviders.map((id, i) => (
                <div key={id} style={{ padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, borderTop: i ? "1px solid var(--border)" : 0 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span>
                  <span className="font-mono" style={secondary}>Prepended to each turn</span>
                </div>
              ))}
            </div>
          </section>
          <ErrorBanner error={error} />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", paddingTop: 16, borderTop: "1px solid var(--border)" }}>
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>Edits open in the Editor and apply after a new trust review.</span>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(importClaude)}>Import CLAUDE.md</button>
              {exists && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(reviewExport)}>Export…</button>}
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => edit())}>{exists ? "Edit rules" : "Create rules"}</button>
            </div>
          </div>
        </>
      ) : <NoProject what="rules" />}
    </Section>
  );
}

function NameDialog({ onSubmit, onClose }: { onSubmit: (name: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby="dlg-skill" onClose={onClose}>
      <form method="dialog" onSubmit={() => onSubmit(name.trim())}>
        <div className="dialog-head">
          <span id="dlg-skill" style={{ fontSize: 14, fontWeight: 600 }}>Create skill</span>
          <button type="button" aria-label="Close" className="btn btn-ghost btn-icon" onClick={() => ref.current?.close()}><Icon name="x" /></button>
        </div>
        <div className="dialog-body" style={{ display: "grid", gap: 8 }}>
          <label htmlFor="skill-name" style={{ fontSize: 13, fontWeight: 500 }}>Skill folder name</label>
          <input id="skill-name" className="input" type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="review-plan" maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" required />
          <span style={secondary}>Lowercase letters, digits and hyphens. Opens {sharedSkillsPath}/{name || "name"}/SKILL.md as a draft.</span>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={() => ref.current?.close()}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>Open draft</button>
        </div>
      </form>
    </dialog>
  );
}

export function SharedSkills({ project, skills, edit }: { project: string | undefined; skills: { name: string; content: string }[]; edit: (name: string, imported?: string) => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(0);
  const skill = skills[Math.min(selected, skills.length - 1)];

  async function importSkill() {
    const file = await pickFile({ title: "Import skill instructions", filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (typeof file !== "string") return;
    const [name, text] = await readSkill(file);
    if (!text.trim()) throw new Error("This SKILL.md is empty.");
    await edit(name, text);
  }

  return (
    <Section wide title="Skills" description="Reusable SKILL.md instructions you can attach to a turn with any provider."
      actions={project && <>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(importSkill)}>Import SKILL.md</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setCreating(true)}>Create skill</button>
      </>}>
      {creating && <NameDialog onClose={() => setCreating(false)} onSubmit={(name) => void run(() => edit(name))} />}
      {!project ? <NoProject what="skills" /> : skills.length === 0 ? (
        <EmptyList title="No shared skills yet" hint="Create one, or import a SKILL.md as an unsaved draft. Supporting files stay in the source folder." />
      ) : (
        <div className="two-col">
          <section className="card" style={{ overflow: "hidden" }} aria-label="Shared skills">
            {skills.map((s, i) => (
              <div key={s.name} className={`skill-row${s === skill ? " is-selected" : ""}`} onClick={() => setSelected(i)}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, fontWeight: 500 }}>{s.name}</span>
                    <span className="badge">Project</span>
                    <span style={secondary}>All agents</span>
                  </div>
                  <span className="font-mono" style={{ ...mono, color: "var(--text-muted)" }}>{sharedSkillsPath}/{s.name}/SKILL.md</span>
                </div>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => edit(s.name))}>Edit</button>
              </div>
            ))}
          </section>
          {skill && <Preview label="SKILL.md" aside="Read-only preview"><Code>{skill.content || "Empty draft."}</Code></Preview>}
        </div>
      )}
      <ErrorBanner error={error} />
    </Section>
  );
}

type Kind = "mcp" | "hooks" | "plugins";
const sharedJson: Record<Kind, { title: string; path: string; description: string; example: string; importLabel: string; add: string; edit: string; empty: string }> = {
  mcp: {
    title: "MCP servers", path: sharedMcpPath, add: "Add server", edit: "Edit servers", importLabel: "Import Claude MCP",
    description: "Streamable HTTP servers shared with Claude Code and Codex after project review.",
    example: '[\n  { "name": "docs", "url": "https://docs.example.com/mcp" }\n]',
    empty: "Save a JSON array of names and HTTPS endpoints without credentials, headers or query strings.",
  },
  hooks: {
    title: "Hooks", path: sharedHooksPath, add: "Add hook", edit: "Edit hooks", importLabel: "Import Claude hooks",
    description: "Shell commands triggered on agent lifecycle events. They run in Claude Code after project review.",
    example: '{\n  "hooks": {\n    "SessionStart": [\n      { "hooks": [{ "type": "command", "command": "git status --short" }] }\n    ]\n  }\n}',
    empty: "Hooks run local commands. Review any scripts they invoke separately.",
  },
  plugins: {
    title: "Plugins", path: sharedPluginsPath, add: "Add plugin", edit: "Edit plugins", importLabel: "Import Claude plugins",
    description: "Locally cached Claude Code plugins enabled for this project after review.",
    example: '{\n  "claude": ["docs@team"]\n}',
    empty: "List plugin IDs as name@marketplace. Install them in Claude Code's user scope first.",
  },
};

type Hook = { event: string; matcher?: string; command: string; timeout?: number };
function hookRows(data: unknown): Hook[] {
  const events = (data as { hooks?: Record<string, { matcher?: string; hooks?: { command?: string; timeout?: number }[] }[]> } | undefined)?.hooks ?? {};
  return Object.entries(events).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : []).flatMap((g) =>
    (g.hooks ?? []).map((h) => ({ event, matcher: g.matcher, command: String(h.command ?? ""), timeout: h.timeout }))));
}

export function SharedJsonSettings({ kind, project, exists, content, edit }: { kind: Kind; project: string | undefined; exists: boolean; content?: string; edit: (imported?: string) => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [selected, setSelected] = useState(0);
  const copy = sharedJson[kind];
  const data = parseSharedJson(content);
  const invalid = exists && data === undefined;

  async function importClaude() {
    if (kind === "hooks") await edit(await readClaudeHooks());
    else if (kind === "plugins") await edit(await readClaudePlugins());
    else if (project) {
      const file = await pickFile({ title: "Choose .claude.json or .mcp.json", filters: [{ name: "JSON", extensions: ["json"] }] });
      if (typeof file === "string") await edit(await readClaudeMcp(project, file));
    }
  }

  let list: ReactNode = null;
  let detail: ReactNode = null;
  if (kind === "mcp") {
    const servers = (Array.isArray(data) ? data : []) as { name?: string; url?: string }[];
    if (servers.length) list = (
      <section className="card" style={{ overflow: "hidden" }}>
        <table className="mcp-table">
          <thead><tr><th>Server</th><th>Endpoint</th>{allProviders.map((id) => <th key={id}>{providerNames[id].split(" ")[0]}</th>)}</tr></thead>
          <tbody>{servers.map((s, i) => (
            <tr key={i}>
              <td className="font-mono" style={{ color: "var(--text-primary)" }}>{s.name}</td>
              <td className="font-mono" style={{ ...mono, maxWidth: 220, color: "var(--text-secondary)" }}>{s.url}</td>
              {allProviders.map((id) => <td key={id} style={{ color: "var(--text-muted)" }}>{id === "claude" || id === "codex"
                ? <span style={{ color: "var(--success)" }} role="img" aria-label={`${providerNames[id]} can use ${s.name}`}><Icon name="check" /></span>
                : <span aria-label={`Not available in ${providerNames[id]}`}>—</span>}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </section>
    );
  } else if (kind === "hooks") {
    const rows = hookRows(data);
    const hook = rows[Math.min(selected, rows.length - 1)];
    if (rows.length) {
      list = (
        <section className="card" style={{ overflow: "hidden" }}>
          <table className="hooks-table">
            <thead><tr><th>Event</th><th>Command</th><th>Providers</th><th>Compatibility</th></tr></thead>
            <tbody>{rows.map((h, i) => (
              <tr key={i} className={h === hook ? "is-selected" : undefined} onClick={() => setSelected(i)}>
                <td className="font-mono" style={{ color: "var(--text-primary)" }}>{h.event}</td>
                <td className="font-mono" style={{ ...mono, maxWidth: 220, color: "var(--text-secondary)" }}>{h.command}</td>
                <td style={{ color: "var(--text-secondary)" }}>Claude Code</td>
                <td><span className="badge">Claude only</span></td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      );
      detail = hook && (
        <aside className="panel" aria-label="Hook details" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className="font-mono" style={{ fontSize: 13 }}>{hook.event}</span><span className="badge">Claude only</span></div>
          <div style={{ display: "grid", gap: 6 }}><span style={secondary}>Command</span><pre className="font-mono trust-code" style={{ margin: 0 }}>{hook.command}</pre></div>
          {hook.matcher && <div style={{ display: "grid", gap: 4 }}><span style={secondary}>Matcher</span><span className="font-mono" style={{ fontSize: 12 }}>{hook.matcher}</span></div>}
          {hook.timeout !== undefined && <div style={{ display: "grid", gap: 4 }}><span style={secondary}>Timeout</span><span className="font-mono" style={{ fontSize: 12 }}>{hook.timeout} s</span></div>}
        </aside>
      );
    }
  } else {
    const ids = ((data as { claude?: unknown } | undefined)?.claude ?? []) as string[];
    const id = ids[Math.min(selected, ids.length - 1)];
    if (Array.isArray(ids) && ids.length) {
      list = (
        <section className="card" style={{ overflow: "hidden" }} aria-label="Enabled plugins">
          {ids.map((p, i) => {
            const [name, market] = String(p).split("@");
            return (
              <div key={p} className={`plugin-row${p === id ? " is-selected" : ""}`} onClick={() => setSelected(i)}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{name}</span>
                  {market && <span style={muted}>@{market}</span>}
                </div>
                <span style={secondary}>Claude Code</span>
              </div>
            );
          })}
        </section>
      );
    }
  }

  return (
    <Section wide title={copy.title} description={copy.description}
      actions={project && <>
        {!exists && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(importClaude)}>{copy.importLabel}</button>}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => edit())}>{exists ? copy.edit : copy.add}</button>
      </>}>
      {!project ? <NoProject what={copy.title.toLowerCase()} /> : (
        <div className="two-col">
          <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
            {invalid && <p className="banner banner-error" role="alert" style={{ margin: 0 }}>{copy.path} is not valid JSON. Edit it to fix the format.</p>}
            {list ?? <EmptyList title={`No ${copy.title.toLowerCase()} yet`} hint={copy.empty} />}
          </div>
          {detail ?? <Preview label={exists ? copy.path : "Format"} aside={exists ? "Read-only preview" : copy.path}><Code>{exists ? (data === undefined ? content : JSON.stringify(data, null, 2)) : copy.example}</Code></Preview>}
        </div>
      )}
      <ErrorBanner error={error} />
    </Section>
  );
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange?: (v: boolean) => void }) {
  return (
    <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{label}</div>
        <div style={{ ...secondary, marginTop: 2 }}>{hint}</div>
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="toggle" aria-disabled={!onChange || undefined} onClick={() => onChange?.(!checked)}><span className="toggle-knob" /></button>
    </div>
  );
}


export function ProjectGraph({ project }: { project: string | undefined }) {
  const [status, setStatus] = useState<GraphStatus | null>(null);
  const [auto, setAuto] = useState(() => project ? graphAfterTurn(project) : false);
  const { busy, error, run } = useAction();
  const [loadError, setLoadError] = useState("");
  const lastLogged = useRef<number | undefined>(undefined);
  const updates = useLog().filter((e) => e.text.startsWith("Graph updated")).slice(-5).reverse();

  useEffect(() => {
    if (!project) return;
    let current = true;
    let request = 0;
    function reload() {
      const id = ++request;
      void graphStatus(project!).then((result) => {
        if (current && request === id) {
          const at = result.snapshot?.updated_at;
          if (at && at !== lastLogged.current) {
            if (lastLogged.current !== undefined) log("info", `Graph updated: ${result.snapshot!.nodes} nodes, ${result.snapshot!.edges} edges`);
            lastLogged.current = at;
          }
          setStatus(result); setLoadError("");
        }
      }, (reason) => { if (current && request === id) setLoadError(String(reason)); });
    }
    const off = listen("graph-updated", reload);
    void off.then(reload, reload);
    return () => { current = false; void off.then((unlisten) => unlisten(), () => {}); };
  }, [project]);

  const graph = status?.snapshot;
  const problem = error || loadError || status?.error;
  return (
    <Section title="Git & Graph" description="Git checkpoints between agent handoffs and graphify indexing of the project."
      actions={project && <button type="button" className="btn btn-primary" disabled={!status?.available || status.running || busy} onClick={() => run(() => refreshGraph(project))}>
        {status?.running || busy ? "Indexing…" : "Update graph"}
      </button>}>
      {project ? (
        <>
          <section className="card" style={{ overflow: "hidden" }}>
            <Toggle label="Checkpoint before each agent switch" hint="Always on: Phobos saves a git ref before handing the chat to another provider." checked />
            <div style={{ borderTop: "1px solid var(--border)" }} />
            <Toggle label="Graph auto-update on turn end" hint="Refresh graphify symbol edges after every agent turn." checked={auto}
              onChange={(v) => { setGraphAfterTurn(project, v); setAuto(v); }} />
          </section>
          {problem && <p className="banner banner-error" role="alert" style={{ margin: 0 }}>{problem}</p>}
          {status && !status.available && <p style={{ margin: 0, ...secondary }}>Graphify and Bubblewrap must be available in PATH.</p>}
          {graph ? (
            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 500 }}>Most connected symbols</span>
                <span className="font-mono tabular-nums" style={muted}>{graph.nodes} nodes · {graph.edges} edges · updated {clock(graph.updated_at)}</span>
              </div>
              <div className="card" style={{ overflow: "hidden" }}>
                {graph.hubs.map((hub, i) => (
                  <div key={i} style={{ padding: "10px 16px", borderTop: i ? "1px solid var(--border)" : 0, display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12 }}>
                    <div style={{ display: "flex", gap: 12, minWidth: 0 }}>
                      <span style={{ color: "var(--text-primary)" }}>{hub.label}</span>
                      <span className="font-mono" style={{ ...mono, color: "var(--text-muted)" }}>{hub.file}</span>
                    </div>
                    <span className="font-mono tabular-nums" style={secondary}>{hub.connections}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : status?.available && !status.running && !problem && <p style={{ margin: 0, ...secondary }}>Update the graph to index this project.</p>}
          {updates.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>Recent graph updates</span>
              <div className="card" style={{ overflow: "hidden" }}>
                {updates.map((u, i) => (
                  <div key={u.ts} style={{ padding: "10px 16px", borderTop: i ? "1px solid var(--border)" : 0, display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12 }}>
                    <span className="font-mono" style={{ color: "var(--text-secondary)" }}>{u.text.replace("Graph updated: ", "")}</span>
                    <span className="font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{clock(u.ts)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : <NoProject what="graph" />}
    </Section>
  );
}
