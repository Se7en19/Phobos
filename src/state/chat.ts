// Estado de un chat y reducer de los eventos que emite el núcleo Rust (agent.rs).
import { providerNames, type ProviderId } from "../ipc";

export type AgentEvent =
  | { kind: "session"; session_id: string }
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; summary: string }
  | { kind: "done"; ok: boolean; error: string | null; cost_usd: number | null; duration_ms: number | null };

export type Tool = { name: string; summary: string };
export type Msg =
  | { role: "user"; text: string }
  | { role: "assistant"; provider: ProviderId; text: string; tools: Tool[]; status: "streaming" | "done" | "error"; error?: string; costUsd?: number; durationMs?: number };

export type TurnRequest = { provider: ProviderId; prompt: string; model?: string; effort?: string; planPath?: string; skill?: string };
export type ChatState = { messages: Msg[]; sessionId?: string; turnId?: string; lastTurn?: TurnRequest };
export const emptyChat: ChatState = { messages: [] };

export function startTurn(s: ChatState, request: TurnRequest, turnId: string): ChatState {
  return {
    ...s,
    turnId,
    lastTurn: request,
    sessionId: s.lastTurn?.provider === request.provider ? s.sessionId : undefined,
    messages: [...s.messages, { role: "user", text: request.prompt }, { role: "assistant", provider: request.provider, text: "", tools: [], status: "streaming" }],
  };
}

export function applyEvent(s: ChatState, ev: AgentEvent): ChatState {
  const last = s.messages[s.messages.length - 1];
  if (!last || last.role !== "assistant" || last.status !== "streaming") return s;
  if (ev.kind === "session") return { ...s, sessionId: ev.session_id };
  let next: Msg;
  if (ev.kind === "text") next = { ...last, text: last.text + ev.text };
  else if (ev.kind === "tool") next = { ...last, tools: [...last.tools, { name: ev.name, summary: ev.summary }] };
  else
    next = {
      ...last,
      status: ev.ok ? "done" : "error",
      error: ev.error ?? undefined,
      costUsd: ev.cost_usd ?? undefined,
      durationMs: ev.duration_ms ?? undefined,
    };
  const done = ev.kind === "done";
  return { ...s, turnId: done ? undefined : s.turnId, messages: [...s.messages.slice(0, -1), next] };
}

export function turnInput(chat: ChatState, request: TurnRequest, retry: boolean) {
  const { provider, prompt, planPath } = request;
  const sessionId = chat.lastTurn?.provider === provider ? chat.sessionId : undefined;
  const messages = retry ? chat.messages.slice(0, -2) : chat.messages;
  if (sessionId || messages.length === 0) return { prompt, sessionId };

  // shortcut: recent transcript capped at 16,000 characters, use a summary when longer handoffs need it.
  const context = messages.slice(-12)
    .filter((m) => m.text)
    .map((m) => `${m.role === "user" ? "User" : providerNames[m.provider]}: ${m.text.slice(-4000)}`)
    .join("\n\n").slice(-16000);
  const plan = planPath ? `\nProject plan: ${planPath}\n` : "";
  return { prompt: `Recent conversation for context:\n${context}\n${plan}\nCurrent request:\n${prompt}`, sessionId };
}

const HISTORY = "phobos.chats";
const KEEP = 40;

/** Chats guardados: un turno que quedó a medias vuelve como error, sin turnId vivo. */
export function restoreChats(raw: unknown): Record<string, ChatState> {
  const out: Record<string, ChatState> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, c] of Object.entries(raw as Record<string, ChatState>)) {
    if (!Array.isArray(c?.messages)) continue;
    const messages = c.messages.map((m): Msg => m.role === "assistant" && m.status === "streaming" ? { ...m, status: "error", error: "Interrupted when Phobos closed" } : m);
    out[key] = { messages, sessionId: c.sessionId, lastTurn: c.lastTurn };
  }
  return out;
}

export const loadChats = () => {
  try { return restoreChats(JSON.parse(localStorage.getItem(HISTORY) ?? "{}")); } catch { return {}; }
};

export function saveChats(chats: Record<string, ChatState>) {
  const keep = Object.entries(chats).filter(([key, c]) => !key.startsWith("task:") && c.messages.length)
    .map(([key, c]) => [key, { ...c, turnId: undefined, messages: c.messages.slice(-KEEP) }]);
  try { localStorage.setItem(HISTORY, JSON.stringify(Object.fromEntries(keep))); } catch { /* sin persistencia, el chat sigue en memoria */ }
}
