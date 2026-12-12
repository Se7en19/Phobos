import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Icon } from "../ui/Icon";
import { usePrefs } from "../state/prefs";
import { TrustDialog } from "./TrustDialog";
import { ModelPicker } from "./ModelPicker";
import { Popover } from "../ui/Popover";
import { BranchMenu } from "./BranchMenu";
import { Viewer } from "../ui/Viewer";
import { toast } from "../ui/toast";
import { saveImage, searchFiles, providerNames, isReady, type ProjectConfig, type ProviderId, type ProviderStatus } from "../ipc";
import { tildePath, type Project } from "../state/projects";
import type { ChatState, TurnRequest } from "../state/chat";
import { expandPastedText, preservesPastedMarkers, publishingGit } from "../state/chat";
import { gitPublishRequest } from "../state/git";

export const chatProviders: ProviderId[] = ["claude", "codex", "opencode", "command"];
export type Agent = { chat: ChatState; trust: "yes" | "no" | "changed"; hasSharedConfig: boolean; skills: string[]; onTrust: (config: ProjectConfig) => void; send: (request: TurnRequest, autoEdit: boolean) => void; stop: () => void; retry: (autoEdit: boolean) => void };
export type EditModes = Record<ProviderId, boolean>;

const rel = (project: Project, f: string) => (f.startsWith(`${project.path}/`) ? f.slice(project.path.length + 1) : f);
const baseName = (f: string) => f.slice(f.lastIndexOf("/") + 1);

