import { languages, logMessage, t } from "../state/i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import type { IconName } from "../ui/icons";
import { NoProject, Section, Toggle } from "./ProjectSettings";
import {
  appInfo, factsForget, factsList, graphStatus, isReady, listFiles, openAppFolder, providerColor, providerNames, refreshGraph, terminalShells,
  type AppInfo, type Fact, type GraphStatus, type ProviderId, type ProviderStatus,
} from "../ipc";
import { effortsFor, useModelCatalog } from "./ModelPicker";
import { COMMANDS, resetPrefs, updatePrefs, usePrefs, type Effort, type ModelPref, type Prefs } from "../state/prefs";
import { caps, comboFrom, comboOf, type CommandId } from "../state/keys";
import { clearLog, log, useLog, type Level } from "../state/log";
import { clearUsage, lastWeek, usageByModel, useUsage } from "../state/usage";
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
  signIn?: (id: ProviderId) => void;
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

function useFacts(project?: string) {
  const [facts, setFacts] = useState<Fact[]>([]);
  useEffect(() => {
    setFacts([]);
    if (project) void factsList(project).then(setFacts, () => {});
  }, [project]);
  return [facts, setFacts] as const;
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
  if (s < 60) return t("just now");
  const relative = new Intl.RelativeTimeFormat(localeTag(), { style: "short" });
  if (s < 3600) return relative.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return relative.format(-Math.floor(s / 3600), "hour");
  return relative.format(-Math.floor(s / 86400), "day");
};

/* ---------- Startup (también dentro de Overview) ---------- */
function StartupCard() {
  const p = usePrefs();
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <Setting title={t("Play launch animation")} hint={t("Show the orbital animation for 1.5 seconds when Phobos starts.")}>
        <Switch label={t("Play launch animation")} checked={p.launchAnimation} onChange={(v) => updatePrefs({ launchAnimation: v })} />
      </Setting>
      <Setting title={t("Open last project on launch")} hint={t("Restore the previous workspace when Phobos starts.")}>
        <Switch label={t("Open last project on launch")} checked={p.openLast} onChange={(v) => updatePrefs({ openLast: v })} />
      </Setting>
      <Setting title={t("Default mode")} hint={t("Choose which workspace mode opens first.")}>
        <Segmented label={t("Default startup mode")} value={p.startMode} options={[["chat", t("Chat")], ["editor", t("Editor")]]} onChange={(v) => updatePrefs({ startMode: v })} />
      </Setting>
    </div>
  );
}

export function Startup() {
  return <Section title={t("Startup")} description={t("What Phobos shows and restores when it opens.")}><StartupCard /></Section>;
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
    ["folder-open", "Open project", "Choose a folder and index its code.", pickFolder],
  ];
  return (
    <Section title={t("Overview")} description={t("Check your connections and choose how Phobos starts.")}>
      <section className="card settings-grid-4" style={{ padding: 16, display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>{t("App version")}</span>
          <span className="font-mono tabular-nums" style={{ fontSize: 13 }}>Phobos v{info?.version ?? "…"}</span>
          <span className="font-mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>{info?.arch ?? ""}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>{t("Connected providers")}</span>
          <span className="tabular-nums" style={{ fontSize: 13, fontWeight: 500 }}>{providers ? t("{0} of {1} ready", ready, providers.length) : t("Checking…")}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>{t("Active project")}</span>
          <span className="font-mono" style={{ fontSize: 13 }}>{projectName ?? t("None")}</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={muted}>{t("Graph status")}</span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge">{t(graphLabel)}</span>
            {snap && <span className="font-mono tabular-nums" style={{ fontSize: 11, color: "var(--text-muted)" }}>{ago(snap.updated_at)}</span>}
          </div>
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Quick actions")}</h2>
        <div className="settings-grid-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          {actions.map(([icon, title, text, run]) => (
            <button key={title} type="button" className="action-card" onClick={run}>
              <Icon name={icon} />
              <span style={{ fontSize: 13, fontWeight: 500 }}>{t(title)}</span>
              <span style={{ ...secondary, lineHeight: "17px" }}>{t(text)}</span>
            </button>
          ))}
        </div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 16, borderTop: "1px solid var(--border)" }}>
        <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Startup behavior")}</h2>
        <StartupCard />
      </section>
    </Section>
  );
}

