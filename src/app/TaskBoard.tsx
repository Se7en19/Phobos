import { useState } from "react";
import { isReady, type ProjectConfig, type ProviderStatus } from "../ipc";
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

export function TaskBoard({ project, tasks, chats, providers, storageError, reviewRequired, onTrust, add, run, stop, complete }: {
  project: string;
  tasks: BoardTask[];
  chats: Record<string, ChatState>;
  providers: ProviderStatus[] | null;
  storageError: boolean;
  reviewRequired: boolean;
  onTrust: (config: ProjectConfig) => void;
  add: (prompt: string) => void;
  run: (task: BoardTask) => void;
  stop: (task: BoardTask) => void;
  complete: (task: BoardTask) => void;
}) {
  const [draft, setDraft] = useState("");
  const [askTrust, setAskTrust] = useState(false);
  const canRun = providers?.some((provider) => provider.id === "codex" && isReady(provider)) ?? false;

  return (
    <main className="scroll-area task-board">
      <header className="task-board-header">
        <div>
          <h1>Task board</h1>
          <p>Run independent Codex tasks in its read-only sandbox.</p>
        </div>
        {reviewRequired && <button type="button" className="btn btn-secondary" onClick={() => setAskTrust(true)}>Trust project</button>}
      </header>
      {askTrust && <TrustDialog path={project} onTrust={onTrust} onClose={() => setAskTrust(false)} />}
      <form className="task-form" onSubmit={(event) => {
        event.preventDefault();
        if (!draft.trim()) return;
        add(draft.trim());
        setDraft("");
      }}>
        <label htmlFor="board-task-prompt">New task</label>
        <textarea id="board-task-prompt" rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>Add task</button>
      </form>
      {!canRun && <p role="status" className="task-board-note">{providers ? "Connect Codex in Settings to run tasks." : "Checking Codex…"}</p>}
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
                    {task.error && <p role="alert" className="task-error">{task.error}</p>}
                    <details>
                      <summary>{output ? "Task and result" : "Task details"}</summary>
                      <p>{task.prompt}</p>
                      {output && <div className="task-output" role="region" aria-label="Task result" tabIndex={0}>{output}</div>}
                    </details>
                    <div className="task-card-actions">
                      {(task.status === "queued" || task.status === "failed") && (
                        <button type="button" className="btn btn-secondary" disabled={!canRun} onClick={() => run(task)}>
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
