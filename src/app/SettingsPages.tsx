import { useEffect, useMemo, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { NoProject, Section, Toggle } from "./ProjectSettings";
import {
  appInfo, graphStatus, isReady, listFiles, openAppFolder, providerColor, providerNames, refreshGraph, terminalShells,
  type AppInfo, type GraphStatus, type ProviderId, type ProviderStatus,
} from "../ipc";
import { COMMANDS, resetPrefs, updatePrefs, usePrefs, type Effort, type ModelPref, type Prefs } from "../state/prefs";
import { caps, comboFrom, comboOf, type CommandId } from "../state/keys";
import { clearLog, log, useLog, type Level } from "../state/log";
import { clearUsage, lastWeek, useUsage } from "../state/usage";
import { clock, localeTag, weekday } from "../state/format";
import { tildePath } from "../state/projects";
import { toast } from "../ui/toast";

const IDS: ProviderId[] = ["codex", "claude", "opencode", "command"];
const muted = { fontSize: 12, color: "var(--text-muted)" } as const;
const secondary = { fontSize: 12, color: "var(--text-secondary)" } as const;

export type PageProps = {
  providers: ProviderStatus[] | null;
  user: string;
  projectPath?: string;
  projectName?: string;
  go: (page: string) => void;
  pickFolder: () => void;
  chooseFolder?: () => void;
};

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="toggle" onClick={() => onChange(!checked)}><span className="toggle-knob" /></button>;
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="segmented">
      {options.map(([id, text]) => <button key={id} role="tab" aria-selected={value === id} type="button" className="segmented-item" onClick={() => onChange(id)}>{text}</button>)}
    </div>
  );
}

function Setting({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div className="row-line">
      <div><div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>{title}</div><div style={{ ...secondary, marginTop: 2 }}>{hint}</div></div>
      {children}
    </div>
  );
}

function useGraph(project?: string) {
  const [status, setStatus] = useState<GraphStatus | null>(null);
  useEffect(() => {
    setStatus(null);
    if (project) void graphStatus(project).then(setStatus, () => {});
  }, [project]);
  return [status, setStatus] as const;
}

const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
};

/* ---------- Startup (también dentro de Overview) ---------- */
function StartupCard() {
  const p = usePrefs();
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <Setting title="Play launch animation" hint="Show the 1.5s Phobos orbital intro on app launch.">
        <Switch label="Play launch animation" checked={p.launchAnimation} onChange={(v) => updatePrefs({ launchAnimation: v })} />
      </Setting>
      <Setting title="Open last project on launch" hint="Restore the previous workspace when Phobos starts.">
        <Switch label="Open last project on launch" checked={p.openLast} onChange={(v) => updatePrefs({ openLast: v })} />
      </Setting>
      <Setting title="Default mode" hint="Choose which workspace mode opens first.">
        <Segmented label="Default startup mode" value={p.startMode} options={[["chat", "Chat"], ["editor", "Editor"]]} onChange={(v) => updatePrefs({ startMode: v })} />
      </Setting>
    </div>
  );
}

export function Startup() {
  return <Section title="Startup" description="What Phobos shows and restores when it opens."><StartupCard /></Section>;
}

