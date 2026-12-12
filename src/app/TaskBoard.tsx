import { locale, t, translateError } from "@/state/i18n";
import { useEffect, useRef, useState } from "react";
import { isReady, providerColor, providerNames, type ProjectConfig, type ProviderId, type ProviderStatus } from "../ipc";
import type { ChatState } from "../state/chat";
import { taskChatKey, type BoardTask, type TaskStatus } from "../state/tasks";
import { Icon } from "../ui/Icon";
import { TrustDialog } from "./TrustDialog";
import "../styles/board.css";

const lanes: { label: string; empty: string; statuses: TaskStatus[] }[] = [
  { label: "Queued", empty: "No queued tasks", statuses: ["queued", "failed"] },
  { label: "Running", empty: "Nothing running", statuses: ["running"] },
  { label: "Review", empty: "Nothing to review", statuses: ["review"] },
  { label: "Done", empty: "No finished tasks", statuses: ["done"] },
];
const statusLabel: Record<TaskStatus, string> = { queued: "Queued", running: "Running", review: "Review", done: "Done", failed: "Failed" };
const boardProviders = Object.keys(providerNames) as ProviderId[];
const small = { height: 26, padding: "0 8px", fontSize: 12 } as const;

function NewTaskDialog({ onAdd, onClose }: { onAdd: (prompt: string, provider: ProviderId) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState("");
  const [provider, setProvider] = useState<ProviderId>("codex");
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby="dlg-task" onClose={onClose}>
      <form method="dialog" onSubmit={(e) => { if (!draft.trim()) { e.preventDefault(); return; } onAdd(draft.trim(), provider); }}>
        <div className="dialog-head">
          <span id="dlg-task" style={{ fontSize: 14, fontWeight: 600 }}>{t("New task")}</span>
          <button type="button" aria-label={t("Close")} className="btn btn-ghost btn-icon" onClick={() => ref.current?.close()}><Icon name="x" /></button>
        </div>
        <div className="dialog-body task-form">
          <label htmlFor="board-task-prompt">{t("What should the agent plan or review?")}</label>
          <textarea id="board-task-prompt" rows={4} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
          <label htmlFor="board-task-provider">{t("Provider")}</label>
          <select id="board-task-provider" className="btn btn-secondary" value={provider} onChange={(e) => setProvider(e.target.value as ProviderId)}>
            {boardProviders.map((id) => <option key={id} value={id}>{providerNames[id]}</option>)}
          </select>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={() => ref.current?.close()}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>{t("Add task")}</button>
        </div>
      </form>
    </dialog>
  );
}

