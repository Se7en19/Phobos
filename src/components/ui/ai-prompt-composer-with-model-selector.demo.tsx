"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Moon, Play, Sun, X } from "lucide-react";
import type { AgentAccess, ModelOption } from "@/ipc";
import { modelEffort, type ModelPreferences } from "@/app/ModelPicker";
import AIComposer from "./ai-prompt-composer-with-model-selector";

const catalog: ModelOption[] = [
  { id: "kimi-k3", label: "Kimi K3", provider: "opencode", vendor: "kimi" },
  { id: "gpt-56-terra", label: "GPT-5.6 Terra", provider: "codex", vendor: "openai" },
  { id: "gpt-56-sol", label: "GPT-5.6 Sol", provider: "codex", vendor: "openai" },
  { id: "sonnet-5", label: "Sonnet 5", provider: "claude", vendor: "anthropic" },
  { id: "opus-48", label: "Opus 4.8", provider: "claude", vendor: "anthropic" },
  { id: "fable-5", label: "Fable 5", provider: "claude", vendor: "anthropic" },
];

export interface AIComposerSubmission {
  prompt: string; mode: AgentAccess; modelId: string; modelName: string;
  effort?: string; autoMode: boolean; attachedFiles: string[]; files: File[];
}

export default function AIComposerDemo({ lightTheme = false, showUpgradeBanner = true, showWalkthroughControl = true, onSubmit }: {
  lightTheme?: boolean; showUpgradeBanner?: boolean; showWalkthroughControl?: boolean;
  onSubmit?: (submission: AIComposerSubmission) => void;
} = {}) {
  const [light, setLight] = useState(lightTheme);
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<AgentAccess>("edit");
  const [auto, setAuto] = useState(false);
  const [model, setModel] = useState(catalog[5]);
  const [prefs, setPrefs] = useState<ModelPreferences>({
    models: { claude: { model: "fable-5", effort: "high" }, codex: { model: "gpt-56-sol", effort: "medium" } },
    favoriteModels: ["claude/sonnet-5", "claude/fable-5"],
  });
  const [message, setMessage] = useState("");
  const [dismissed, setDismissed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const canSend = !!prompt.trim() || files.length > 0;
  const effort = modelEffort(prefs, model.provider, model.id);

  useEffect(() => setLight(lightTheme), [lightTheme]);
  useEffect(() => {
    if (!playing) return;
    const click = (selector: string) => root.current?.querySelector<HTMLButtonElement>(selector)?.click();
    const steps = [
      () => root.current?.querySelector<HTMLButtonElement>(".tray-icon")?.focus(),
      () => click('[popovertarget="mode-pop"]'),
      () => { setMode("plan"); click('[popovertarget="mode-pop"]'); },
      () => click('[popovertarget="model-pop"]'),
      () => click(".picker-tabs button:last-child"),
      () => click(".model-group:first-child .model-row:last-child button:last-child"),
      () => click(".model-auto"),
      () => { setAuto(false); setPlaying(false); },
    ];
    const timers = steps.map((step, i) => setTimeout(step, 600 + i * 1100));
    return () => timers.forEach(clearTimeout);
  }, [playing]);

  function submit() {
    if (!canSend) return;
    onSubmit?.({ prompt: prompt.trim(), mode, modelId: model.id, modelName: model.label, effort, autoMode: auto, files, attachedFiles: files.map((f) => f.name) });
    setMessage(onSubmit ? "Submitted" : "Demo preview · " + (auto ? "Auto" : model.label));
    setPrompt(""); setFiles([]);
  }

  return (
    <div ref={root} data-theme={light ? "light" : "dark"} className="flex min-h-screen items-center justify-center p-4"
      style={{ background: light ? "#ececef" : "#3e3c44", color: "var(--text-primary)" }}>
      <div className="tray chat-col">
        {message && <div role="status">{message}</div>}
        <input type="file" hidden multiple ref={picker} onChange={(e) => {
          setFiles([...files, ...Array.from(e.target.files ?? [])]); e.target.value = "";
        }} />
        {!!files.length && <ul className="tray-files">{files.map((f, i) =>
          <li className="tray-file" key={i}><FileText size={13} /><span>{f.name}</span>
            <button aria-label={"Remove " + f.name} onClick={() => setFiles(files.filter((_, n) => i !== n))}><X size={12} /></button>
          </li>)}</ul>}
        <AIComposer canSend={canSend} onAttach={() => picker.current?.click()} onSubmit={submit} onDictate={(s) => setPrompt((p) => p + s)}
          input={{ value: prompt, onChange: (e) => setPrompt(e.target.value), onKeyDown: (e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
          } }}
          mode={{ provider: model.provider, trusted: true, busy: false, access: mode, change: setMode, review: () => {} }}
          model={{ provider: model.provider, model: model.id, catalog, prefs, updatePrefs: (patch) => setPrefs({ ...prefs, ...patch }),
            auto, setAuto, disabled: false, ready: () => true,
            pick: (provider, id) => { setModel(catalog.find((o) => o.provider === provider && o.id === id)!); setAuto(false); } }} />
        {showUpgradeBanner && !dismissed && <aside className="mt-1.5 flex h-[52px] items-center gap-2 rounded-[18px] px-4"
          style={{ background: "radial-gradient(ellipse 52% 130% at 81% 50%, #367c568c, transparent), var(--surface)" }}>
          <strong>Upgrade to Pro.</strong>
          <button className="btn" onClick={() => dialog.current?.showModal()}>See Pro benefits</button>
          <button className="btn btn-secondary ml-auto" onClick={() => dialog.current?.showModal()}>Upgrade</button>
          <button className="btn" aria-label="Dismiss banner" onClick={() => setDismissed(true)}><X size={14} /></button>
        </aside>}
        <dialog className="dialog" ref={dialog}><form method="dialog" className="p-6">
          <h2>Pro preview</h2><p>Explore higher effort levels and automatic model selection in this demo.</p>
          <button className="btn btn-secondary">Close</button>
        </form></dialog>
      </div>
      <div className="fixed right-4 bottom-4 flex flex-wrap gap-2">
        <button className="btn btn-secondary" onClick={() => setLight(!light)}>{light ? <Moon size={14} /> : <Sun size={14} />}{light ? "Dark" : "Light"}</button>
        {dismissed && <button className="btn btn-secondary" onClick={() => setDismissed(false)}>Restore Pro banner</button>}
        {showWalkthroughControl && <button className="btn btn-secondary" onClick={() => setPlaying(!playing)}><Play size={14} />{playing ? "Stop tour" : "Replay tour"}</button>}
      </div>
    </div>
  );
}
