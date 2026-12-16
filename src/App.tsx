import { t } from "@/state/i18n";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { isReady, detectProviders, listPersonalSkills, localUser, openHooks, openMcp, openPlugins, openRules, openSkill, projectConfig, sharedHooksPath, sharedMcpPath, sharedPluginsPath, sharedRulesPath, sharedSkillsPath, type DiskDocument, type ProjectConfig, type AgentAccess, type ProviderId, type ProviderStatus, providerNames } from "./ipc";
import { loadPrefs, usePrefs } from "./state/prefs";
import { loadCurrent, loadTrusted, trustProject, loadRecent, openProject, tildePath, type Project } from "./state/projects";
import { useAgent } from "./state/useAgent";
import { chatTitle, emptyChat, projectChats, publishingGit } from "./state/chat";
import { emptyWorkspace, type Workspace } from "./state/editor";
import { loadTasks, saveTasks, settleTasks, taskChatKey } from "./state/tasks";
import { Splash } from "./app/Splash";
import { Icon } from "./ui/Icon";
import { Mark } from "./ui/Mark";
import { ResizablePanel } from "./ui/ResizablePanel";
import { StatusBar } from "./app/StatusBar";
import { Sidebar, type NavTarget } from "./app/Sidebar";
import { Chat, NoProject } from "./app/Chat";
import { UsageDialog } from "./app/UsageDialog";
import { TaskBoard } from "./app/TaskBoard";
import { Settings } from "./app/Settings";
import { Toasts } from "./ui/toast";
import { Agents } from "./app/Agents";
import * as Pages from "./app/SettingsPages";
import { matches, comboOf } from "./state/keys";
import { Connections } from "./app/Connections";
import { Appearance } from "./app/Appearance";
import { parseSharedJson, ProjectGraph, SharedJsonSettings, SharedRules, SharedSkills } from "./app/ProjectSettings";

const Editor = lazy(() => import("./app/Editor"));
const Terminal = lazy(() => import("./app/Terminal"));
type Panels = import("./app/Editor").Panels;