/* ---------- Overview ---------- */
export function Overview({ providers, projectPath, projectName, go, pickFolder }: PageProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [graph] = useGraph(projectPath);
  useEffect(() => { void appInfo().then(setInfo, () => {}); }, []);
  const ready = providers?.filter(isReady).length ?? 0;
  const snap = graph?.snapshot;
  const graphLabel = !projectPath ? "No project" : graph?.running ? "Indexing" : snap ? "Indexed" : "Not indexed";
  const actions: [IconName, string, string, () => void][] = [
    ["link", "Connect a provider", "Link Codex, Claude Code, OpenCode, or Command Code.", () => go("Connections")],
    ["file-code", "Add a skill", "Create a reusable SKILL.md for this project.", () => go("Skills")],
    ["folder-open", "Open project", "Switch local workspace directory and index graph.", pickFolder],
  ];
  return (
    <Section title="Overview" description="Local Phobos environment summary, connected agent CLIs, and startup preferences.">
      <section className="card settings-grid-4" style={{ padding: 16, display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>App version</span>
          <span className="font-mono tabular-nums" style={{ fontSize: 13 }}>Phobos v{info?.version ?? "…"}</span>
          <span className="font-mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>{info?.arch ?? ""}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>Connected providers</span>
          <span className="tabular-nums" style={{ fontSize: 13, fontWeight: 500 }}>{providers ? `${ready} of ${providers.length} ready` : "Checking…"}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>Active project</span>
          <span className="font-mono" style={{ fontSize: 13 }}>{projectName ?? "None"}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>Graph status</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge">{graphLabel}</span>
            {snap && <span className="font-mono tabular-nums" style={{ fontSize: 11, color: "var(--text-muted)" }}>{ago(snap.updated_at)}</span>}
          </div>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>Quick actions</h2>
        <div className="settings-grid-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          {actions.map(([icon, title, text, run]) => (
            <button key={title} type="button" className="action-card" onClick={run}>
              <Icon name={icon} />
              <span style={{ fontSize: 13, fontWeight: 500 }}>{title}</span>
              <span style={{ ...secondary, lineHeight: "17px" }}>{text}</span>
            </button>
          ))}
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 16, borderTop: "1px solid var(--border)" }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>Startup behavior</h2>
        <StartupCard />
      </section>
    </Section>
  );
}

/* ---------- Language & region ---------- */
const LOCALES: [string, string][] = [["system", "System default"], ["en-US", "English (United States)"], ["en-GB", "English (United Kingdom)"], ["es-MX", "Español (México)"], ["es-ES", "Español (España)"], ["fr-FR", "Français"], ["de-DE", "Deutsch"], ["pt-BR", "Português (Brasil)"], ["ja-JP", "日本語"]];