export function TaskBoard({ project, tasks, chats, providers, storageError, reviewRequired, composing, setComposing, onTrust, add, run, stop, complete }: {
  project: string;
  tasks: BoardTask[];
  chats: Record<string, ChatState>;
  providers: ProviderStatus[] | null;
  storageError: boolean;
  reviewRequired: boolean;
  composing: boolean;
  setComposing: (open: boolean) => void;
  onTrust: (config: ProjectConfig) => void;
  add: (prompt: string, provider: ProviderId) => void;
  run: (task: BoardTask) => void;
  stop: (task: BoardTask) => void;
  complete: (task: BoardTask) => void;
}) {
  const [askTrust, setAskTrust] = useState(false);
  const [openLog, setOpenLog] = useState<string | null>(null);
  const connected = providers?.filter(isReady) ?? [];
  const canRun = (id: ProviderId) => connected.some((info) => info.id === id && info.board_supported);
  const notes = [
    connected.length === 0 && (providers ? t("Connect a provider in Settings to run tasks.") : t("Checking providers…")),
    connected.some((info) => !info.board_supported) && t("Claude Code, OpenCode and Command Code require Bubblewrap to run board tasks."),
  ].filter(Boolean);

  return (
    <main className="scroll-area" style={{ padding: 24 }}>
      {composing && <NewTaskDialog onAdd={add} onClose={() => setComposing(false)} />}
      {askTrust && <TrustDialog path={project} onTrust={onTrust} onClose={() => setAskTrust(false)} />}
      {(reviewRequired || storageError || notes.length > 0) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {reviewRequired && (
            <div className="banner" role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span>{t("Shared project settings are ignored until you review them.")}</span>
              <button type="button" className="btn btn-secondary" style={small} onClick={() => setAskTrust(true)}>{t("Trust project")}</button>
            </div>
          )}
          {storageError && <p role="alert" className="banner banner-error" style={{ margin: 0 }}>{t("Could not save tasks locally. They are available in this window.")}</p>}
          {notes.map((note) => <p key={note as string} role="status" className="task-board-note">{note}</p>)}
        </div>
      )}
      <div className="kanban-grid">
        {lanes.map(({ label, empty, statuses }) => {
          const cards = tasks.filter((task) => statuses.includes(task.status));
          return (
            <section key={label} className="kanban-col" aria-label={t(label)}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px" }}>
                <h2 style={{ margin: 0, fontSize: 13, fontWeight: 500 }}>{t(label)}</h2>
                <span className="tabular-nums" style={{ fontSize: 12, color: label === "Running" && cards.length ? "var(--on-accent-subtle)" : "var(--text-muted)" }}>{cards.length}</span>
              </div>
              {cards.length === 0 && (
                <div className="empty-state" style={{ padding: "24px 14px" }}>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t(empty)}</div>
                  {label === "Queued" && <button type="button" className="btn btn-secondary" style={{ ...small, height: 28, padding: "0 10px" }} onClick={() => setComposing(true)}>{t("Add task")}</button>}
                </div>
              )}
              {cards.map((task) => {
                const message = chats[taskChatKey(task.id)]?.messages.at(-1);
                const assistant = message?.role === "assistant" ? message : undefined;
                const output = task.status === "running" ? assistant?.text : task.output;
                const failed = task.status === "failed";
                const showLog = openLog === task.id;
                const secs = assistant?.durationMs !== undefined ? t("{0}s", (assistant.durationMs / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })) : null;
                return (
                  <article key={task.id} className={`task-card${task.status === "running" ? " is-running" : ""}${failed ? " task-card-failed" : ""}`}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span className="provider-chip"><span className="dot-6" style={{ background: providerColor(task.provider) }} /><span>{providerNames[task.provider]}</span></span>
                      <span style={{ fontSize: 12, fontWeight: failed ? 500 : 400, color: failed ? "var(--on-error-subtle)" : "var(--text-secondary)" }}>{t(statusLabel[task.status])}</span>
                    </div>
                    <h3 style={{ margin: 0, fontSize: 13, fontWeight: 500, lineHeight: "18px" }}>{task.prompt.split("\n", 1)[0]}</h3>
                    {failed && task.error && <div className="font-mono task-log">{translateError(task.error)}</div>}
                    {showLog && (
                      <div className="task-log" role="region" aria-label={t("Task result")} tabIndex={0}>
                        {task.prompt.includes("\n") && <p style={{ marginTop: 0 }}>{task.prompt}</p>}
                        {output || t("No output yet.")}
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span className="tabular-nums" style={{ fontSize: 12, color: "var(--text-muted)" }}>{secs}</span>
                      <div style={{ display: "flex", gap: 6 }}>
                        {(output || task.prompt.includes("\n")) && (
                          <button type="button" className="btn btn-secondary" style={small} aria-expanded={showLog} onClick={() => setOpenLog(showLog ? null : task.id)}>
                            {showLog ? t("Hide log") : t("View log")}
                          </button>
                        )}
                        {(task.status === "queued" || failed) && (
                          <button type="button" className="btn btn-secondary" style={small} disabled={!canRun(task.provider)} onClick={() => run(task)}>{failed ? t("Retry") : t("Run")}</button>
                        )}
                        {task.status === "running" && <button type="button" className="btn btn-secondary" style={small} onClick={() => stop(task)}>{t("Stop")}</button>}
                        {task.status === "review" && <button type="button" className="btn btn-secondary" style={small} onClick={() => complete(task)}>{t("Mark done")}</button>}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </main>
  );
}
