import type { ChatState } from "./chat";

export type TaskStatus = "queued" | "running" | "review" | "done" | "failed";
export type BoardTask = {
  id: string;
  project: string;
  prompt: string;
  status: TaskStatus;
  output?: string;
  error?: string;
};

const STORAGE_KEY = "phobos.tasks";
const statuses = new Set<TaskStatus>(["queued", "running", "review", "done", "failed"]);
export const taskChatKey = (id: string) => `task:${id}`;

export function loadTasks(): BoardTask[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((task): task is BoardTask => task &&
      typeof task.id === "string" && typeof task.project === "string" && typeof task.prompt === "string" &&
      statuses.has(task.status) && (task.output === undefined || typeof task.output === "string") &&
      (task.error === undefined || typeof task.error === "string")
    ).map(recoverTask) : [];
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
