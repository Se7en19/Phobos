import { t } from "@/state/i18n";
import { copyText, openContextMenu } from "../ui/ContextMenu";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import { modelEffort, useModelCatalog } from "./ModelPicker";
import { updatePrefs, usePrefs } from "../state/prefs";
import { TrustDialog } from "./TrustDialog";
import { nextMode } from "./AgentMenus";
import { AIContextMeter, formatTokens } from "@/components/ui/kokonut-ai-context-meter";
import AIComposer from "@/components/ui/ai-prompt-composer-with-model-selector";
import { Popover } from "../ui/Popover";
import { Viewer } from "../ui/Viewer";
import { FollowUps } from "./FollowUps";
import { toast } from "../ui/toast";
import { saveImage, searchFiles, providerNames, isReady, type ProjectConfig, type AgentAccess, type ProviderId, type ProviderStatus } from "../ipc";
import { tildePath, type Project } from "../state/projects";
import type { ChatState, TurnRequest } from "../state/chat";
import { cacheLeft, canSteer, expandPastedText, mentionedSkill, preservesPastedMarkers, publishingGit, skillLabel } from "../state/chat";
import { gitPublishRequest } from "../state/git";

export const chatProviders: ProviderId[] = ["claude", "codex", "opencode", "command"];
export type Agent = { chat: ChatState; trust: "yes" | "no" | "changed" | "checking"; hasSharedConfig: boolean; skills: string[]; onTrust: (config: ProjectConfig) => void; send: (request: TurnRequest, access: AgentAccess) => void; stop: () => void; fresh: () => void; retry: (access: AgentAccess) => void; removeFollowUp: (id: string) => void; resumeFollowUps: () => void };
export type AccessModes = Record<ProviderId, AgentAccess>;

const rel = (project: Project, f: string) => (f.startsWith(`${project.path}/`) ? f.slice(project.path.length + 1) : f);
const baseName = (f: string) => f.slice(f.lastIndexOf("/") + 1);