/* ---------- Language & region ---------- */
export function Language() {
  const p = usePrefs();
  const now = Date.now();
  return (
    <Section title={t("Language & region")} description={t("Choose the language and time format for Phobos.")}>
      <section className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <label className="field"><span>{t("Language")}</span>
          <select className="select" value={p.locale} onChange={(e) => updatePrefs({ locale: e.target.value })}>
            <option value="system">{t("System default")}</option>
            {languages.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="field"><span>{t("Time format")}</span>
          <Segmented label={t("Time format")} value={p.timeFormat} options={[["system", t("System")], ["12h", t("12-hour")], ["24h", t("24-hour")]]} onChange={(v) => updatePrefs({ timeFormat: v })} />
        </div>
      </section>
      <div className="panel font-mono tabular-nums" style={{ padding: "14px 16px", fontSize: 13 }}>
        {clock(now)} · {weekday(now)} · {new Date(now).toLocaleDateString(localeTag(), { dateStyle: "long" })}
      </div>
      <p style={{ margin: 0, ...secondary }}>{t("This changes the app language. Your conversations and files stay as they are.")}</p>
    </Section>
  );
}

/* ---------- Models & defaults ---------- */
export function Models({ providers }: PageProps) {
  const saved = usePrefs();
  const [chat, setChat] = useState(saved.defaultChat);
  const catalog = useModelCatalog();
  const [models, setModels] = useState<Record<string, ModelPref>>(saved.models);
  const [done, setDone] = useState(false);
  const dirty = chat !== saved.defaultChat || JSON.stringify(models) !== JSON.stringify(saved.models);
  const get = (id: ProviderId): ModelPref => models[id] ?? { model: "" };
  const set = (id: ProviderId, patch: Partial<ModelPref>) => { setDone(false); setModels({ ...models, [id]: { ...get(id), ...patch } }); };
  const ready = IDS.filter((id) => providers?.some((p) => p.id === id && isReady(p)));
  const levels = (id: ProviderId) => effortsFor(id, get(id).model, catalog);
  const selected = (id: ProviderId) => levels(id).find((level) => level === get(id).effort);
  const label = (id: ProviderId) => {
    const effort = selected(id);
    return `${providerNames[id]} / ${get(id).model || t("CLI default")}${effort ? ` (${t(effort)})` : ""}`;
  };
  return (
    <Section title={t("Models & defaults")} description={t("Set the default provider for new chats, plus each provider's model and reasoning effort.")}>
      <label className="field" style={{ maxWidth: 360 }}><span style={{ color: "var(--text-primary)" }}>{t("Default for new chats")}</span>
        <select className="select" value={chat} onChange={(e) => { setDone(false); setChat(e.target.value); }}>
          {(ready.length ? ready : IDS).map((id) => <option key={id} value={id}>{label(id)}</option>)}
        </select>
      </label>
      <section className="card" style={{ overflow: "hidden" }}>
        <table className="models-table">
          <thead><tr><th>{t("Provider")}</th><th>{t("Model")}</th><th>{t("Reasoning effort")}</th><th>{t("Quota impact")}</th></tr></thead>
          <tbody>
            {IDS.map((id) => {
              const info = providers?.find((p) => p.id === id);
              const on = !!info && isReady(info);
              const m = get(id);
              const heavy = on && ["high", "xhigh", "max", "ultra", "persistent"].includes(selected(id) ?? "");
              return (
                <tr key={id}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 500 }}><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span></td>
                  <td>
                    <input className="input font-mono" style={{ height: 28, fontSize: 12, width: "100%", minWidth: 120 }} aria-label={t("{0} model", providerNames[id])} placeholder={t("CLI default")} maxLength={120}
                      value={m.model} disabled={!on} onChange={(e) => set(id, { model: e.target.value.replace(/[^\w.:/@+-]/g, ""), effort: undefined })} />
                  </td>
                  <td>
                    <select className="select font-mono" style={{ height: 28, fontSize: 12 }} aria-label={t("{0} reasoning effort", providerNames[id])} disabled={!on || !levels(id).length}
                      value={selected(id) ?? ""} onChange={(e) => set(id, { effort: (e.target.value || undefined) as Effort | undefined })}>
                      <option value="">{t("CLI default")}</option>
                      {levels(id).map((e) => <option key={e} value={e}>{t(e)}</option>)}
                    </select>
                  </td>
                  <td>{heavy ? <span className="badge">{t("Uses more of your plan")}</span> : <span style={muted}>{on ? t("Standard") : providers ? t("Not connected") : t("Checking…")}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <div className="settings-footer-inline">
        <span style={{ fontSize: 13, color: "var(--text-secondary)" }} role="status">{done ? t("Saved. New sessions use these defaults.") : t("Model effort changes apply to new sessions.")}</span>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-secondary" disabled={!dirty} onClick={() => { setChat(saved.defaultChat); setModels(saved.models); }}>{t("Discard")}</button>
          <button type="button" className="btn btn-primary" disabled={!dirty} onClick={() => { updatePrefs({ defaultChat: chat, models }); setDone(true); toast(t("Saved")); }}>{t("Save")}</button>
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
  const rows = usageByModel(recent);
  return (
    <Section title={t("Usage & limits")} description={t("Last 7 days by provider and selected model.")}
      actions={turns.length > 0 && <button type="button" className="btn btn-secondary" onClick={clearUsage}>{t("Clear history")}</button>}>
      <section className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Turns run (last 7 days)")}</h2>
            <span className="tabular-nums" style={muted}>{t("Total: {0} · Active providers: {1}", total, rows.length)}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, ...secondary }}>
            {IDS.map((id) => <span key={id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="dot-6" style={{ background: providerColor(id) }} />{providerNames[id]}</span>)}
          </div>
        </div>
        <div className="chart-grid" role="img" aria-label={t("Daily turns over the last 7 days: {0}", week.map((d) => `${weekday(d.day)} ${Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0)}`).join(", "))}>
          <div className="font-mono tabular-nums" style={{ height: 140, display: "flex", flexDirection: "column", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)", textAlign: "right", paddingRight: 6 }}>
            <span>{peak.toLocaleString(localeTag())}</span><span>{(peak / 2).toLocaleString(localeTag())}</span><span>{(0).toLocaleString(localeTag())}</span>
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
        {rows.length === 0 ? <p style={{ margin: 0, padding: 16, ...secondary }}>{t("No turns yet. Send a message or run a board task and it shows up here.")}</p> : rows.map((r) => (
          <div key={r.id + ":" + (r.model ?? "")} style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(r.id) }} /><span>{providerNames[r.id]}</span>{r.model && <bdi style={{ overflowWrap: "anywhere", whiteSpace: "normal" }}>{r.model}</bdi>}</span>
              <div className="tabular-nums" style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12 }}>
                <span style={{ color: "var(--text-secondary)" }}>{r.count === 1 ? t("1 turn") : t("{0} turns", r.count)} ({(r.count / total).toLocaleString(localeTag(), { style: "percent" })})</span>
                {r.failed > 0 && <span style={{ color: "var(--on-error-subtle)" }}>{t("Failed: {0}", r.failed)}</span>}
                {r.ms > 0 && <span className="font-mono" style={{ color: "var(--text-muted)" }}>{t("{0} s total", Math.round(r.ms / 1000))}</span>}
                {r.reported > 0 && <span>{t("{0} tokens · {1}/{2} turns reported", r.tokens, r.reported, r.count)}</span>}
                {r.cost !== undefined && <span className="font-mono" style={{ color: "var(--text-muted)" }}>{r.cost.toLocaleString(localeTag(), { style: "currency", currency: "USD", currencyDisplay: "code", maximumFractionDigits: 5 })}</span>}
              </div>
            </div>
            <div className="bar-track"><div style={{ height: "100%", width: `${(r.count / total) * 100}%`, background: `var(--provider-${r.id}-bar)` }} /></div>
          </div>
        ))}
      </section>
      <p style={{ margin: 0, ...secondary }}>{t("Tokens and costs include only what providers report. A finished turn does not guarantee a correct answer.")}</p>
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
  const [facts, setFacts] = useFacts(projectPath);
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
  if (!projectPath) return <Section title={t("Project settings")} description={t("Check the project folder, tools, and code graph.")}><NoProject what="project settings" /></Section>;
  const snap = graph?.snapshot;
  return (
    <Section title={t("Project settings")} description={t("Check the project folder, tools, and code graph.")}>
      <section className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={muted}>{t("Project path")}</div>
            <div className="font-mono" style={{ fontSize: 13, marginTop: 2, overflowWrap: "anywhere" }}>{tildePath(projectPath, user)}</div>
          </div>
          <button type="button" className="btn btn-secondary" style={{ flexShrink: 0 }} onClick={pickFolder}>{t("Change folder")}</button>
        </div>
        <div>
          <div style={{ ...muted, marginBottom: 8 }}>{t("Detected stack")}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {stack === null ? <span style={muted}>{t("Scanning…")}</span> : stack.length ? stack.map((s) => <span key={s} className="badge font-mono">{s}</span>) : <span style={muted}>{t("No tools detected in {0}", projectName ?? projectPath)}</span>}
          </div>
        </div>
      </section>
      <section className="card" style={{ padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>{t("Code graph index")}</span>
            <span className="badge">{t(graph?.running ? "Indexing" : snap ? "Up to date" : graph && !graph.available ? "Unavailable" : "Not indexed")}</span>
          </div>
          <div className="tabular-nums" style={{ display: "flex", gap: 14, ...muted }}>
            {snap ? <><span>{t("Nodes: {0}", snap.nodes)}</span><span>{t("Edges: {0}", snap.edges)}</span><span>{t("Indexed {0}", ago(snap.updated_at))}</span></> : <span>{graph && !graph.available ? t("Graphify and Bubblewrap must be in PATH.") : t("Rebuild to index this project.")}</span>}
          </div>
          {error && <span role="alert" style={{ fontSize: 12, color: "var(--on-error-subtle)" }}>{error}</span>}
        </div>
        <button type="button" className="btn btn-secondary" disabled={!graph?.available || graph.running}
          onClick={() => { setError(""); void refreshGraph(projectPath).then(() => graphStatus(projectPath)).then(setGraph, (e) => setError(String(e))); }}>
          {graph?.running ? t("Indexing…") : t("Rebuild graph")}
        </button>
      </section>
      {facts.length > 0 && (
        <section className="card" style={{ padding: 16, display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>{t("Learned about this project")}</span>
            {facts.map((f) => (
              <div key={f.bare + f.instead} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span className="font-mono" style={{ fontSize: 12 }}>{f.bare} → {f.instead}</span>
                <span className="badge tabular-nums">{f.confirmed >= 3 ? t("Told to new chats") : t("Learning {0}/3", f.confirmed)}</span>
              </div>
            ))}
            <span style={muted}>{t("From commands that failed because they don’t exist here, then worked another way. It stops telling a fact once the plain command works.")}</span>
          </div>
          <button type="button" className="btn btn-secondary" style={{ flexShrink: 0 }}
            onClick={() => { void factsForget(projectPath).then(() => setFacts([])); }}>{t("Forget")}</button>
        </section>
      )}
    </Section>
  );
}

/* ---------- Projects folder ---------- */
export function ProjectsFolder({ user }: PageProps) {
  const p = usePrefs();
  async function choose() {
    const dir = await openDialog({ directory: true, title: t("Projects folder"), defaultPath: p.projectsFolder || undefined });
    if (typeof dir === "string") updatePrefs({ projectsFolder: dir });
  }
  return (
    <Section title={t("Projects folder")} description={t("Where the folder picker starts when you open a project.")}>
      <section className="card" style={{ padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={muted}>{t("Starting folder")}</div>
          <div className="font-mono" style={{ fontSize: 13, marginTop: 2, overflowWrap: "anywhere" }}>{p.projectsFolder ? tildePath(p.projectsFolder, user) : t("Home folder")}</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          {p.projectsFolder && <button type="button" className="btn btn-ghost" onClick={() => updatePrefs({ projectsFolder: "" })}>{t("Reset")}</button>}
          <button type="button" className="btn btn-secondary" onClick={() => void choose()}>{t("Choose folder")}</button>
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
  const rows = (Object.keys(COMMANDS) as CommandId[]).filter((id) => t(COMMANDS[id].label).toLowerCase().includes(filter.toLowerCase()));
  const fonts = FONTS.includes(p.editorFont) ? FONTS : [p.editorFont, ...FONTS];
  return (
    <Section title={t("Editor & Terminal")} description={t("Choose your font, shell, terminal history size, and shortcuts.")}>
      <section className="settings-grid-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <label className="field"><span>{t("Editor font family")}</span>
          <select className="select font-mono" value={p.editorFont} onChange={(e) => updatePrefs({ editorFont: e.target.value })}>{fonts.map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        <label className="field"><span>{t("Font size (px)")}</span>
          <input type="number" className="input font-mono tabular-nums" min={10} max={24} value={p.fontSize}
            onChange={(e) => { const n = Number(e.target.value); if (n >= 10 && n <= 24) updatePrefs({ fontSize: Math.round(n) }); }} />
        </label>
        <label className="field"><span>{t("Terminal shell")}</span>
          <select className="select font-mono" value={p.shell} onChange={(e) => updatePrefs({ shell: e.target.value })}>
            <option value="">{t("Default shell")}</option>
            {shells.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="field"><span>{t("Terminal scrollback lines")}</span>
          <input type="number" className="input font-mono tabular-nums" min={100} max={100000} step={100} value={p.scrollback}
            onChange={(e) => { const n = Number(e.target.value); if (n >= 100 && n <= 100000) updatePrefs({ scrollback: Math.round(n) }); }} />
        </label>
      </section>
      <div className="panel font-mono" style={{ padding: "14px 16px", fontSize: p.fontSize, lineHeight: "20px", fontFamily: `"${p.editorFont}", monospace` }}>
        <span style={{ color: "var(--text-muted)", marginRight: 12 }}>01</span><span style={{ color: "var(--syntax-keyword)" }}>const</span> <span style={{ color: "var(--syntax-function)" }}>verify</span> = (token: <span style={{ color: "var(--syntax-keyword)" }}>string</span>): <span style={{ color: "var(--syntax-keyword)" }}>boolean</span> =&gt; token.length &gt; 0;
      </div>
      <p style={{ margin: 0, ...secondary }}>{t("Font and shell changes apply to editors and terminals opened after this point.")}</p>
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>{t("Keybindings")}</h2>
          <input type="search" placeholder={t("Filter keybindings…")} aria-label={t("Filter keybindings")} className="input" style={{ width: 240 }} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="kb-table">
            <thead><tr><th>{t("Command")}</th><th>{t("Keybinding")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>
              {rows.map((id) => {
                const combo = comboOf(p, id);
                const edited = p.keys[id] !== undefined;
                return (
                  <tr key={id}>
                    <td>{t(COMMANDS[id].label)}</td>
                    <td>
                      <button type="button" className="btn btn-ghost" style={{ height: 28, padding: "0 6px" }} aria-label={t("Change shortcut for {0}", t(COMMANDS[id].label))} onClick={() => setRecording(recording === id ? null : id)}>
                        {recording === id ? <span style={secondary}>{t("Press the new shortcut (Esc to cancel)")}</span> : <span style={{ display: "inline-flex", gap: 4 }}>{caps(combo).map((k, i) => <kbd key={i} className="keycap">{k}</kbd>)}</span>}
                      </button>
                    </td>
                    <td>{edited ? <span className="badge" style={{ color: "var(--on-accent-subtle)", borderColor: "var(--accent)" }}>{t("Edited")}</span> : <span style={muted}>{t("Default")}</span>}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && <tr><td colSpan={3} style={muted}>{t("No shortcuts match “{0}”.", filter)}</td></tr>}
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
    <Section title={t("Profile")} description={t("How Phobos refers to you. It stays on this computer.")}>
      <label className="field" style={{ maxWidth: 360 }}><span>{t("Display name")}</span>
        <input className="input" maxLength={60} placeholder={user} value={p.profileName} onChange={(e) => updatePrefs({ profileName: e.target.value })} />
      </label>
      <p style={{ margin: 0, ...secondary }}>{t("Leave this blank to use your system username ({0}). Phobos doesn’t sync your profile.", user)}</p>
    </Section>
  );
}

/* ---------- Sign-in methods ---------- */
export function SignIn({ providers, signIn }: PageProps) {
  return (
    <Section title={t("Sign-in methods")} description={t("Phobos has no account of its own. Each provider signs in through its own CLI in a terminal here. Claude Code and Codex keep a session just for Phobos, apart from the one in your terminal.")}>
      <section className="card" style={{ overflow: "hidden" }}>
        {IDS.map((id) => {
          const p = providers?.find((x) => x.id === id);
          const state = !providers ? "Checking…" : !p?.binary ? "Not installed" : p.signed_in === false ? "Not signed in" : p.signed_in === null ? "Status unknown" : "Signed in";
          return (
            <div key={id} className="row-line">
              <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(id) }} /><span>{providerNames[id]}</span></span>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <span style={state === "Signed in" ? { ...secondary, display: "inline-flex", gap: 6, alignItems: "center" } : muted}>{state === "Signed in" && <Icon name="check" />}{t(state)}</span>
                {p?.binary && p.signed_in !== true && signIn && <button type="button" className="btn btn-secondary" onClick={() => signIn(id)}>{t("Sign in")}</button>}
              </div>
            </div>
          );
        })}
      </section>
      <p style={{ margin: 0, ...secondary }}>{t("OpenCode and Command Code use the same session as in your terminal, so Phobos can’t tell whether you’re signed in.")}</p>
    </Section>
  );
}

/* ---------- About & updates ---------- */
export function About({ providers }: PageProps) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void appInfo().then(setInfo, () => {}); }, []);
  return (
    <Section title={t("About & updates")} description={t("Version of Phobos and of the provider CLIs it drives.")}>
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="row-line"><span>Phobos</span><span className="font-mono tabular-nums" style={secondary}>v{info?.version ?? "…"} · {info?.arch ?? ""}</span></div>
        {IDS.map((id) => {
          const p = providers?.find((x) => x.id === id);
          return <div key={id} className="row-line"><span>{providerNames[id]}</span><span className="font-mono tabular-nums" style={muted}>{p?.binary ? (p.version ? `v${p.version}` : t("version unknown")) : providers ? t("Not installed") : "…"}</span></div>;
        })}
      </section>
      <p style={{ margin: 0, ...secondary }}>{t("To update Phobos, pull the latest source and run these commands in order.")} <bdi className="font-mono" dir="ltr">pnpm build:app → scripts/install-desktop.sh</bdi></p>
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
    <Section title={t("Logs & Reset")} description={t("Review the local log or reset Phobos.")}
      actions={entries.length > 0 && <button type="button" className="btn btn-secondary" onClick={clearLog}>{t("Clear log")}</button>}>
      <div className="tabular-nums" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {LEVELS.map((l) => (
          <button key={l} type="button" aria-pressed={shown[l]} className={`btn ${l === "error" ? "btn-danger-outline" : "btn-secondary"}`}
            style={shown[l] && l !== "error" ? { background: "var(--surface-highest)", borderColor: "var(--border-strong)" } : shown[l] ? undefined : { opacity: 0.55 }}
            onClick={() => setShown({ ...shown, [l]: !shown[l] })}>
            {t(l[0].toUpperCase() + l.slice(1))} ({count(l)})
          </button>
        ))}
      </div>
      <section className="panel font-mono" style={{ padding: "14px 16px", fontSize: 12, lineHeight: "19px", display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflow: "auto" }} aria-label={t("Log")}>
        {visible.length === 0 ? <span style={{ color: "var(--text-muted)" }}>{entries.length ? t("No entries at these levels.") : t("Nothing logged yet. Provider turns and errors will appear here.")}</span> : visible.map((e, i) => (
          <div key={i}>
            <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>{clock(e.ts, true)}</span>{" "}
            <span style={{ color: e.level === "error" ? "var(--on-error-subtle)" : "var(--text-secondary)" }}>[{e.level.toUpperCase()}]</span>{" "}
            <span style={{ color: e.level === "error" ? "var(--on-error-subtle)" : "var(--text-primary)", overflowWrap: "anywhere" }}>{logMessage(e.text)}</span>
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
          <h2 style={{ margin: 0, fontSize: 14, fontWeight: 500, color: "var(--on-error-subtle)" }}>{t("Danger zone")}</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13 }}>{t("This resets preferences and clears trusted projects, chats, usage history, and logs.")}</p>
        </div>
        <button type="button" className="btn btn-danger-outline" style={{ background: "var(--bg)", flexShrink: 0 }} onClick={() => setConfirm(true)}>{t("Reset settings")}</button>
      </div>
      {confirm && (
        <div role="alertdialog" aria-labelledby="confirm-reset-title" className="panel" style={{ padding: "14px 16px", borderColor: "var(--border-strong)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div>
            <div id="confirm-reset-title" style={{ fontSize: 13, fontWeight: 500 }}>{t("Confirm settings reset?")}</div>
            <div style={{ ...secondary, marginTop: 2 }}>{t("Your projects, files, and provider sign-ins are not touched. Phobos restarts its window.")}</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirm(false)}>{t("Cancel")}</button>
            <button type="button" className="btn" style={{ background: "var(--error)", color: "var(--on-error)" }}
              onClick={() => { resetPrefs(); for (const k of Object.keys(localStorage)) if (k.startsWith("phobos.")) localStorage.removeItem(k); location.reload(); }}>{t("Confirm reset")}</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function Reset() { const [confirm, setConfirm] = useState(false); return <Section title={t("Reset")} description={t("Return Phobos to its first-run state.")}><Danger confirm={confirm} setConfirm={setConfirm} /></Section>; }

/* ---------- Data & cache location ---------- */
export function DataLocation() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void appInfo().then(setInfo, (e) => setError(String(e))); }, []);
  const open = (kind: "data" | "cache") => { setError(""); void openAppFolder(kind).catch((e) => setError(String(e))); };
  return (
    <Section title={t("Data & cache location")} description={t("Where Phobos keeps files on this computer.")}>
      <section className="card" style={{ overflow: "hidden" }}>
        {([["App data", info?.data_dir, "data"], ["Cache (graph index)", info?.cache_dir, "cache"]] as const).map(([name, path, kind]) => (
          <div key={kind} className="row-line">
            <div style={{ minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: 500 }}>{t(name)}</div><div className="font-mono" style={{ ...muted, marginTop: 2, overflowWrap: "anywhere" }}>{path ?? "…"}</div></div>
            <button type="button" className="btn btn-secondary" style={{ flexShrink: 0 }} disabled={!path} onClick={() => open(kind)}>{t("Open folder")}</button>
          </div>
        ))}
      </section>
      {error && <p className="banner banner-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <p style={{ margin: 0, ...secondary }}>{t("Phobos stores preferences, chats, tasks, and logs in local browser storage.")}</p>
    </Section>
  );
}

/* ---------- Developer options ---------- */
export function Developer() {
  const p: Prefs = usePrefs();
  return (
    <Section title={t("Developer options")} description={t("Diagnostics for troubleshooting Phobos itself.")}>
      <div className="card" style={{ overflow: "hidden" }}>
        <Toggle label={t("Verbose logging")} hint={t("Also write each tool call from the agents to the log.")} checked={p.verbose} onChange={(v) => { updatePrefs({ verbose: v }); log("info", v ? "Verbose logging enabled" : "Verbose logging disabled"); }} />
      </div>
    </Section>
  );
}
