"use client";

import { t } from "@/state/i18n";
import { useEffect, useState, type ComponentProps } from "react";
import { AudioLines, Paperclip, SendHorizontal, Square } from "lucide-react";
import { ModeMenu } from "@/app/AgentMenus";
import { ModelPicker } from "@/app/ModelPicker";
import { toast } from "@/ui/toast";

type Dictation = {
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: { transcript: string }[][] }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};

function Microphone({ onText }: { onText: (value: string) => void }) {
  const speech = globalThis as typeof globalThis & { SpeechRecognition?: new () => Dictation; webkitSpeechRecognition?: new () => Dictation };
  const Recognition = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
  const [active, setActive] = useState<Dictation>();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => { clearInterval(timer); active.abort(); };
  }, [active]);

  function toggle() {
    if (active) return active.stop();
    if (!Recognition) return;
    const session = new Recognition();
    session.lang = navigator.language;
    session.onresult = (event) => onText(event.results[0][0].transcript);
    session.onerror = ({ error }) => { if (error !== "aborted") toast(t("Dictation unavailable. Check microphone access."), "error"); };
    session.onend = () => setActive(undefined);
    try { session.start(); setSeconds(0); setActive(session); }
    catch { toast(t("Could not start dictation"), "error"); }
  }

  const label = !Recognition ? t("Dictation unavailable on this system") : active ? t("Stop dictation") : t("Dictate message");
  return (
    <button type="button" className="tray-icon" aria-label={label} title={label} disabled={!Recognition} aria-pressed={!!active} onClick={toggle}>
      {active ? <span className="record-dot" /> : <AudioLines size={15} />}
      <span>{active ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : t("Record")}</span>
    </button>
  );
}

export interface AIComposerProps {
  input: ComponentProps<"textarea">;
  mode: ComponentProps<typeof ModeMenu>;
  model: ComponentProps<typeof ModelPicker>;
  onAttach: () => void;
  onDictate: (value: string) => void;
  onSubmit: () => void;
  canSend: boolean;
  queue?: boolean;
  onStop?: () => void;
  publishing?: boolean;
}

// El contenedor conserva el borrador, los adjuntos y los permisos de la sesión.
export default function AIComposer({ input, mode, model, onAttach, onDictate, onSubmit, canSend, queue, onStop, publishing }: AIComposerProps) {
  return (
    <section className="tray-sheet" aria-label={t("AI prompt composer")}>
      <textarea rows={1} placeholder={t("Plan, build, automate / @ for context")} aria-label={t("Ask anything or assign a task")} {...input} />
      <div className="composer-controls">
        <button type="button" aria-label={t("Attach files")} title={t("Reference files in your message (Ctrl+U)")} className="tray-icon" onClick={onAttach}>
          <Paperclip size={14} /><span>{t("Add files")}</span>
        </button>
        <ModeMenu {...mode} />
        <ModelPicker {...model} />
        <div className="composer-actions">
          <Microphone onText={onDictate} />
          {onStop && <button type="button" className="tray-send" data-stop aria-label={t("Stop generation")} disabled={publishing} onClick={onStop}><Square size={12} /></button>}
          {(!onStop || input.value) && <button type="button" className="tray-send" aria-label={queue ? t("Queue message") : t("Send task")} disabled={!canSend} onClick={onSubmit}><SendHorizontal size={14} /></button>}
        </div>
      </div>
    </section>
  );
}