export function Language() {
  const p = usePrefs();
  const now = Date.now();
  return (
    <Section title="Language & region" description="Format dates and times in the log, usage chart, and graph timestamps.">
      <section className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <label className="field"><span>Region format</span>
          <select className="select" value={p.locale || "en-US"} onChange={(e) => updatePrefs({ locale: e.target.value })}>
            {LOCALES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="field"><span>Time format</span>
          <Segmented label="Time format" value={p.timeFormat} options={[["system", "System"], ["12h", "12-hour"], ["24h", "24-hour"]]} onChange={(v) => updatePrefs({ timeFormat: v })} />
        </div>
      </section>
      <div className="panel font-mono tabular-nums" style={{ padding: "14px 16px", fontSize: 13 }}>
        {clock(now)} · {weekday(now)} · {new Date(now).toLocaleDateString(localeTag(), { dateStyle: "long" })}
      </div>
      <p style={{ margin: 0, ...secondary }}>The interface text stays in English; this changes how dates and times are written.</p>
    </Section>
  );
}

/* ---------- Models & defaults ---------- */
const EFFORTS: Record<ProviderId, Effort[]> = {
  claude: ["low", "medium", "high", "xhigh", "max"], codex: ["low", "medium", "high", "xhigh"], opencode: [], command: [],
};

export function Models({ providers }: PageProps) {
  const saved = usePrefs();
  const [chat, setChat] = useState(saved.defaultChat);
  const [models, setModels] = useState<Record<string, ModelPref>>(saved.models);
  const [done, setDone] = useState(false);
  const dirty = chat !== saved.defaultChat || JSON.stringify(models) !== JSON.stringify(saved.models);
  const get = (id: ProviderId): ModelPref => models[id] ?? { model: "", effort: id === "codex" ? "high" : "medium" };
  const set = (id: ProviderId, patch: Partial<ModelPref>) => { setDone(false); setModels({ ...models, [id]: { ...get(id), ...patch } }); };
  const ready = IDS.filter((id) => providers?.some((p) => p.id === id && isReady(p)));
  const label = (id: ProviderId) => `${providerNames[id]} / ${get(id).model || "CLI default"}${EFFORTS[id].length ? ` (${get(id).effort})` : ""}`;
  return (
    <Section title="Models & defaults" description="Set the default provider for new chats, plus each provider's model and reasoning effort.">
      <label className="field" style={{ maxWidth: 360 }}><span style={{ color: "var(--text-primary)" }}>Default for new chats</span>
        <select className="select" value={chat} onChange={(e) => { setDone(false); setChat(e.target.value); }}>
          {(ready.length ? ready : IDS).map((id) => <option key={id} value={id}>{label(id)}</option>)}
        </select>
      </label>
      <section className="card" style={{ overflow: "hidden" }}>
        <table className="models-table">
          <thead><tr><th>Provider</th><th>Model</th><th>Reasoning effort</th><th>Quota impact</th></tr></thead>
          <tbody>
            {IDS.map((id) => {
              const info = providers?.find((p) => p.id === id);
              const on = !!info && isReady(info);
              const m = get(id);
              const heavy = on && EFFORTS[id].length > 0 && (m.effort === "high" || m.effort === "xhigh" || m.effort === "max");
              return (
                <tr key={id}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span></td>
                  <td>
                    <input className="input font-mono" style={{ height: 28, fontSize: 12, width: "100%", minWidth: 120 }} aria-label={`${providerNames[id]} model`} placeholder="CLI default" maxLength={120}
                      value={m.model} disabled={!on} onChange={(e) => set(id, { model: e.target.value.replace(/[^\w.:/@+-]/g, "") })} />
                  </td>
                  <td>
                    <select className="select font-mono" style={{ height: 28, fontSize: 12 }} aria-label={`${providerNames[id]} reasoning effort`} disabled={!on || !EFFORTS[id].length}
                      value={EFFORTS[id].length ? m.effort : ""} onChange={(e) => set(id, { effort: e.target.value as Effort })}>
                      {EFFORTS[id].length ? EFFORTS[id].map((e) => <option key={e}>{e}</option>) : <option value="">default</option>}
                    </select>
                  </td>
                  <td>{heavy ? <span className="badge">Uses more of your plan</span> : <span style={muted}>{on ? "Standard" : providers ? "Not connected" : "Checking…"}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <div className="settings-footer-inline">
        <span style={{ fontSize: 13, color: "var(--text-secondary)" }} role="status">{done ? "Saved. New sessions use these defaults." : "Model effort changes apply to new sessions."}</span>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-secondary" disabled={!dirty} onClick={() => { setChat(saved.defaultChat); setModels(saved.models); }}>Discard</button>
          <button type="button" className="btn btn-primary" disabled={!dirty} onClick={() => { updatePrefs({ defaultChat: chat, models }); setDone(true); toast("Saved"); }}>Save</button>
        </div>
      </div>
    </Section>
  );
}

/* ---------- Usage & limits ---------- */
const niceMax = (n: number) => { for (const step of [4, 10, 20, 50, 100, 200, 500, 1000]) if (n <= step) return step; return Math.ceil(n / 1000) * 1000; };

export function Usage() {
  const turns = useUsage();
  const week = useMemo(() => lastWeek(turns), [turns]);
  const total = week.reduce((sum, d) => sum + Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0), 0);
  const peak = niceMax(Math.max(0, ...week.map((d) => Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0))));
  const since = week[0].day;
  const recent = turns.filter((t) => t.ts >= since);
  const rows = IDS.map((id) => {
    const mine = recent.filter((t) => t.provider === id);
    return { id, count: mine.length, failed: mine.filter((t) => !t.ok).length, ms: mine.reduce((a, t) => a + (t.durationMs ?? 0), 0), cost: mine.reduce((a, t) => a + (t.costUsd ?? 0), 0) };
  }).filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  return (
    <Section title="Usage & limits" description="Turns Phobos ran in the last 7 days, by provider."
      actions={turns.length > 0 && <button type="button" className="btn btn-secondary" onClick={clearUsage}>Clear history</button>}>
      <section className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>Turns run (last 7 days)</h2>
            <span className="tabular-nums" style={muted}>{total} total across {rows.length} active {rows.length === 1 ? "provider" : "providers"}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, ...secondary }}>
            {IDS.map((id) => <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span>)}
          </div>
        </div>
        <div className="chart-grid" role="img" aria-label={`Turns per day, last 7 days: ${week.map((d) => `${weekday(d.day)} ${Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0)}`).join(", ")}`}>
          <div className="font-mono tabular-nums" style={{ height: 140, display: "flex", flexDirection: "column", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)", textAlign: "right", paddingRight: 6 }}>
            <span>{peak}</span><span>{peak / 2}</span><span>0</span>
          </div>
          {week.map((d) => {
            const parts = IDS.filter((id) => d.counts[id]);
            return (
              <div key={d.day} className="bar-col">
                {parts.map((id, i) => (
                  <div key={id} title={`${providerNames[id]}: ${d.counts[id]}`} style={{ height: `${((d.counts[id] ?? 0) / peak) * 100}%`, background: `var(--provider-${id}-bar)`, borderRadius: parts.length === 1 ? "3px 3px 0 0" : i === 0 ? "3px 3px 0 0" : i === parts.length - 1 ? "0 0 3px 3px" : 0 }} />
                ))}
              </div>
            );
          })}
          <div />
          {week.map((d) => <div key={d.day} className="font-mono" style={{ textAlign: "center", fontSize: 11, color: "var(--text-muted)" }}>{weekday(d.day)}</div>)}
        </div>
      </section>
      <section className="card" style={{ overflow: "hidden" }}>
        {rows.length === 0 ? <p style={{ margin: 0, padding: 16, ...secondary }}>No turns yet. Send a message or run a board task and it shows up here.</p> : rows.map((r) => (
          <div key={r.id} style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(r.id) }} /><span>{providerNames[r.id]}</span></span>
              <div className="tabular-nums" style={{ display: "flex", gap: 14, fontSize: 12 }}>
                <span style={{ color: "var(--text-secondary)" }}>{r.count} {r.count === 1 ? "turn" : "turns"} ({Math.round((r.count / total) * 100)}%)</span>
                {r.failed > 0 && <span style={{ color: "var(--on-error-subtle)" }}>{r.failed} failed</span>}
                {r.ms > 0 && <span className="font-mono" style={{ color: "var(--text-muted)" }}>{(r.ms / 1000).toFixed(0)}s total</span>}
                {r.cost > 0 && <span className="font-mono" style={{ color: "var(--text-muted)" }}>${r.cost.toFixed(2)}</span>}
              </div>
            </div>
            <div className="bar-track"><div style={{ height: "100%", width: `${(r.count / total) * 100}%`, background: `var(--provider-${r.id}-bar)` }} /></div>
          </div>
        ))}
      </section>
      <p style={{ margin: 0, ...secondary }}>Plan quotas and reset windows are managed by each provider, so Phobos only counts its own turns.</p>
    </Section>
  );
}

