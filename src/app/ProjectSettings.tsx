import { useEffect, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { exportRules, graphStatus, openRules, providerColor, providerNames, readClaudeHooks, readClaudeMcp, readClaudePlugins, readClaudeRules, readSkill, refreshGraph, sharedHooksPath, sharedMcpPath, sharedPluginsPath, sharedRulesPath, sharedSkillsPath, type DiskDocument, type GraphStatus, type ProviderId } from "../ipc";
import { graphAfterTurn, setGraphAfterTurn } from "../state/projects";

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="settings-content">
      <header style={{ paddingBottom: 16, borderBottom: "1px solid var(--border)" }}>
        <h1 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 600 }}>{title}</h1>
        <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>{description}</p>
      </header>
      {children}
    </div>
  );
}

export function SharedRules({ project, exists, edit }: { project: string | undefined; exists: boolean; edit: (imported?: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<DiskDocument | null>(null);
  const [written, setWritten] = useState<string[]>([]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }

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
    <Section title="Rules" description="Keep instructions in one project file and apply them to every provider after review.">
      {project ? (
        <>
          <div className="conn-card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div style={{ display: "grid", gap: 8 }}>
              <span className="font-mono" style={{ fontSize: 13 }}>{sharedRulesPath}</span>
              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>Saving changes requires a new trust review in Chat.</span>
            </div>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => edit())}>{exists ? "Edit rules" : "Create rules"}</button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {(Object.keys(providerNames) as ProviderId[]).map((id) => (
              <span key={id} className="provider-chip"><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span>
            ))}
          </div>
          <div className="conn-card" style={{ display: "grid", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>Add your personal Claude Code rules to an unsaved draft. Review personal details before saving to this project.</p>
            <div><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(importClaude)}>Review Claude rules</button></div>
          </div>
          <div className="conn-card" style={{ display: "grid", gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>Export a copy of the saved rules for the native CLIs. Existing files are preserved.</p>
            {preview ? (
              <>
                <pre className="font-mono trust-code" aria-label="Rules to export">{preview.text}</pre>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {(["AGENTS.md", "CLAUDE.md"] as const).map((file) => (
                    <button key={file} type="button" className="btn btn-secondary" disabled={busy || written.includes(file)} onClick={() => run(() => writeExport(file))}>Create {file}</button>
                  ))}
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setPreview(null); setError(""); }}>Close preview</button>
                </div>
                {written.length > 0 && <p role="status" style={{ margin: 0, fontSize: 13 }}>Created {written.join(" and ")} in the project root.</p>}
              </>
            ) : <div><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(reviewExport)}>Review export</button></div>}
          </div>
          {error && <p className="banner banner-error" role="alert">{error}</p>}
        </>
      ) : <p>Open a project to edit its rules.</p>}
    </Section>
  );
}

export function SharedSkills({ project, skills, edit }: { project: string | undefined; skills: string[]; edit: (name: string, imported?: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }

  async function importSkill() {
    const file = await pickFile({ title: "Import skill instructions", filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (typeof file !== "string") return;
    const [name, text] = await readSkill(file);
    if (!text.trim()) throw new Error("This SKILL.md is empty.");
    await edit(name, text);
  }

  return (
    <Section title="Skills" description="Save skill instructions in the project, review them in Chat, then select a skill for a turn.">
      {project ? (
        <>
          <form className="conn-card" style={{ display: "grid", gap: 12 }} onSubmit={(event) => { event.preventDefault(); void run(() => edit(name.trim())); }}>
            <label htmlFor="skill-name">Skill folder name</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <input id="skill-name" className="btn btn-secondary" type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="review-plan" maxLength={64} required />
              <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>Open draft</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(importSkill)}>Import SKILL.md</button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>Import opens the Markdown as an unsaved draft. Supporting files stay in the source folder.</p>
          </form>
          {skills.length ? (
            <ul aria-label="Shared skills" className="conn-card" style={{ display: "grid", gap: 8, listStyle: "none" }}>
              {skills.map((name) => (
                <li key={name} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span className="font-mono" style={{ fontSize: 13, overflowWrap: "anywhere" }}>{sharedSkillsPath}/{name}/SKILL.md</span>
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => edit(name))}>Edit {name}</button>
                </li>
              ))}
            </ul>
          ) : <p>No shared skills saved.</p>}
          {error && <p className="banner banner-error" role="alert">{error}</p>}
        </>
      ) : <p>Open a project to manage its skills.</p>}
    </Section>
  );
}

