import type { ChatState } from "./chat";
import { providerNames, type ProviderId } from "../ipc";

export type TaskStatus = "queued" | "running" | "review" | "done" | "failed";
export type BoardTask = {
  id: string;
  project: string;
  prompt: string;
  provider: ProviderId;
  status: TaskStatus;
  output?: string;
  error?: string;
};

const STORAGE_KEY = "phobos.tasks";
const statuses = new Set<TaskStatus>(["queued", "running", "review", "done", "failed"]);
export const taskChatKey = (id: string) => `task:${id}`;

export function restoreTasks(value: unknown): BoardTask[] {
  if (!Array.isArray(value)) return [];
  return value.filter((task): task is Omit<BoardTask, "provider"> & { provider?: ProviderId } => task &&
    typeof task.id === "string" && typeof task.project === "string" && typeof task.prompt === "string" &&
    (task.provider === undefined || (typeof task.provider === "string" && Object.hasOwn(providerNames, task.provider))) &&
    statuses.has(task.status) && (task.output === undefined || typeof task.output === "string") &&
    (task.error === undefined || typeof task.error === "string")
  ).map((task) => recoverTask({ ...task, provider: task.provider ?? "codex" }));
}

export function loadTasks(): BoardTask[] {
  try {
    return restoreTasks(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveTasks(tasks: BoardTask[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

export function recoverTask(task: BoardTask): BoardTask {
  return task.status === "running" ? { ...task, status: "failed", error: "This run was interrupted before Phobos recorded a result." } : task;
}

export function settleTasks(tasks: BoardTask[], chats: Record<string, ChatState>): BoardTask[] {
  let changed = false;
  const next = tasks.map((task): BoardTask => {
    if (task.status !== "running") return task;
    const message = chats[taskChatKey(task.id)]?.messages.at(-1);
    if (message?.role !== "assistant" || message.status === "streaming") return task;
    changed = true;
    return {
      ...task,
      status: message.status === "done" ? "review" : "failed",
      output: message.text,
      error: message.error,
    };
  });
  return changed ? next : tasks;
}