/* ---------- Project settings ---------- */
const STACK: [string, string][] = [
  ["package.json", "Node"], ["tsconfig.json", "TypeScript"], ["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "Yarn"], ["package-lock.json", "npm"], ["bun.lock", "Bun"],
  ["vite.config.ts", "Vite"], ["Cargo.toml", "Rust"], ["go.mod", "Go"], ["pyproject.toml", "Python"], ["requirements.txt", "Python"], ["Gemfile", "Ruby"],
  ["composer.json", "PHP"], ["pom.xml", "Maven"], ["build.gradle", "Gradle"], ["Dockerfile", "Docker"], ["tauri.conf.json", "Tauri"],
];

export function ProjectPage({ projectPath, projectName, pickFolder, user }: PageProps) {
  const [stack, setStack] = useState<string[] | null>(null);
  const [graph, setGraph] = useGraph(projectPath);
  const [error, setError] = useState("");
  useEffect(() => {
    setStack(null);
    if (!projectPath) return;
    let current = true;
    const find = async (dir: string) => (await listFiles(projectPath, dir).catch(() => [])).map((f) => f.name);
    void Promise.all([find(""), find("src-tauri")]).then(([root, tauri]) => {
      if (!current) return;
      const names = new Set([...root, ...tauri]);
      setStack([...new Set(STACK.filter(([file]) => names.has(file)).map(([, label]) => label))]);
    });
    return () => { current = false; };
  }, [projectPath]);
  if (!projectPath) return <Section title="Project settings" description="Active repository configuration, detected stack, and code graph index."><NoProject what="project settings" /></Section>;
  const snap = graph?.snapshot;
  return (
    <Section title="Project settings" description="Active repository configuration, detected stack, and code graph index.">
      <section className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={muted}>Project path</div>
            <div className="font-mono" style={{ fontSize: 13, marginTop: 2, overflowWrap: "anywhere" }}>{tildePath(projectPath, user)}</div>
          </div>
          <button type="button" className="btn btn-secondary" style={{ flexShrink: 0 }} onClick={pickFolder}>Change folder</button>
        </div>
        <div>
          <div style={{ ...muted, marginBottom: 8 }}>Detected stack</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {stack === null ? <span style={muted}>Scanning…</span> : stack.length ? stack.map((s) => <span key={s} className="badge font-mono">{s}</span>) : <span style={muted}>Nothing recognised in {projectName}</span>}
          </div>
        </div>
      </section>
      <section className="card" style={{ padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>Code graph index</span>
            <span className="badge">{graph?.running ? "Indexing" : snap ? "Up to date" : graph && !graph.available ? "Unavailable" : "Not indexed"}</span>
          </div>
          <div className="tabular-nums" style={{ display: "flex", gap: 14, ...muted }}>
            {snap ? <><span>{snap.nodes.toLocaleString()} nodes</span><span>{snap.edges.toLocaleString()} edges</span><span>Indexed {ago(snap.updated_at)}</span></> : <span>{graph && !graph.available ? "Graphify and Bubblewrap must be in PATH." : "Rebuild to index this project."}</span>}
          </div>
          {error && <span role="alert" style={{ fontSize: 12, color: "var(--on-error-subtle)" }}>{error}</span>}
        </div>
        <button type="button" className="btn btn-secondary" disabled={!graph?.available || graph.running}
          onClick={() => { setError(""); void refreshGraph(projectPath).then(() => graphStatus(projectPath)).then(setGraph, (e) => setError(String(e))); }}>
          {graph?.running ? "Indexing…" : "Rebuild graph"}
        </button>
      </section>
    </Section>
  );
}

/* ---------- Projects folder ---------- */
export function ProjectsFolder({ user }: PageProps) {
  const p = usePrefs();
  async function choose() {
    const dir = await openDialog({ directory: true, title: "Projects folder", defaultPath: p.projectsFolder || undefined });
    if (typeof dir === "string") updatePrefs({ projectsFolder: dir });
  }
  return (
    <Section title="Projects folder" description="Where the folder picker starts when you open a project.">
      <section className="card" style={{ padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={muted}>Starting folder</div>
          <div className="font-mono" style={{ fontSize: 13, marginTop: 2, overflowWrap: "anywhere" }}>{p.projectsFolder ? tildePath(p.projectsFolder, user) : "Home folder"}</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          {p.projectsFolder && <button type="button" className="btn btn-ghost" onClick={() => updatePrefs({ projectsFolder: "" })}>Reset</button>}
          <button type="button" className="btn btn-secondary" onClick={() => void choose()}>Choose folder</button>
        </div>
      </section>
    </Section>
  );
}

/* ---------- Editor & Terminal (Font & theme, Terminal, Keybindings) ---------- */
const FONTS = ["JetBrains Mono", "Geist Mono", "SF Mono", "monospace"];

export function EditorTerminal() {
  const p = usePrefs();
  const [shells, setShells] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [recording, setRecording] = useState<CommandId | null>(null);
  useEffect(() => { void terminalShells().then(setShells, () => {}); }, []);
  useEffect(() => {
    if (!recording) return;
    const on = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const combo = comboFrom(e);
      if (!combo) return;
      const keys = { ...p.keys };
      if (combo === COMMANDS[recording].keys) delete keys[recording]; else keys[recording] = combo;
      updatePrefs({ keys });
      setRecording(null);
    };
    addEventListener("keydown", on, true);
    return () => removeEventListener("keydown", on, true);
  }, [recording, p.keys]);
  const rows = (Object.keys(COMMANDS) as CommandId[]).filter((id) => COMMANDS[id].label.toLowerCase().includes(filter.toLowerCase()));
  const fonts = FONTS.includes(p.editorFont) ? FONTS : [p.editorFont, ...FONTS];
  return (
    <Section title="Editor & Terminal" description="Monospace font family, integrated shell, scrollback buffer, and keyboard shortcuts.">
      <section className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <label className="field"><span>Editor font family</span>
          <select className="select font-mono" value={p.editorFont} onChange={(e) => updatePrefs({ editorFont: e.target.value })}>{fonts.map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        <label className="field"><span>Font size (px)</span>
          <input type="number" className="input font-mono tabular-nums" min={10} max={24} value={p.fontSize}
            onChange={(e) => { const n = Number(e.target.value); if (n >= 10 && n <= 24) updatePrefs({ fontSize: Math.round(n) }); }} />
        </label>
        <label className="field"><span>Terminal shell</span>
          <select className="select font-mono" value={p.shell} onChange={(e) => updatePrefs({ shell: e.target.value })}>
            <option value="">System default</option>
            {shells.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field"><span>Terminal scrollback lines</span>
          <input type="number" className="input font-mono tabular-nums" min={100} max={100000} step={100} value={p.scrollback}
            onChange={(e) => { const n = Number(e.target.value); if (n >= 100 && n <= 100000) updatePrefs({ scrollback: Math.round(n) }); }} />
        </label>
      </section>
      <div className="panel font-mono" style={{ padding: "14px 16px", fontSize: p.fontSize, lineHeight: "20px", fontFamily: `"${p.editorFont}", monospace` }}>
        <span style={{ color: "var(--text-muted)", marginRight: 12 }}>01</span><span style={{ color: "var(--syntax-keyword)" }}>const</span> <span style={{ color: "var(--syntax-function)" }}>verify</span> = (token: <span style={{ color: "var(--syntax-keyword)" }}>string</span>): <span style={{ color: "var(--syntax-keyword)" }}>boolean</span> =&gt; token.length &gt; 0;
      </div>
      <p style={{ margin: 0, ...secondary }}>Font and shell changes apply to editors and terminals opened after this point.</p>
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>Keybindings</h2>
          <input type="search" placeholder="Filter keybindings…" aria-label="Filter keybindings" className="input" style={{ width: 240 }} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="kb-table">
            <thead><tr><th>Command</th><th>Keybinding</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((id) => {
                const combo = comboOf(p, id);
                const edited = p.keys[id] !== undefined;
                return (
                  <tr key={id}>
                    <td>{COMMANDS[id].label}</td>
                    <td>
                      <button type="button" className="btn btn-ghost" style={{ height: 28, padding: "0 6px" }} aria-label={`Change shortcut for ${COMMANDS[id].label}`} onClick={() => setRecording(recording === id ? null : id)}>
                        {recording === id ? <span style={secondary}>Press the new shortcut (Esc to cancel)</span> : <span style={{ display: "inline-flex", gap: 4 }}>{caps(combo).map((k, i) => <kbd key={i} className="keycap">{k}</kbd>)}</span>}
                      </button>
                    </td>
                    <td>{edited ? <span className="badge" style={{ color: "var(--on-accent-subtle)", borderColor: "var(--accent)" }}>Edited</span> : <span style={muted}>Default</span>}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={3} style={muted}>No keybinding matches “{filter}”.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </Section>
  );
}

/* ---------- Profile ---------- */
export function Profile({ user }: PageProps) {
  const p = usePrefs();
  return (
    <Section title="Profile" description="How Phobos refers to you. It stays on this computer.">
      <label className="field" style={{ maxWidth: 360 }}><span>Display name</span>
        <input className="input" maxLength={60} placeholder={user} value={p.profileName} onChange={(e) => updatePrefs({ profileName: e.target.value })} />
      </label>
      <p style={{ margin: 0, ...secondary }}>Phobos has no account or sync. Leave it empty to use your system user name, <span className="font-mono">{user}</span>.</p>
    </Section>
  );
}

/* ---------- Sign-in methods ---------- */
const LOGIN: Record<ProviderId, string> = { codex: "codex login", claude: "claude auth login", opencode: "opencode auth login", command: "cmd login" };

export function SignIn({ providers }: PageProps) {
  return (
    <Section title="Sign-in methods" description="Phobos has no login of its own. Each provider signs in through its own CLI, and Phobos uses that session.">
      <section className="card" style={{ overflow: "hidden" }}>
        {IDS.map((id) => {
          const p = providers?.find((x) => x.id === id);
          const state = !providers ? "Checking…" : !p?.binary ? "Not installed" : p.signed_in === false ? "Not signed in" : p.signed_in === null ? "Status unknown" : "Signed in";
          return (
            <div key={id} className="row-line">
              <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(id) }} /><span>{providerNames[id]}</span></span>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span style={state === "Signed in" ? { ...secondary, display: "inline-flex", gap: 6, alignItems: "center" } : muted}>{state === "Signed in" && <Icon name="check" />}{state}</span>
                {p?.binary && p.signed_in !== true && <span className="font-mono" style={{ ...muted, userSelect: "all" }}>{LOGIN[id]}</span>}
              </div>
            </div>
          );
        })}
      </section>
      <p style={{ margin: 0, ...secondary }}>Run the command in the integrated terminal, then rescan from Connections.</p>
    </Section>
  );
}

/* ---------- About & updates ---------- */
export function About({ providers }: PageProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void appInfo().then(setInfo, () => {}); }, []);
  return (
    <Section title="About & updates" description="Version of Phobos and of the provider CLIs it drives.">
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="row-line"><span>Phobos</span><span className="font-mono tabular-nums" style={secondary}>v{info?.version ?? "…"} · {info?.arch ?? ""}</span></div>
        {IDS.map((id) => {
          const p = providers?.find((x) => x.id === id);
          return <div key={id} className="row-line"><span>{providerNames[id]}</span><span className="font-mono tabular-nums" style={muted}>{p?.binary ? (p.version ? `v${p.version}` : "version unknown") : providers ? "not installed" : "…"}</span></div>;
        })}
      </section>
      <p style={{ margin: 0, ...secondary }}>Phobos does not update itself. To update it, pull the source and run <span className="font-mono">pnpm build:app</span>, then <span className="font-mono">scripts/install-desktop.sh</span>.</p>
    </Section>
  );
}

/* ---------- Logs & Reset (Logs, Reset) ---------- */
const LEVELS: Level[] = ["info", "warn", "error"];

export function Logs() {
  const entries = useLog();
  const [shown, setShown] = useState<Record<Level, boolean>>({ info: true, warn: true, error: true });
  const [confirm, setConfirm] = useState(false);
  const count = (l: Level) => entries.filter((e) => e.level === l).length;
  const visible = entries.filter((e) => shown[e.level]).slice(-200);
  return (
    <Section title="Logs & Reset" description="Local diagnostic stream and full settings reset."
      actions={entries.length > 0 && <button type="button" className="btn btn-secondary" onClick={clearLog}>Clear log</button>}>
      <div className="tabular-nums" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {LEVELS.map((l) => (
          <button key={l} type="button" aria-pressed={shown[l]} className={`btn ${l === "error" ? "btn-danger-outline" : "btn-secondary"}`}
            style={shown[l] && l !== "error" ? { background: "var(--surface-highest)", borderColor: "var(--border-strong)" } : shown[l] ? undefined : { opacity: 0.55 }}
            onClick={() => setShown({ ...shown, [l]: !shown[l] })}>
            {l[0].toUpperCase() + l.slice(1)} ({count(l)})
          </button>
        ))}
      </div>
      <section className="panel font-mono" style={{ padding: "14px 16px", fontSize: 12, lineHeight: "19px", display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflow: "auto" }} aria-label="Log">
        {visible.length === 0 ? <span style={{ color: "var(--text-muted)" }}>{entries.length ? "No entries at these levels." : "Nothing logged yet. Provider turns and errors will appear here."}</span> : visible.map((e, i) => (
          <div key={i}>
            <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>{clock(e.ts, true)}</span>{" "}
            <span style={{ color: e.level === "error" ? "var(--on-error-subtle)" : "var(--text-secondary)" }}>[{e.level.toUpperCase()}]</span>{" "}
            <span style={{ color: e.level === "error" ? "var(--on-error-subtle)" : "var(--text-primary)", overflowWrap: "anywhere" }}>{e.text}</span>
          </div>
        ))}
      </section>
      <Danger confirm={confirm} setConfirm={setConfirm} />
    </Section>
  );
}

function Danger({ confirm, setConfirm }: { confirm: boolean; setConfirm: (v: boolean) => void }) {
  return (
    <section style={{ padding: 20, borderRadius: "var(--radius-card)", background: "var(--error-subtle)", border: "1px solid var(--error)", display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500, color: "var(--on-error-subtle)" }}>Danger zone</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13 }}>Reset Phobos preferences, trusted projects, chat history, usage history, and log.</p>
        </div>
        <button type="button" className="btn btn-danger-outline" style={{ background: "var(--bg)", flexShrink: 0 }} onClick={() => setConfirm(true)}>Reset settings</button>
      </div>
      {confirm && (
        <div role="alertdialog" aria-labelledby="confirm-reset-title" className="panel" style={{ padding: "14px 16px", borderColor: "var(--border-strong)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div>
            <div id="confirm-reset-title" style={{ fontSize: 13, fontWeight: 500 }}>Confirm settings reset?</div>
            <div style={{ ...secondary, marginTop: 2 }}>Your projects, files, and provider sign-ins are not touched. Phobos restarts its window.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirm(false)}>Cancel</button>
            <button type="button" className="btn" style={{ background: "var(--error)", color: "var(--on-error)" }}
              onClick={() => { resetPrefs(); for (const k of Object.keys(localStorage)) if (k.startsWith("phobos.")) localStorage.removeItem(k); location.reload(); }}>Confirm reset</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function Reset() { const [confirm, setConfirm] = useState(false); return <Section title="Reset" description="Return Phobos to its first-run state."><Danger confirm={confirm} setConfirm={setConfirm} /></Section>; }

/* ---------- Data & cache location ---------- */
export function DataLocation() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void appInfo().then(setInfo, (e) => setError(String(e))); }, []);
  const open = (kind: "data" | "cache") => { setError(""); void openAppFolder(kind).catch((e) => setError(String(e))); };
  return (
    <Section title="Data & cache location" description="Where Phobos keeps files on this computer.">
      <section className="card" style={{ overflow: "hidden" }}>
        {([["App data", info?.data_dir, "data"], ["Cache (graph index)", info?.cache_dir, "cache"]] as const).map(([name, path, kind]) => (
          <div key={kind} className="row-line">
            <div style={{ minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: 500 }}>{name}</div><div className="font-mono" style={{ ...muted, marginTop: 2, overflowWrap: "anywhere" }}>{path ?? "…"}</div></div>
            <button type="button" className="btn btn-secondary" style={{ flexShrink: 0 }} disabled={!path} onClick={() => open(kind)}>Open folder</button>
          </div>
        ))}
      </section>
      {error && <p className="banner banner-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <p style={{ margin: 0, ...secondary }}>Preferences, chats, tasks, and the log live in the app's local browser storage, not in your projects.</p>
    </Section>
  );
}

/* ---------- Developer options ---------- */
export function Developer() {
  const p: Prefs = usePrefs();
  return (
    <Section title="Developer options" description="Diagnostics for troubleshooting Phobos itself.">
      <div className="card" style={{ overflow: "hidden" }}>
        <Toggle label="Verbose logging" hint="Also write each tool call from the agents to the log." checked={p.verbose} onChange={(v) => { updatePrefs({ verbose: v }); log("info", `Verbose logging ${v ? "enabled" : "disabled"}`); }} />
      </div>
    </Section>
  );
}
