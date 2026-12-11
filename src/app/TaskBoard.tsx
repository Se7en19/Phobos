import { useState } from "react";
import { isReady, providerColor, providerNames, type ProjectConfig, type ProviderId, type ProviderStatus } from "../ipc";
import type { ChatState } from "../state/chat";
import { taskChatKey, type BoardTask, type TaskStatus } from "../state/tasks";
import { TrustDialog } from "./TrustDialog";
import "../styles/board.css";

const lanes: { label: string; statuses: TaskStatus[] }[] = [
  { label: "Queued", statuses: ["queued", "failed"] },
  { label: "Running", statuses: ["running"] },
  { label: "Review", statuses: ["review"] },
  { label: "Done", statuses: ["done"] },
];
const boardProviders = Object.keys(providerNames) as ProviderId[];

export function TaskBoard({ project, tasks, chats, providers, storageError, reviewRequired, onTrust, add, run, stop, complete }: {
  project: string;
  tasks: BoardTask[];
  chats: Record<string, ChatState>;
  providers: ProviderStatus[] | null;
  storageError: boolean;
  reviewRequired: boolean;
  onTrust: (config: ProjectConfig) => void;
  add: (prompt: string, provider: ProviderId) => void;
  run: (task: BoardTask) => void;
  stop: (task: BoardTask) => void;
  complete: (task: BoardTask) => void;
}) {
  const [draft, setDraft] = useState("");
  const [provider, setProvider] = useState<ProviderId>("codex");
  const [askTrust, setAskTrust] = useState(false);
  const connected = providers?.filter(isReady) ?? [];
  const canRun = (id: ProviderId) => connected.some((info) => info.id === id && info.board_supported);

  return (
    <main className="scroll-area task-board">
      <header className="task-board-header">
        <div>
          <h1>Task board</h1>
          <p>Run independent planning and review tasks with different providers.</p>
        </div>
        {reviewRequired && <button type="button" className="btn btn-secondary" onClick={() => setAskTrust(true)}>Trust project</button>}
      </header>
      {askTrust && <TrustDialog path={project} onTrust={onTrust} onClose={() => setAskTrust(false)} />}
      <form className="task-form" onSubmit={(event) => {
        event.preventDefault();
        if (!draft.trim()) return;
        add(draft.trim(), provider);
        setDraft("");
      }}>
        <label htmlFor="board-task-prompt">New task</label>
        <textarea id="board-task-prompt" rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <div className="task-form-actions">
          <select aria-label="Task provider" className="btn btn-secondary" value={provider}
            onChange={(event) => setProvider(event.target.value as ProviderId)}>
            {boardProviders.map((id) => <option key={id} value={id}>{providerNames[id]}</option>)}
          </select>
          <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>Add task</button>
        </div>
      </form>
      {connected.length === 0 && <p role="status" className="task-board-note">{providers ? "Connect a provider in Settings to run tasks." : "Checking providers…"}</p>}
      {connected.some((info) => !info.board_supported) && <p role="status" className="task-board-note">Claude Code, OpenCode and Command Code require Bubblewrap to run board tasks.</p>}
      {storageError && <p role="alert" className="banner banner-error">Could not save tasks locally. They are available in this window.</p>}
      <div className="task-lanes">
        {lanes.map(({ label, statuses }) => {
          const cards = tasks.filter((task) => statuses.includes(task.status));
          return (
            <section key={label} className="task-lane" aria-label={label}>
              <h2>{label} <span className="font-mono">{cards.length}</span></h2>
              {cards.length === 0 && <p className="task-board-note">No tasks</p>}
              {cards.map((task) => {
                const message = chats[taskChatKey(task.id)]?.messages.at(-1);
                const output = task.status === "running" && message?.role === "assistant" ? message.text : task.output;
                return (
                  <article className="card task-card" key={task.id}>
                    <h3>{task.prompt.split("\n", 1)[0]}</h3>
                    <span className="provider-chip task-provider">
                      <span className="dot-6" style={{ background: providerColor(task.provider) }} />{providerNames[task.provider]}
                    </span>
                    {task.error && <p role="alert" className="task-error">{task.error}</p>}
                    <details>
                      <summary>{output ? "Task and result" : "Task details"}</summary>
                      <p>{task.prompt}</p>
                      {output && <div className="task-output" role="region" aria-label="Task result" tabIndex={0}>{output}</div>}
                    </details>
                    <div className="task-card-actions">
                      {(task.status === "queued" || task.status === "failed") && (
                        <button type="button" className="btn btn-secondary" disabled={!canRun(task.provider)} onClick={() => run(task)}>
                          {task.status === "failed" ? "Retry" : "Run task"}
                        </button>
                      )}
                      {task.status === "running" && <button type="button" className="btn btn-secondary" onClick={() => stop(task)}>Stop task</button>}
                      {task.status === "review" && <button type="button" className="btn btn-secondary" onClick={() => complete(task)}>Mark done</button>}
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