export function Composer({ project, recent, user, providers, agent, access, setAccess, openProject, pickFolder, openSettings }: {
  project: Project; recent: Project[]; user: string; providers: ProviderStatus[] | null; agent: Agent; access: AccessModes; setAccess: (provider: ProviderId, value: AgentAccess) => void;
  openProject: (p: Project) => void; pickFolder: () => void; openSettings: (page: string) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [pasted, setPasted] = useState<{ path: string; url: string }[]>([]);
  const [preview, setPreview] = useState<string>();
  const [pastedText, setPastedText] = useState<Record<string, string>>({});
  const pasteNumber = useRef(0);
  const [askTrust, setAskTrust] = useState(false);
  const [planPath, setPlanPath] = useState("");
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [activeOption, setActiveOption] = useState(0);
  const [search, setSearch] = useState<{ path: string; directory: boolean }[]>([]);
  const [searchError, setSearchError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = area.current;
    if (!input || CSS.supports("field-sizing: content")) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [text]);
  const last = agent.chat.lastTurn;
  const prefs = usePrefs();
  const readyId = (id: string) => !!providers?.some((p) => p.id === id && isReady(p));
  const chosen = prefs.composer ?? {};
  const chosenProvider = chatProviders.find((id) => id === chosen.provider && readyId(id));
  const provider = chosenProvider ?? last?.provider ?? chatProviders.find((id) => id === prefs.defaultChat && readyId(id)) ?? chatProviders.find((id) => readyId(id)) ?? "claude";
  const info = providers?.find((p) => p.id === provider);
  const ready = !!info && isReady(info);
  const auto = chosen.auto ?? (last?.provider === provider && last.modelBeforeAuto !== undefined);
  const model = chosen.models?.[provider] ?? (last?.provider === provider ? last.modelBeforeAuto ?? last.model : undefined) ?? prefs.models[provider]?.model ?? "";
  const catalog = useModelCatalog();
  const effort = modelEffort(prefs, provider, model, catalog);
  const claude = provider === "claude";
  const trusted = agent.trust === "yes";
  const handoff = !!last && last.provider !== provider;
  const streaming = !!agent.chat.turnId;
  // La caché de Claude vence a la hora; el reloj solo corre mientras haya una sesión que vigilar.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!agent.chat.sessionId) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [agent.chat.sessionId, agent.chat.updatedAt]);
  const cache = cacheLeft(agent.chat, now);
  const publishing = publishingGit(agent.chat);
  const git = !files.length && !pasted.length && gitPublishRequest(text);
  const localCommand = !files.length && !pasted.length && ["/usage", "/doctor"].includes(text.trim());
  const skill = mentionedSkill(text, agent.skills);
  // Claude lee lo que se le mande a medio turno; el resto de los casos espera en la cola.
  const steering = streaming && !git && !localCommand && canSteer(agent.chat, { provider, prompt: text.trim(), skill });
  const canSee = provider !== "command";
  const canSend = (ready || !!git || localCommand) && !(streaming && git) && text.trim().length > 0 && (canSee || !pasted.length);
  const before = text.slice(0, cursor);
  const slash = before.match(/(?:^|\s)\/([^\s/]*)$/);
  const mention = before.match(/(?:^|\s)@([^\s@]*)$/);
  const trigger = !dismissed ? slash ? { kind: "slash" as const, query: slash[1], start: cursor - slash[1].length - 1 } : mention ? { kind: "mention" as const, query: mention[1], start: cursor - mention[1].length - 1 } : null : null;
  const query = trigger?.query ?? "";
  const kind = trigger?.kind;
  useEffect(() => {
    if (kind !== "mention") return;
    let live = true;
    setSearch([]); setSearchError("");
    const timer = setTimeout(() => { void searchFiles(project.path, query).then((items) => { if (live) setSearch(items); }, (e) => { if (live) setSearchError(String(e)); }); }, 120);
    return () => { live = false; clearTimeout(timer); };
  }, [kind, query, project.path]);
  useEffect(() => { setActiveOption(0); }, [kind, query]);
  const commands = [
    { label: "/doctor", detail: t("Check Claude Code installation and user settings"), action: "/doctor" },
    { label: "/usage", detail: t("Usage limits"), action: "/usage" },
    { label: "/commit", detail: t("Commit changes locally"), action: "/commit" },
    { label: "/push", detail: t("Publish existing commits"), action: "/push" },
    { label: "/commit-push", detail: t("Commit and publish changes"), action: "/commit-push" },
    ...["Overview", "Appearance", "Connections", "Models & defaults", "Usage & limits", "Skills", "Plugins", "MCP servers", "Hooks", "Rules", "Project settings"].map((page) => ({ label: t(page), detail: t("Settings"), action: `settings:${page}` })),
    ...agent.skills.map((name) => ({ label: `/${skillLabel(name)}`, detail: name.startsWith("personal:") ? t("Personal skill") : agent.trust === "yes" ? t("Project skill") : t("Trust project to use"), action: `skill:${name}` })),
  ];
  // Al inicio del prompt salen comandos y skills; a media frase, solo las skills que coinciden por nombre.
  const matches = !trigger?.start
    ? commands.filter((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.toLowerCase()))
    : commands.filter((item) => item.action.startsWith("skill:") && item.label.toLowerCase().includes(query.toLowerCase()));
  const options = kind === "slash" ? matches : search.map((entry) => ({ label: entry.path, detail: entry.directory ? t("Folder") : t("File"), action: entry.path }));
  // Una ruta escrita a media frase ("cd /tmp") no abre un menú vacío.
  const menu = trigger && !(kind === "slash" && trigger.start && !options.length);
  useEffect(() => { document.getElementById(`composer-option-${activeOption}`)?.scrollIntoView({ block: "nearest" }); }, [activeOption]);

  function openUsage(rest: string) {
    setText(rest); setCursor(0); setDismissed(true);
    agent.send({ provider, prompt: "/usage" }, access[provider]);
  }

  function chooseOption(index: number) {
    const item = options[index];
    if (!item || !trigger) return;
    if (trigger.kind === "slash" && item.action.startsWith("settings:")) { setDismissed(true); openSettings(item.action.slice(9)); return; }
    if (trigger.kind === "slash" && item.action.startsWith("skill:") && agent.trust !== "yes" && !item.action.startsWith("skill:personal:")) { setDismissed(true); setAskTrust(true); return; }
    if (item.action === "/usage") return openUsage(text.slice(cursor).trimStart());
    const replacement = trigger.kind === "mention" ? `@${/\s/.test(item.action) ? `"${item.action}"` : item.action} `
      : item.action.startsWith("skill:") ? `${item.label} ` : item.action.startsWith("/") ? item.action : "";
    const next = text.slice(0, trigger.start) + replacement + text.slice(cursor);
    if (!preservesPastedMarkers(text, next, pastedText)) return;
    setText(next); setDismissed(true);
    const nextCursor = trigger.start + replacement.length;
    setCursor(nextCursor);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(nextCursor, nextCursor); });
  }
  // Solo se avisa cuando algo falla; con el proveedor listo no hay texto.
  const status = publishing ? t("Running Git…")
    : streaming || git || localCommand ? ""
    : providers === null ? t("Checking providers…")
    : info?.binary && !info.chat_supported ? t("Chat requires OpenCode 2.5.1 or a newer 2.x release")
    : !canSee && pasted.length ? t("Choose a model that can read images or remove the images.")
    : ready ? ""
    : t("{0} is not available", providerNames[provider]);

  // Adjuntar = referenciar la ruta (relativa al proyecto si cae dentro) en el mensaje; no se copia nada.
  async function attach() {
    const picked = await openDialog({ multiple: true, title: t("Reference files"), defaultPath: project.path });
    const added = Array.isArray(picked) ? picked : picked ? [picked] : [];
    if (added.length) setFiles((current) => [...new Set([...current, ...added])]);
    area.current?.focus();
  }

  // Pegar una imagen la guarda y la adjunta; el texto pegado sigue su camino normal.
  async function onPaste(e: React.ClipboardEvent) {
    const images = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      const content = e.clipboardData.getData("text/plain");
      const lines = content.split("\n").length;
      if (lines < 5 && content.length < 1000) return;
      e.preventDefault();
      const input = e.currentTarget as HTMLTextAreaElement;
      const marker = `[#${++pasteNumber.current} +${lines}]`;
      const start = input.selectionStart, end = input.selectionEnd;
      const next = text.slice(0, start) + marker + text.slice(end);
      if (!preservesPastedMarkers(text, next, pastedText)) return toast(t("Select the whole pasted text marker to replace it"), "error");
      setPastedText((current) => ({ ...current, [marker]: content }));
      setText(next);
      requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + marker.length, start + marker.length); });
      return;
    }
    e.preventDefault();
    if (!canSee) return toast(t("{0} cannot read images. Pick another model", providerNames[provider]), "error");
    if (pasted.length + images.length > 6) return toast(t("Attach at most 6 images per message"), "error");
    for (const file of images) {
      try { const path = await saveImage(file); setPasted((c) => [...c, { path, url: URL.createObjectURL(file) }]); }
      catch (err) { toast(String(err), "error"); }
    }
  }
  const dropImage = (path: string) => { setPreview(undefined); setPasted((c) => { c.filter((x) => x.path === path).forEach((x) => URL.revokeObjectURL(x.url)); return c.filter((x) => x.path !== path); }); };

  function submit() {
    if (!canSend) return;
    if (skill && !skill.startsWith("personal:") && agent.trust !== "yes") return setAskTrust(true);
    const expanded = expandPastedText(text, pastedText).trim();
    const refs = files.map((f) => rel(project, f)).map((r) => (/\s/.test(r) ? `"${r}"` : r)).map((r) => (claude ? `@${r}` : r)).join(" ");
    agent.send({ provider, prompt: refs ? `${refs}\n\n${expanded}` : expanded, model: auto ? undefined : model.trim() || undefined, modelBeforeAuto: auto ? model : undefined, effort: auto ? undefined : effort, shown: { text: text.trim(), files, pasted: pastedText }, images: canSee && pasted.length ? pasted.map((x) => x.path) : undefined, planPath: handoff ? planPath.trim() || undefined : undefined, skill },
      access[provider]);
    setPreview(undefined); pasted.forEach((x) => URL.revokeObjectURL(x.url)); setPasted([]);
    setText(""); setPastedText({}); setFiles([]); setPlanPath("");
  }

  return (
    <section aria-label={t("Task composer")} className="composer-wrap">
      {(claude || agent.hasSharedConfig) && !trusted && agent.trust !== "checking" && (
        <div className="chat-col banner" role="status" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 500 }}>{agent.trust === "changed" ? t("Project settings changed since you trusted them") : t("Review project settings")}</div>
            <div style={{ fontSize: 12, marginTop: 2, color: "var(--text-secondary)" }}>{t("Review the project configuration before enabling it.")}</div>
          </div>
          <button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={() => setAskTrust(true)}>{t("Trust project")}</button>
        </div>
      )}
      {askTrust && <TrustDialog path={project.path} onTrust={agent.onTrust} onClose={() => setAskTrust(false)} />}
      {preview && <Viewer kind="image" title={t("Pasted image")} onClose={() => setPreview(undefined)}><img className="viewer-img" src={preview} alt={t("Pasted image")} /></Viewer>}
      {cache && cache.left <= 0 && !streaming && (
        <div className="chat-col banner banner-info" role="status" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12 }}>{t("The cache expired: your next message re-reads about {0} tokens. A fresh session carries a short summary instead.", formatTokens(cache.tokens))}</div>
          <button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={agent.fresh}>{t("Continue with a summary")}</button>
        </div>
      )}
      <div className="chat-col"><FollowUps chat={agent.chat} remove={agent.removeFollowUp} resume={agent.resumeFollowUps} /></div>
      <div className="chat-col tray">
        {menu && <div className="composer-suggestions" role="listbox" id="composer-suggestions" aria-label={kind === "slash" ? t("Slash commands") : t("Project files")}>
          <div className="composer-suggestions-title">{kind === "slash" ? t("Slash commands") : t("Project files and folders")}</div>
          {options.length ? options.map((item, index) => <button type="button" role="option" id={`composer-option-${index}`} aria-selected={index === Math.min(activeOption, options.length - 1)} key={`${item.detail}:${item.action}`} onMouseDown={(e) => e.preventDefault()} onClick={() => chooseOption(index)}><span>{item.label}</span><small>{item.detail}</small></button>) : <div className="composer-suggestions-empty">{searchError || (kind === "mention" ? t("No matching files or folders") : t("No matching commands"))}</div>}
        </div>}
        {(files.length > 0 || pasted.length > 0) && (
          <ul className="tray-files" aria-label={t("Attachments")}>
            {pasted.map((x, i) => (
              <li key={x.path} className="tray-file" title={t("Pasted image")} onContextMenu={(e) => openContextMenu(e, [{ label: t("Preview image {0}", i + 1), onSelect: () => setPreview(x.url) }, { label: t("Remove image {0}", i + 1), danger: true, onSelect: () => dropImage(x.path) }])}>
                <button type="button" className="tray-image-open" aria-label={t("Preview image {0}", i + 1)} onClick={() => setPreview(x.url)}><img src={x.url} alt="" /><span>{t("Image {0}", i + 1)}</span></button>
                <button type="button" aria-label={t("Remove image {0}", i + 1)} onClick={() => dropImage(x.path)}><Icon name="x" size={12} /></button>
              </li>
            ))}
            {files.map((f) => (
              <li key={f} className="tray-file" title={rel(project, f)} onContextMenu={(e) => openContextMenu(e, [{ label: t("Copy path"), onSelect: () => copyText(f) }, { label: t("Remove {0}", baseName(f)), danger: true, onSelect: () => setFiles((c) => c.filter((x) => x !== f)) }])}>
                <Icon name={/\.pdf$/i.test(f) ? "file-text" : "file-code"} size={14} />
                <span>{baseName(f)}</span>
                <button type="button" aria-label={t("Remove {0}", baseName(f))} onClick={() => setFiles((c) => c.filter((x) => x !== f))}><Icon name="x" size={12} /></button>
              </li>
            ))}
          </ul>
        )}
        {handoff && (
          <div className="tray-handoff">
            <span>{t("Recent messages will be sent to {0}.", providerNames[provider])}</span>
            <input className="btn btn-secondary" type="text" aria-label={t("Optional project plan path")} placeholder={t("docs/plans/… (optional)")} value={planPath} maxLength={1024} onChange={(e) => setPlanPath(e.target.value)} />
          </div>
        )}
        <AIComposer
          onAttach={attach} canSend={canSend} onSubmit={submit} queue={streaming && !localCommand && !steering}
          onStop={streaming ? agent.stop : undefined} publishing={publishing}
          onDictate={(value) => { setText((draft) => draft ? `${draft} ${value}` : value); area.current?.focus(); }}
          mode={{ provider, access: access[provider], trusted, busy: streaming, review: () => setAskTrust(true), change: (value) => setAccess(provider, value) }}
          model={{ provider, model, catalog, auto, setAuto: (value: boolean) => updatePrefs({ composer: { ...chosen, auto: value } }), prefs, updatePrefs, ready: readyId, disabled: streaming,
            pick: (p, m) => updatePrefs({ composer: { provider: p, auto: false, models: { ...chosen.models, [p]: m } } }) }}
          input={{
            id: "composer", ref: area, value: text, "aria-autocomplete": "list",
            ...(streaming && { placeholder: provider === "claude" ? t("Send a message to guide the agent…") : t("Queue another message…") }),
            "aria-controls": menu ? "composer-suggestions" : undefined,
            "aria-activedescendant": menu && options.length ? `composer-option-${Math.min(activeOption, options.length - 1)}` : undefined,
            onSelect: (e) => setCursor(e.currentTarget.selectionStart),
            onChange: (e) => {
              if (!preservesPastedMarkers(text, e.target.value, pastedText)) return toast(t("Select the whole pasted text marker to remove it"), "error");
              // /usage al inicio abre la ventana en cuanto se termina de escribir, sin Enter.
              if (e.target.value.startsWith("/usage") && !text.startsWith("/usage")) return openUsage(e.target.value.slice(6).trimStart());
              setText(e.target.value); setCursor(e.target.selectionStart); setDismissed(false);
            },
            onPaste,
            onKeyDown: (e) => {
              if (e.key === "Tab" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !streaming && !e.nativeEvent.isComposing) {
                e.preventDefault();
                setAccess(provider, nextMode(provider, trusted, access[provider]));
              }
              else if (trigger && e.key === "Escape") { e.preventDefault(); setDismissed(true); }
              else if ((localCommand || (git && options[activeOption]?.action === text)) && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
              else if (trigger && options.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setActiveOption((current) => (current + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length); }
              else if (trigger && options.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && !e.nativeEvent.isComposing) { e.preventDefault(); chooseOption(Math.min(activeOption, options.length - 1)); }
              else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
              else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") { e.preventDefault(); void attach(); }
            },
          }}
        />
        <div className="tray-bar">
          <div className="tray-where">
            <Popover id="workspace-pop" label={t("Workspace {0}", project.name)} trigger={<><Icon name="folder" size={14} /><span>{project.name}</span><Icon name="chevron-down" size={14} /></>}>
              {(close) => (
                <>
                  <div className="picker-list" role="listbox" aria-label={t("Projects")}>
                    {[project, ...recent.filter((r) => r.path !== project.path)].map((p) => (
                      <button key={p.path} type="button" role="option" aria-selected={p.path === project.path} className="picker-row project-row" onClick={() => { close(); if (p.path !== project.path) openProject(p); }}>
                        <span><span>{p.name}</span><span className="font-mono">{tildePath(p.path, user)}</span></span>
                        {p.path === project.path && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                  <div className="picker-foot"><button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px" }} onClick={() => { close(); pickFolder(); }}>{t("Open another folder…")}</button></div>
                </>
              )}
            </Popover>
          </div>
          {!handoff && agent.chat.usage && <AIContextMeter usage={agent.chat.usage} model={agent.chat.usage.context?.model || last?.model || providerNames[provider]} cacheMs={cache ? cache.left : undefined} />}
        </div>
        {status && <span className="tray-status tabular-nums" aria-live="polite">{status}</span>}
      </div>
    </section>
  );
}