export default function App() {
  const prefs = usePrefs();
  const [splash, setSplash] = useState(() => { const p = loadPrefs(); return p.launchAnimation && !p.reduceMotion; });
  const [nav, setNav] = useState<NavTarget>("chat");
  // Settings es una ventana emergente: detrás sigue la vista desde la que se abrió.
  const under = useRef<NavTarget>("chat");
  if (nav !== "settings") under.current = nav;
  const view = under.current;
  const [settingsPage, setSettingsPage] = useState("Connections");
  const [mode, setMode] = useState<"chat" | "editor">(() => (loadPrefs().startMode === "editor" && loadPrefs().openLast && loadCurrent() ? "editor" : "chat"));
  const [editorOpened, setEditorOpened] = useState(() => loadPrefs().startMode === "editor");
  const [modes, setAccess] = useState<Partial<Record<ProviderId, AgentAccess>>>({});
  const [workspaces, setWorkspaces] = useState<Record<string, Workspace>>({});
  const [taskBoard, setTaskBoard] = useState(false);
  const [chatTerminal, setChatTerminal] = useState(false);
  const chatTerminalButton = useRef<HTMLButtonElement>(null);
  const [composing, setComposing] = useState(false);
  const [panels, setPanels] = useState<Panels>(() => ({ explorer: true, terminal: false, agent: window.innerWidth >= 1180 }));
  const [tasks, setTasks] = useState(loadTasks);
  const lastSavedTasks = useRef(tasks);
  const [taskStorageError, setTaskStorageError] = useState(false);
  const [project, setProject] = useState<Project | null>(() => (loadPrefs().openLast ? loadCurrent() : null));
  const [recent, setRecent] = useState<Project[]>(loadRecent);
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null);
  const [user, setUser] = useState("you");
  const [collapsed, setCollapsed] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [trusted, setTrusted] = useState<Record<string, string>>(loadTrusted);
  const [snapshot, setSnapshot] = useState<{ path: string; config: ProjectConfig } | null>(null);
  const config = snapshot?.path === project?.path ? snapshot?.config : undefined;
  const [personalSkills, setPersonalSkills] = useState<[string, boolean][]>([]);
  const enabledSkills = personalSkills.filter(([, active]) => active);
  const refreshPersonalSkills = useCallback(async () => setPersonalSkills(await listPersonalSkills()), []);
  const configFp = config?.fingerprint ?? null;
  const fileText = (path: string) => config?.files.find((file) => file.file === path)?.content;
  const hasRules = config?.files.some((file) => file.file === sharedRulesPath) === true;
  const servers = parseSharedJson(fileText(sharedMcpPath));
  const hasMcp = config?.files.some((file) => file.file === sharedMcpPath) === true;
  const hasHooks = config?.files.some((file) => file.file === sharedHooksPath) === true;
  const hasPlugins = config?.files.some((file) => file.file === sharedPluginsPath) === true;
  const skills = (config?.files ?? []).filter((file) => file.file.startsWith(`${sharedSkillsPath}/`)).map(({ file, content }) => ({
    name: file.slice(sharedSkillsPath.length + 1, -"/SKILL.md".length),
    content,
    ready: !!content.trim(),
  }));
  const hasSharedConfig = hasRules || hasMcp || hasHooks || hasPlugins || skills.length > 0 || config?.problem?.startsWith(".phobos/") === true;
  const storedFp = project ? trusted[project.path] : undefined;
  const trust = configFp === null ? "checking" : !storedFp ? "no" : storedFp === configFp ? "yes" : "changed";
  const access: Record<ProviderId, AgentAccess> = {
    claude: modes.claude === "plan" || trust === "yes" ? modes.claude ?? "edit" : "standard",
    codex: modes.codex ?? (trust === "yes" ? "auto" : "edit"),
    opencode: modes.opencode ?? "edit",
    command: modes.command ?? "edit",
  };
  if (access.codex === "auto" && trust !== "yes") access.codex = "edit";
  const agents = useAgent();
  const [activeChats, setActiveChats] = useState<Record<string, string>>({});
  const recentChats = project ? projectChats(agents.chats, project.path) : [];
  const chatKey = project ? activeChats[project.path] ?? recentChats[0]?.[0] ?? project.path : "";
  const chat = agents.chats[chatKey] || emptyChat;
  const projectPath = project?.path;
  const projectTasks = tasks.filter((task) => task.project === projectPath);
  const activeProject = useRef(projectPath);
  activeProject.current = projectPath;
  const workspace = (projectPath && workspaces[projectPath]) || emptyWorkspace;
  const updateWorkspace = useCallback((update: (workspace: Workspace) => Workspace) => {
    if (projectPath) setWorkspaces((all) => ({ ...all, [projectPath]: update(all[projectPath] ?? emptyWorkspace) }));
  }, [projectPath]);
  const dirty = useRef(false);
  dirty.current = Object.values(workspaces).some((s) => s.files.some((file) => file.text !== file.saved));

  useEffect(() => {
    const off = getCurrentWindow().onCloseRequested((event) => {
      if (dirty.current && !window.confirm(t("Close Phobos and discard unsaved edits?"))) event.preventDefault();
    });
    return () => { void off.then((unlisten) => unlisten(), () => {}); };
  }, []);

  const [signingIn, setSigningIn] = useState<ProviderId | null>(null);
  const rescan = useCallback(async () => {
    setProviders(null);
    const list = await detectProviders();
    setProviders(list);
    return list;
  }, []);

  useEffect(() => { localUser().then(setUser); rescan(); }, [rescan]);
  useEffect(() => { void refreshPersonalSkills().catch(() => {}); }, [refreshPersonalSkills]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matches(e, comboOf(prefs, "mode"))) { e.preventDefault(); setNav("chat"); setTaskBoard(false); setMode((m) => { if (m === "chat") setEditorOpened(true); return m === "chat" ? "editor" : "chat"; }); }
      else if (matches(e, comboOf(prefs, "terminal")) && projectPath) { e.preventDefault(); setNav("chat"); setTaskBoard(false); setEditorOpened(true); setMode("editor"); setPanels((p) => ({ ...p, terminal: !p.terminal })); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [prefs, projectPath]);

  useEffect(() => { setTasks((current) => settleTasks(current, agents.chats)); }, [agents.chats]);
  useEffect(() => {
    if (tasks === lastSavedTasks.current) return;
    try {
      saveTasks(tasks);
      lastSavedTasks.current = tasks;
      setTaskStorageError(false);
    } catch {
      setTaskStorageError(true);
    }
  }, [tasks]);

  const turnRunning = recentChats.some(([, c]) => !!c.turnId) || projectTasks.some((task) => task.status === "running");
  // Revalidar la confianza después de cada turno.
  useEffect(() => {
    let active = true;
    // La lectura en curso no revoca la aprobación. Rust comprueba la huella antes de cada envío.
    if (projectPath) projectConfig(projectPath).then(
      (config) => { if (active) setSnapshot({ path: projectPath, config }); },
      () => { if (active) setSnapshot({ path: projectPath, config: { files: [], fingerprint: "", problem: "Could not read the project configuration" } }); },
    );
    return () => { active = false; };
  }, [projectPath, turnRunning, mode, nav]);

  const use = (path: string) => { const r = openProject(path); setProject(r.current); setRecent(r.recent); setNav("chat"); setTaskBoard(false); };
  const openChat = (key: string) => { if (project) setActiveChats((current) => ({ ...current, [project.path]: key })); setMode("chat"); setNav("chat"); setTaskBoard(false); };
  const newChat = () => openChat(`chat:${crypto.randomUUID()}`);
  const deleteChat = (key: string) => {
    if (agents.chats[key]?.turnId || !window.confirm(t("Delete this chat and its local history?"))) return;
    agents.removeChat(key);
    if (key === chatKey) newChat();
  };
  const pickFolder = async () => { const dir = await openDialog({ directory: true, title: t("Open a project"), defaultPath: loadPrefs().projectsFolder || undefined }); if (typeof dir === "string") use(dir); };
  const go = (t: NavTarget) => {
    if (t === "settings") { setNav(t); return; }
    if (t === "integrations") { setSettingsPage("Graph"); setNav("settings"); return; }
    if (t === "board") { setNav("chat"); setTaskBoard(true); return; }
    setTaskBoard(false);
    if (t === "chat") setMode("chat");
    setNav(t);
  };

  async function editShared(path: string, load: (project: string) => Promise<DiskDocument>, imported?: string) {
    if (!projectPath) return;
    const doc = await load(projectPath);
    if (activeProject.current !== projectPath) return;
    if (path !== sharedRulesPath && imported && (doc.revision || workspace.files.some((file) => file.path === path))) {
      throw new Error(t("{0} already exists or is open in the editor.", path));
    }
    updateWorkspace((s) => {
      const current = s.files.find((file) => file.path === path);
      const draft = current ?? { ...doc, saved: doc.text, path };
      let text = draft.text;
      if (imported && text !== imported && !text.endsWith(`\n\n${imported}`)) {
        text = [text, imported].filter((part) => part.trim()).join("\n\n");
      }
      const edited = text === draft.text ? draft : { ...draft, text, draftVersion: (draft.draftVersion ?? 0) + 1 };
      const files = current ? s.files.map((file) => file.path === path ? edited : file) : [...s.files, edited];
      return { active: path, files };
    });
    setEditorOpened(true);
    setMode("editor");
    setNav("chat");
    setTaskBoard(false);
  }

  if (splash) return <Splash onDone={() => setSplash(false)} />;

  const placeholder = view === "workspaces" || view === "agents";
  const showingEditor = view === "chat" && mode === "editor" && !taskBoard;
  const onTrust = (reviewed: ProjectConfig) => {
    if (project) {
      setTrusted(trustProject(project.path, reviewed.fingerprint));
      setSnapshot({ path: project.path, config: reviewed });
    }
  };
  const running: Partial<Record<ProviderId, number>> = {};
  for (const c of Object.values(agents.chats)) if (c.turnId && c.lastTurn && !publishingGit(c)) running[c.lastTurn.provider] = (running[c.lastTurn.provider] ?? 0) + 1;
  const connected = providers?.filter(isReady).length ?? 0;
  const openSettings = (page: string) => { setSettingsPage(page); setNav("settings"); };
  const pageProps: Pages.PageProps = { providers, user, projectPath, projectName: project?.name, go: setSettingsPage, pickFolder, signIn: setSigningIn };
  const page = () => {
    switch (settingsPage) {
      case "Overview": return <Pages.Overview {...pageProps} />;
      case "Language & region": return <Pages.Language />;
      case "Startup": return <Pages.Startup />;
      case "Models & defaults": return <Pages.Models {...pageProps} />;
      case "Usage & limits": return <Pages.Usage />;
      case "Project settings": return <Pages.ProjectPage {...pageProps} />;
      case "Projects folder": return <Pages.ProjectsFolder {...pageProps} />;
      case "Font & theme": case "Terminal": case "Keybindings": return <Pages.EditorTerminal />;
      case "Profile": return <Pages.Profile {...pageProps} />;
      case "Sign-in methods": return <Pages.SignIn {...pageProps} />;
      case "About & updates": return <Pages.About {...pageProps} />;
      case "Logs": return <Pages.Logs />;
      case "Reset": return <Pages.Reset />;
      case "Data & cache location": return <Pages.DataLocation />;
      default: return <Pages.Developer />;
    }
  };
  return (
    <>
      {nav === "settings" && (
      <Settings page={settingsPage} setPage={setSettingsPage} back={() => setNav(view)}>
        {settingsPage === "Connections" ? <Connections providers={providers} user={user} rescan={rescan} signIn={setSigningIn} />
          : settingsPage === "Appearance" ? <Appearance />
          : settingsPage === "Rules" ? <SharedRules key={projectPath} project={projectPath} exists={hasRules} content={fileText(sharedRulesPath)} edit={(imported) => editShared(sharedRulesPath, openRules, imported)} />
          : settingsPage === "Skills" ? <SharedSkills key={projectPath} project={projectPath} skills={skills} personalSkills={personalSkills} refreshPersonalSkills={refreshPersonalSkills}
              edit={(name, imported) => editShared(`${sharedSkillsPath}/${name}/SKILL.md`, (project) => openSkill(project, name), imported)} />
          : settingsPage === "MCP servers" ? <SharedJsonSettings key={`mcp:${projectPath}`} kind="mcp" project={projectPath} exists={hasMcp} content={fileText(sharedMcpPath)} edit={(imported) => editShared(sharedMcpPath, openMcp, imported)} />
          : settingsPage === "Hooks" ? <SharedJsonSettings key={`hooks:${projectPath}`} kind="hooks" project={projectPath} exists={hasHooks} content={fileText(sharedHooksPath)} edit={(imported) => editShared(sharedHooksPath, openHooks, imported)} />
          : settingsPage === "Plugins" ? <SharedJsonSettings key={`plugins:${projectPath}`} kind="plugins" project={projectPath} exists={hasPlugins} content={fileText(sharedPluginsPath)} edit={(imported) => editShared(sharedPluginsPath, openPlugins, imported)} />
          : settingsPage === "Graph" || settingsPage === "Git" ? <ProjectGraph key={projectPath} project={projectPath} />
          : page()}
      </Settings>
      )}
    <div className="workspace-frame">
    <div className="app-shell">
      {!showingEditor && <Sidebar openSettings={openSettings} skillCount={skills.length + enabledSkills.length} servers={Array.isArray(servers) ? servers.length : undefined} connected={connected} active={taskBoard ? "board" : view} go={go} user={prefs.profileName.trim() || user} project={project} recent={recent} openRecent={(p) => use(p.path)}
        chats={recentChats.map(([key, item]) => ({ key, title: chatTitle(item), running: !!item.turnId }))} activeChat={chatKey} newChat={newChat} openChat={openChat} deleteChat={deleteChat}
        collapsed={collapsed} setCollapsed={setCollapsed} overlay={overlay} setOverlay={setOverlay} side={prefs.sidebar} />}
      <div className="main-col">
        <header className="topbar">
          {taskBoard && project ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text-primary)" }}>{t("Task board")}</span>
              <span className="tabular-nums" style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Active tasks: {0}", projectTasks.filter((task) => task.status !== "done").length)}</span>
              <span className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>{project.name}</span>
            </div>
          ) : project ? (
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              {showingEditor && <Mark />}
              <span className="font-mono" style={{ fontSize: 12, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tildePath(project.path, user)}</span>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("No project open")}</div>
          )}
          <div role="tablist" aria-label={t("Workspace mode")} className="segmented">
            {(["chat", "editor"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={!placeholder && !taskBoard && mode === m} type="button" className="segmented-item"
                onClick={() => { setMode(m); if (m === "editor") setEditorOpened(true); setNav("chat"); setTaskBoard(false); }}>
                {m === "chat" ? t("Chat") : t("Editor")}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            {showingEditor && project && (
              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                {([["explorer", "Toggle explorer", "panel-left"], ["terminal", "Toggle terminal", "terminal"], ["agent", "Toggle agent panel", "bot"]] as const).map(([key, label, icon]) => (
                  <button key={key} type="button" aria-label={t(label)} aria-pressed={panels[key]} className="btn btn-ghost btn-icon"
                    style={{ width: 28, height: 28, ...(panels[key] ? { background: "var(--surface-high)", color: key === "agent" ? "var(--on-accent-subtle)" : "var(--text-primary)" } : {}) }}
                    onClick={() => setPanels((p) => ({ ...p, [key]: !p[key] }))}><Icon name={icon} /></button>
                ))}
              </div>
            )}
            {view === "chat" && !showingEditor && !taskBoard && project && (
              <>
                <button ref={chatTerminalButton} type="button" className="btn btn-secondary btn-icon" aria-label={t("Terminal")} aria-pressed={chatTerminal} title={t("Terminal")}
                  onClick={() => setChatTerminal((open) => !open)}><Icon name="terminal" /></button>
                <button type="button" className="btn btn-secondary" onClick={() => go("board")}>{t("Task board")}</button>
              </>
            )}
            {taskBoard && project && (
              <button type="button" className="btn btn-primary" onClick={() => setComposing(true)}><Icon name="plus" /><span>{t("New task")}</span></button>
            )}
          </div>
        </header>
        {view === "agents" ? <Agents providers={providers} running={running} openChat={() => { setMode("chat"); setNav("chat"); }}
            viewLogs={() => { setSettingsPage("Logs"); setNav("settings"); }} configure={() => { setSettingsPage("Connections"); setNav("settings"); }} />
          : view === "workspaces" ? <NoProject title={t("Workspaces")} recent={recent} user={user} open={pickFolder} openRecent={(p) => use(p.path)} />
          : taskBoard && project ? <TaskBoard key={project.path} project={project.path} tasks={projectTasks} chats={agents.chats} providers={providers}
            storageError={taskStorageError} composing={composing} setComposing={setComposing} reviewRequired={hasSharedConfig && trust !== "yes"} onTrust={onTrust}
            add={(prompt, provider) => {
              const task = { id: crypto.randomUUID(), project: project.path, prompt, provider, status: "queued" } as const;
              setTasks((current) => [...current, task]);
            }}
            run={(task) => {
              setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status: "running", output: undefined, error: undefined } : item));
              void agents.send(project.path, { provider: task.provider, prompt: task.prompt }, "plan", storedFp, false, task.id);
            }}
            stop={(task) => agents.stop(taskChatKey(task.id))}
            complete={(task) => setTasks((current) => current.map((item) => item.id === task.id && item.status === "review" ? { ...item, status: "done" } : item))} />
          : showingEditor ? null
          : <div className="chat-workspace">
            <div className="chat-content">
              <Chat key={chatKey} project={project} recent={recent} user={user} providers={providers} open={pickFolder} openSettings={openSettings}
                access={access} setAccess={(provider, value) => setAccess((modes) => ({ ...modes, [provider]: value }))}
                agent={{ chat, trust, hasSharedConfig, skills: [...enabledSkills.map(([name]) => `personal:${name}`), ...skills.filter((skill) => skill.ready).map((skill) => skill.name)],
                  onTrust,
                  send: (request, value) => project && agents.send(project.path, request, value, storedFp, false, undefined, chatKey),
                  removeFollowUp: (id) => agents.removeFollowUp(chatKey, id),
                  resumeFollowUps: () => agents.resumeFollowUps(chatKey),
                  stop: () => project && agents.stop(chatKey),
                  retry: (value) => project && agents.retry(project.path, value, storedFp, chatKey) }} openRecent={(p) => use(p.path)} />
            </div>
            {chatTerminal && projectPath && <ResizablePanel as="section" label={t("Integrated terminal")} className="terminal-panel" edge="left" min={240} max={760} maxPercent={60}>
              <Suspense fallback={<div role="status">{t("Loading terminal…")}</div>}>
                <Terminal key={projectPath} project={projectPath} close={() => { setChatTerminal(false); chatTerminalButton.current?.focus(); }} />
              </Suspense>
            </ResizablePanel>}
          </div>}
        {editorOpened && <div className="editor-host" hidden={!showingEditor}>
          <Suspense fallback={<div className="editor-welcome" role="status">{t("Loading editor…")}</div>}>
            <Editor key={projectPath} project={project} workspace={workspace} update={updateWorkspace} openProject={pickFolder} recent={recent} user={user} openRecent={(p) => use(p.path)} goChat={() => setMode("chat")}
              panels={panels} setPanels={setPanels} chat={chat}
              ask={(prompt) => {
                const provider = chat.lastTurn?.provider ?? "claude";
                if (project) void agents.send(project.path, { provider, prompt }, access[provider], storedFp, false, undefined, chatKey);
              }}
              stop={() => project && agents.stop(chatKey)}
              removeFollowUp={(id) => agents.removeFollowUp(chatKey, id)} resumeFollowUps={() => agents.resumeFollowUps(chatKey)} />
          </Suspense>
        </div>}
      </div>
    </div>
      {view === "chat" && !taskBoard && <StatusBar key={projectPath} path={projectPath}
        locked={turnRunning || workspace.files.some((file) => file.text !== file.saved)}
        terminal={showingEditor ? panels.terminal : chatTerminal}
        toggleTerminal={() => showingEditor ? setPanels((p) => ({ ...p, terminal: !p.terminal })) : setChatTerminal((open) => !open)}
        active={Object.values(running).reduce((sum, count) => sum + count, 0)} connected={connected}
        openLogs={() => openSettings("Logs")} openAgents={() => go("agents")} openConnections={() => openSettings("Connections")} />}
    </div>
      {nav !== "settings" && <Toasts />}
      {agents.doctor && <dialog className="dialog" aria-label={t("Claude Code doctor")} style={{ width: "90vw", maxWidth: 900 }}
        ref={(node) => { if (node && !node.open) node.showModal(); }} onClose={agents.closeDoctor}>
        <div className="terminal-panel" style={{ height: "70vh" }}>
          <Suspense fallback={<span role="status">{t("Starting Claude Code…")}</span>}>
            <Terminal doctor project={t("Claude Code doctor") + " · ~"} close={agents.closeDoctor} />
          </Suspense>
        </div>
      </dialog>}
      {signingIn && <dialog className="dialog" aria-label={t("Sign in to {0}", providerNames[signingIn])} style={{ width: "90vw", maxWidth: 900 }}
        ref={(node) => { if (node && !node.open) node.showModal(); }} onClose={() => { setSigningIn(null); void rescan(); }}>
        <div className="terminal-panel" style={{ height: "70vh" }}>
          <Suspense fallback={<span role="status">{t("Starting {0}…", providerNames[signingIn])}</span>}>
            <Terminal login={signingIn} project={t("Sign in to {0}", providerNames[signingIn]) + " · ~"} close={() => { setSigningIn(null); void rescan(); }} />
          </Suspense>
        </div>
      </dialog>}
      {agents.usageProvider && <UsageDialog key={agents.usageProvider} provider={agents.usageProvider} onClose={agents.closeUsage} />}
    </>
  );
}
