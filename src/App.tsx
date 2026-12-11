import { useCallback, useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { detectProviders, gitBranch, localUser, projectConfig, type ProviderStatus } from "./ipc";
import { loadPrefs } from "./state/prefs";
import { loadCurrent, loadTrusted, trustProject, loadRecent, openProject, tildePath, type Project } from "./state/projects";
import { useAgent } from "./state/useAgent";
import { emptyChat } from "./state/chat";
import { Splash } from "./app/Splash";
import { Sidebar, type NavTarget } from "./app/Sidebar";
import { Chat } from "./app/Chat";
import { Placeholder } from "./app/Placeholder";
import { Settings, NotBuilt } from "./app/Settings";
import { Connections } from "./app/Connections";
import { Appearance } from "./app/Appearance";

const PLACEHOLDERS: Partial<Record<NavTarget, [string, string]>> = {
  workspaces: ["Workspaces", "a later phase"],
  integrations: ["Integrations", "phase 6"],
  more: ["More", "a later phase"],
};

export default function App() {
  const [splash, setSplash] = useState(() => !loadPrefs().reduceMotion);
  const [nav, setNav] = useState<NavTarget>("chat");
  const [settingsPage, setSettingsPage] = useState("Connections");
  const [mode, setMode] = useState<"chat" | "editor">("chat");
  const [taskBoard, setTaskBoard] = useState(false);
  const [project, setProject] = useState<Project | null>(loadCurrent);
  const [recent, setRecent] = useState<Project[]>(loadRecent);
  const [branch, setBranch] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [user, setUser] = useState("you");
  const [collapsed, setCollapsed] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [trusted, setTrusted] = useState<Record<string, string>>(loadTrusted);
  const [configFp, setConfigFp] = useState<string | null>(null);
  const storedFp = project ? trusted[project.path] : undefined;
  const trust: "yes" | "no" | "changed" = !storedFp ? "no" : storedFp === configFp ? "yes" : configFp === null ? "no" : "changed";
  const agents = useAgent();
  const chat = (project && agents.chats[project.path]) || emptyChat;

  const rescan = useCallback(async () => {
    setProviders(null);
    const list = await detectProviders();
    setProviders(list);
    return list;
  }, []);

  useEffect(() => { localUser().then(setUser); rescan(); }, [rescan]);
  useEffect(() => { setBranch(null); if (project) gitBranch(project.path).then(setBranch); }, [project]);
  // La huella se relee al abrir el proyecto y al terminar cada turno (el agente pudo tocar la configuración).
  const turnRunning = !!chat.turnId;
  useEffect(() => {
    setConfigFp(null);
    if (project && !turnRunning) projectConfig(project.path).then((c) => setConfigFp(c.fingerprint), () => {});
  }, [project, turnRunning]);

  const use = (path: string) => { const r = openProject(path); setProject(r.current); setRecent(r.recent); setNav("chat"); setTaskBoard(false); };
  const pickFolder = async () => { const dir = await openDialog({ directory: true, title: "Open a project" }); if (typeof dir === "string") use(dir); };
  const go = (t: NavTarget) => {
    setTaskBoard(false);
    if (t === "agents") { setSettingsPage("Connections"); setNav("settings"); return; }
    if (t === "chat") setMode("chat");
    setNav(t);
  };

  if (splash) return <Splash onDone={() => setSplash(false)} />;

  if (nav === "settings") {
    return (
      <Settings page={settingsPage} setPage={setSettingsPage} back={() => setNav("chat")}>
        {settingsPage === "Connections" ? <Connections providers={providers} user={user} rescan={rescan} />
          : settingsPage === "Appearance" ? <Appearance />
          : <NotBuilt title={settingsPage} />}
      </Settings>
    );
  }

  const placeholder = PLACEHOLDERS[nav];
  return (
    <div className="app-shell">
      <Sidebar active={nav} go={go} user={user} project={project} recent={recent} openRecent={(p) => use(p.path)}
        collapsed={collapsed} setCollapsed={setCollapsed} overlay={overlay} setOverlay={setOverlay} />
      <div className="main-col">
        <header className="topbar">
          {project ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <span className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tildePath(project.path, user)}</span>
              {branch && <span className="font-mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>{branch}</span>}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No project open</div>
          )}
          <div role="tablist" aria-label="Workspace mode" className="segmented">
            {(["chat", "editor"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={!placeholder && !taskBoard && mode === m} type="button" className="segmented-item"
                onClick={() => { setMode(m); setNav("chat"); setTaskBoard(false); }}>
                {m === "chat" ? "Chat" : "Editor"}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            {project && (
              <button type="button" className="btn btn-secondary" aria-pressed={taskBoard} onClick={() => setTaskBoard(!taskBoard)}>Task board</button>
            )}
          </div>
        </header>
        {placeholder ? <Placeholder title={placeholder[0]} phase={placeholder[1]} />
          : taskBoard ? <Placeholder title="Task board" phase="phase 7" />
          : mode === "editor" ? <Placeholder title="Editor mode" phase="phase 5" />
          : <Chat project={project} recent={recent} user={user} providers={providers} open={pickFolder}
            agent={{ chat, trust, onTrust: (fp) => { if (project) { setTrusted(trustProject(project.path, fp)); setConfigFp(fp); } },
              send: (prompt, autoEdit) => project && agents.send(project.path, prompt, autoEdit, storedFp, chat.sessionId),
              stop: () => project && agents.stop(project.path),
              retry: (autoEdit) => project && agents.retry(project.path, autoEdit, storedFp) }} openRecent={(p) => use(p.path)} />}
      </div>
    </div>
  );
}