const sharedJson = {
  mcp: {
    title: "MCP servers",
    path: sharedMcpPath,
    description: "Share Streamable HTTP servers with Claude Code and Codex. Shared MCP is unavailable in OpenCode and Command Code.",
    instructions: "Save a JSON array of server names and HTTPS endpoints, then review it in Chat. Shared MCP accepts URLs without credentials, headers or query strings.",
    example: '[\n  { "name": "docs", "url": "https://docs.example.com/mcp" }\n]',
    importHelp: "Import opens compatible endpoints from a Claude JSON file as an unsaved draft. Review the list before saving.",
    importLabel: "Import Claude MCP",
    editLabel: "Edit servers",
  },
  hooks: {
    title: "Hooks",
    path: sharedHooksPath,
    description: "Shared command hooks run in Claude Code after project review. Phobos marks them unavailable for Codex, OpenCode and Command Code.",
    instructions: "Save command hooks in Claude’s settings format, then review the file in Chat. Hooks can run local commands. Review any scripts they invoke separately.",
    example: '{\n  "hooks": {\n    "SessionStart": [\n      { "hooks": [{ "type": "command", "command": "git status --short" }] }\n    ]\n  }\n}',
    importHelp: "Import opens command hooks from your personal Claude settings as an unsaved draft.",
    importLabel: "Import Claude hooks",
    editLabel: "Edit hooks",
  },
  plugins: {
    title: "Plugins",
    path: sharedPluginsPath,
    description: "Enable locally cached Claude Code plugins for a reviewed project. Shared plugins are unavailable in Codex, OpenCode and Command Code.",
    instructions: "List plugin IDs in name@marketplace format, then review the file in Chat. Install plugins in Claude Code’s user scope before adding them here.",
    example: '{\n  "claude": ["docs@team"]\n}',
    importHelp: "Import copies enabled Claude plugin IDs with a local cached installation into an unsaved draft.",
    importLabel: "Import Claude plugins",
    editLabel: "Edit plugins",
  },
} as const;

export function SharedJsonSettings({ kind, project, exists, edit }: { kind: keyof typeof sharedJson; project: string | undefined; exists: boolean; edit: (imported?: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const content = sharedJson[kind];

  async function openDraft(importClaude: boolean) {
    setBusy(true);
    setError("");
    try {
      if (!importClaude) {
        await edit();
      } else if (kind === "hooks") {
        await edit(await readClaudeHooks());
      } else if (kind === "plugins") {
        await edit(await readClaudePlugins());
      } else if (project) {
        const file = await pickFile({ title: "Choose .claude.json or .mcp.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (typeof file === "string") await edit(await readClaudeMcp(project, file));
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={content.title} description={content.description}>
      {project ? (
        <div className="conn-card" style={{ display: "grid", gap: 12 }}>
          <span className="font-mono" style={{ fontSize: 13 }}>{content.path}</span>
          <p style={{ margin: 0, fontSize: 13 }}>{content.instructions}</p>
          <pre className="font-mono trust-code" aria-label="File format">{content.example}</pre>
          {!exists && <p style={{ margin: 0, fontSize: 13 }}>{content.importHelp}</p>}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => openDraft(false)}>{exists ? content.editLabel : "Open draft"}</button>
            {!exists && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => openDraft(true)}>{content.importLabel}</button>}
          </div>
          {error && <p className="banner banner-error" role="alert">{error}</p>}
        </div>
      ) : <p>Open a project to manage its {content.title.toLowerCase()}.</p>}
    </Section>
  );
}

export function ProjectGraph({ project }: { project: string | undefined }) {
  const [status, setStatus] = useState<GraphStatus | null>(null);
  const [auto, setAuto] = useState(() => project ? graphAfterTurn(project) : false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!project) return;
    let current = true;
    let request = 0;
    function reload() {
      const id = ++request;
      void graphStatus(project!).then((result) => {
        if (current && request === id) { setStatus(result); setError(""); }
      }, (reason) => { if (current && request === id) setError(String(reason)); });
    }
    const off = listen("graph-updated", reload);
    void off.then(reload, reload);
    return () => { current = false; void off.then((unlisten) => unlisten(), () => {}); };
  }, [project]);

  async function refresh() {
    if (!project) return;
    setPending(true);
    setError("");
    try { await refreshGraph(project); }
    catch (reason) { setError(String(reason)); }
    finally { setPending(false); }
  }

  const graph = status?.snapshot;
  const problem = error || status?.error;
  return (
    <Section title="Graph" description="Index project code locally with Graphify and inspect connections between symbols.">
      {project ? (
        <>
          <div className="conn-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={auto} onChange={(e) => { setGraphAfterTurn(project, e.target.checked); setAuto(e.target.checked); }} />
              Update after agent turns
            </label>
            <button type="button" className="btn btn-primary" disabled={!status?.available || status.running || pending} onClick={refresh}>
              {status?.running || pending ? "Indexing…" : "Update graph"}
            </button>
          </div>
          {problem && <p className="banner banner-error" role="alert">{problem}</p>}
          {status && !status.available && <p>Graphify and Bubblewrap must be available in PATH.</p>}
          {graph && (
            <div className="conn-card" style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 13 }}>
                <strong>{graph.nodes} nodes</strong><strong>{graph.edges} relationships</strong>
                <span style={{ color: "var(--text-secondary)" }}>Updated {new Date(graph.updated_at).toLocaleString()}</span>
              </div>
              {graph.hubs.length > 0 && <ul style={{ listStyle: "none", padding: 0, margin: 0 }} aria-label="Most connected symbols">
                {graph.hubs.map((hub, index) => (
                  <li key={index} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 12, paddingBlock: 8, borderTop: "1px solid var(--border)", fontSize: 13 }}>
                    <div style={{ overflowWrap: "anywhere" }}><div>{hub.label}</div><span className="font-mono" style={{ color: "var(--text-secondary)", fontSize: 12 }}>{hub.file}</span></div>
                    <span>{hub.connections}</span>
                  </li>
                ))}
              </ul>}
            </div>
          )}
          {status?.available && !status.running && !graph && !problem && <p>Update the graph to index this project.</p>}
        </>
      ) : <p>Open a project to build its graph.</p>}
    </Section>
  );
}