// Barra de tareas: bandeja de archivos sobre una hoja con el texto, y debajo modo, modelo y envío.
export function Composer({ project, recent, user, branch, providers, agent, autoEdit, setAutoEdit, openProject, pickFolder, refreshBranch, openSettings }: {
  project: Project; recent: Project[]; user: string; branch: string | null; providers: ProviderStatus[] | null; agent: Agent; autoEdit: EditModes; setAutoEdit: (provider: keyof EditModes, enabled: boolean) => void;
  openProject: (p: Project) => void; pickFolder: () => void; refreshBranch: () => void; openSettings: (page: string) => void;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [pasted, setPasted] = useState<{ path: string; url: string }[]>([]);
  const [preview, setPreview] = useState<string>();
  const [pastedText, setPastedText] = useState<Record<string, string>>({});
  const pasteNumber = useRef(0);
  const [askTrust, setAskTrust] = useState(false);
  const [selected, setSelected] = useState<ProviderId>();
  const [models, setModels] = useState<Partial<Record<ProviderId, string>>>({});
  const [planPath, setPlanPath] = useState("");
  const [skill, setSkill] = useState("");
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [activeOption, setActiveOption] = useState(0);
  const [search, setSearch] = useState<{ path: string; directory: boolean }[]>([]);
  const [searchError, setSearchError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const last = agent.chat.lastTurn;
  const prefs = usePrefs();
  const readyId = (id: string) => !!providers?.some((p) => p.id === id && isReady(p));
  const provider = selected ?? last?.provider ?? chatProviders.find((id) => id === prefs.defaultChat && readyId(id)) ?? chatProviders.find((id) => readyId(id)) ?? "claude";
  const info = providers?.find((p) => p.id === provider);
  const ready = !!info && isReady(info);
  const model = models[provider] ?? (last?.provider === provider ? last.model : undefined) ?? prefs.models[provider]?.model ?? "";
  const claude = provider === "claude";
  const approving = !(autoEdit.claude && agent.trust === "yes");
  const handoff = !!last && last.provider !== provider;
  const streaming = !!agent.chat.turnId;
  const publishing = publishingGit(agent.chat);
  const git = !files.length && !pasted.length && gitPublishRequest(text);
  const canSend = (ready || !!git) && !streaming && text.trim().length > 0;
  const canSee = provider !== "command";
  const before = text.slice(0, cursor);
  const slash = before.match(/^\/(\S*)$/);
  const mention = before.match(/(?:^|\s)@([^\s@]*)$/);
  const trigger = !dismissed ? slash ? { kind: "slash" as const, query: slash[1], start: 0 } : mention ? { kind: "mention" as const, query: mention[1], start: cursor - mention[1].length - 1 } : null : null;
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
    { label: "/usage", detail: "Account usage", action: "/usage" },
    { label: "/commit-push", detail: "Commit and publish changes", action: "/commit-push" },
    { label: "/push", detail: "Publish existing commits", action: "/push" },
    ...["Overview", "Appearance", "Connections", "Models & defaults", "Usage & limits", "Skills", "Plugins", "MCP servers", "Hooks", "Rules", "Project settings"].map((page) => ({ label: page, detail: "Settings", action: `settings:${page}` })),
    ...agent.skills.map((name) => ({ label: `/${name}`, detail: agent.trust === "yes" ? "Project skill" : "Trust project to use", action: `skill:${name}` })),
  ].filter((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.toLowerCase()));
  const options = kind === "slash" ? commands : search.map((entry) => ({ label: entry.path, detail: entry.directory ? "Folder" : "File", action: entry.path }));

  function chooseOption(index: number) {
    const item = options[index];
    if (!item || !trigger) return;
    if (trigger.kind === "slash" && item.action.startsWith("settings:")) { setDismissed(true); openSettings(item.action.slice(9)); return; }
    if (trigger.kind === "slash" && item.action.startsWith("skill:")) {
      if (agent.trust !== "yes") { setDismissed(true); setAskTrust(true); return; }
      setSkill(item.action.slice(6));
    }
    const replacement = trigger.kind === "mention" ? `@${/\s/.test(item.action) ? `"${item.action}"` : item.action} ` : item.action.startsWith("/") ? item.action : "";
    const next = text.slice(0, trigger.start) + replacement + text.slice(cursor);
    if (!preservesPastedMarkers(text, next, pastedText)) return;
    setText(next); setDismissed(true);
    const nextCursor = trigger.start + replacement.length;
    setCursor(nextCursor);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(nextCursor, nextCursor); });
  }
  // Solo se avisa cuando algo falla; con el proveedor listo no hay texto.
  const status = publishing ? "Publishing Git changes…"
    : streaming ? "Streaming response…"
    : git ? ""
    : providers === null ? "Checking providers…"
    : info?.binary && !info.chat_supported ? "Chat requires OpenCode 2.5.1 or a newer 2.x release"
    : ready ? ""
    : `${providerNames[provider]} is not available`;

  // Adjuntar = referenciar la ruta (relativa al proyecto si cae dentro) en el mensaje; no se copia nada.
  async function attach() {
    const picked = await openDialog({ multiple: true, title: "Reference files", defaultPath: project.path });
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
      const marker = `[Pasted text #${++pasteNumber.current} +${lines} lines]`;
      const start = input.selectionStart, end = input.selectionEnd;
      const next = text.slice(0, start) + marker + text.slice(end);
      if (!preservesPastedMarkers(text, next, pastedText)) return toast("Select the whole pasted text marker to replace it", "error");
      setPastedText((current) => ({ ...current, [marker]: content }));
      setText(next);
      requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + marker.length, start + marker.length); });
      return;
    }
    e.preventDefault();
    if (!canSee) return toast(`${providerNames[provider]} cannot read images. Pick another model`, "error");
    if (pasted.length + images.length > 6) return toast("Attach at most 6 images per message", "error");
    for (const file of images) {
      try { const path = await saveImage(file); setPasted((c) => [...c, { path, url: URL.createObjectURL(file) }]); }
      catch (err) { toast(String(err), "error"); }
    }
  }
  const dropImage = (path: string) => { setPreview(undefined); setPasted((c) => { c.filter((x) => x.path === path).forEach((x) => URL.revokeObjectURL(x.url)); return c.filter((x) => x.path !== path); }); };

  function submit() {
    if (!canSend) return;
    const expanded = expandPastedText(text, pastedText).trim();
    const refs = files.map((f) => rel(project, f)).map((r) => (/\s/.test(r) ? `"${r}"` : r)).map((r) => (claude ? `@${r}` : r)).join(" ");
    agent.send({ provider, prompt: refs ? `${refs}\n\n${expanded}` : expanded, model: model.trim() || undefined, effort: prefs.models[provider]?.effort, shown: { text: text.trim(), files, pasted: pastedText }, images: canSee && pasted.length ? pasted.map((x) => x.path) : undefined, planPath: handoff ? planPath.trim() || undefined : undefined, skill: agent.trust === "yes" && agent.skills.includes(skill) ? skill : undefined },
      claude ? !approving : autoEdit[provider]);
    setPreview(undefined); pasted.forEach((x) => URL.revokeObjectURL(x.url)); setPasted([]);
    setText(""); setPastedText({}); setFiles([]); setPlanPath(""); setSkill("");
  }

  return (
    <section aria-label="Task composer" className="composer-wrap">
      {(claude || agent.hasSharedConfig) && agent.trust !== "yes" && (
        <div className="chat-col banner" role="status" style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 500 }}>{agent.trust === "changed" ? "Project settings changed since you trusted them" : "Review project settings"}</div>
            <div style={{ fontSize: 12, marginTop: 2, color: "var(--text-secondary)" }}>Review the project configuration before enabling it.</div>
          </div>
          <button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px", flexShrink: 0 }} onClick={() => setAskTrust(true)}>Trust project</button>
        </div>
      )}
      {askTrust && <TrustDialog path={project.path} onTrust={agent.onTrust} onClose={() => setAskTrust(false)} />}
      {preview && <Viewer kind="image" title="Pasted image" onClose={() => setPreview(undefined)}><img className="viewer-img" src={preview} alt="Pasted image" /></Viewer>}
      <div className="chat-col tray">
        {trigger && <div className="composer-suggestions" role="listbox" id="composer-suggestions" aria-label={kind === "slash" ? "Slash commands" : "Project files"}>
          <div className="composer-suggestions-title">{kind === "slash" ? "Slash commands" : "Project files and folders"}</div>
          {options.length ? options.map((item, index) => <button type="button" role="option" id={`composer-option-${index}`} aria-selected={index === Math.min(activeOption, options.length - 1)} key={`${item.detail}:${item.action}`} onMouseDown={(e) => e.preventDefault()} onClick={() => chooseOption(index)}><span>{item.label}</span><small>{item.detail}</small></button>) : <div className="composer-suggestions-empty">{searchError || (kind === "mention" ? "No matching files or folders" : "No matching commands")}</div>}
        </div>}
        {(files.length > 0 || pasted.length > 0) && (
          <ul className="tray-files" aria-label="Attachments">
            {pasted.map((x, i) => (
              <li key={x.path} className="tray-file" title="Pasted image">
                <button type="button" className="tray-image-open" aria-label={`Preview image ${i + 1}`} onClick={() => setPreview(x.url)}><img src={x.url} alt="" /><span>Image {i + 1}</span></button>
                <button type="button" aria-label={`Remove image ${i + 1}`} onClick={() => dropImage(x.path)}><Icon name="x" size={12} /></button>
              </li>
            ))}
            {files.map((f) => (
              <li key={f} className="tray-file" title={rel(project, f)}>
                <Icon name={/\.pdf$/i.test(f) ? "file-text" : "file-code"} size={14} />
                <span>{baseName(f)}</span>
                <button type="button" aria-label={`Remove ${baseName(f)}`} onClick={() => setFiles((c) => c.filter((x) => x !== f))}><Icon name="x" size={12} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="tray-sheet">
          {handoff && (
            <div className="tray-handoff">
              <span>Recent messages will be sent to {providerNames[provider]}.</span>
              <input className="btn btn-secondary" type="text" aria-label="Optional project plan path" placeholder="docs/plans/… (optional)" value={planPath} maxLength={1024} onChange={(e) => setPlanPath(e.target.value)} />
            </div>
          )}
          <label htmlFor="composer" className="sr-only">Ask anything or assign a task</label>
          <textarea id="composer" ref={area} rows={2} placeholder="Describe a task or ask a question" value={text} aria-autocomplete="list" aria-controls={trigger ? "composer-suggestions" : undefined} aria-activedescendant={trigger && options.length ? `composer-option-${Math.min(activeOption, options.length - 1)}` : undefined}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
            onChange={(e) => { if (preservesPastedMarkers(text, e.target.value, pastedText)) { setText(e.target.value); setCursor(e.target.selectionStart); setDismissed(false); } else toast("Select the whole pasted text marker to remove it", "error"); }} onPaste={(e) => void onPaste(e)}
            onKeyDown={(e) => {
              if (trigger && e.key === "Escape") { e.preventDefault(); setDismissed(true); }
              else if (trigger && options.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setActiveOption((current) => (current + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length); }
              else if (trigger && options.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) && !e.nativeEvent.isComposing) { e.preventDefault(); chooseOption(Math.min(activeOption, options.length - 1)); }
              else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
              else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") { e.preventDefault(); if (!streaming) void attach(); }
            }} />
          <div className="tray-bar">
            <div className="tray-left">
              <button type="button" aria-label="Attach files" title="Reference files in your message (Ctrl+U)" className="tray-icon" disabled={streaming} onClick={() => void attach()}><Icon name="plus" /></button>
              {claude ? (
                <button type="button" className="tray-chip" aria-pressed={!approving} disabled={streaming || agent.trust !== "yes"}
                  title={agent.trust !== "yes" ? "Trust the project to allow Auto" : autoEdit.claude ? "Auto: Claude edits files without asking" : "Ask: Claude only reads until it can ask before each edit"}
                  onClick={() => setAutoEdit("claude", !autoEdit.claude)}>{approving ? "Ask" : "Auto"}</button>
              ) : (
                <select aria-label={`${providerNames[provider]} permissions`} className="tray-chip" value={autoEdit[provider] ? "edit" : "read"} disabled={streaming}
                  onChange={(e) => setAutoEdit(provider, e.target.value === "edit")}>
                  <option value="edit">Auto</option>
                  <option value="read">{provider === "codex" ? "Read only" : "Plan"}</option>
                </select>
              )}
              {agent.trust === "yes" && agent.skills.length > 0 && (
                <select aria-label="Skill for this turn" className="tray-chip" value={agent.skills.includes(skill) ? skill : ""} disabled={streaming} onChange={(e) => setSkill(e.target.value)}>
                  <option value="">No skill</option>
                  {agent.skills.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              )}
            </div>
            <div className="tray-right">
              <ModelPicker provider={provider} model={model} effort={prefs.models[provider]?.effort} ready={readyId} disabled={streaming}
                pick={(p, m) => { setSelected(p); setModels((c) => ({ ...c, [p]: m })); }} />
              {streaming ? (
                <button type="button" className="tray-send" data-stop aria-label="Stop generation" disabled={publishing} onClick={agent.stop}><Icon name="square" size={14} /></button>
              ) : (
                <button type="button" className="tray-send" aria-label="Send task" disabled={!canSend} onClick={submit}><Icon name="arrow-up" /></button>
              )}
            </div>
          </div>
        </div>
        <div className="tray-status">
          <div className="tray-where">
            <Popover id="workspace-pop" label={`Workspace ${project.name}`} trigger={<><Icon name="folder" size={14} /><span>{project.name}</span><Icon name="chevron-down" size={14} /></>}>
              {(close) => (
                <>
                  <div className="picker-list" role="listbox" aria-label="Projects">
                    {[project, ...recent.filter((r) => r.path !== project.path)].map((p) => (
                      <button key={p.path} type="button" role="option" aria-selected={p.path === project.path} className="picker-row project-row" onClick={() => { close(); if (p.path !== project.path) openProject(p); }}>
                        <span><span>{p.name}</span><span className="font-mono">{tildePath(p.path, user)}</span></span>
                        {p.path === project.path && <Icon name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                  <div className="picker-foot"><button type="button" className="btn btn-secondary" style={{ height: 28, padding: "0 10px" }} onClick={() => { close(); pickFolder(); }}>Open another folder…</button></div>
                </>
              )}
            </Popover>
            <BranchMenu path={project.path} branch={branch} disabled={streaming} changed={refreshBranch} />
          </div>
          {status && <span className="tabular-nums" aria-live="polite">{status}</span>}
        </div>
      </div>
    </section>
  );
}
