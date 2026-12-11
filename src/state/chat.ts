// Estado de un chat y reducer de los eventos que emite el núcleo Rust (agent.rs).
export type AgentEvent =
  | { kind: "session"; session_id: string }
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; summary: string }
  | { kind: "done"; ok: boolean; error: string | null; cost_usd: number | null; duration_ms: number | null };

export type Tool = { name: string; summary: string };
export type Msg =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; tools: Tool[]; status: "streaming" | "done" | "error"; error?: string; costUsd?: number; durationMs?: number };

export type ChatState = { messages: Msg[]; sessionId?: string; turnId?: string };
export const emptyChat: ChatState = { messages: [] };

export function startTurn(s: ChatState, prompt: string, turnId: string): ChatState {
  return {
    ...s,
    turnId,
    messages: [...s.messages, { role: "user", text: prompt }, { role: "assistant", text: "", tools: [], status: "streaming" }],
  };
}

export function applyEvent(s: ChatState, ev: AgentEvent): ChatState {
  if (ev.kind === "session") return { ...s, sessionId: ev.session_id };
  const last = s.messages[s.messages.length - 1];
  if (!last || last.role !== "assistant" || last.status !== "streaming") return s;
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

/** El último prompt del usuario, para reintentar un turno fallido. */
export function lastPrompt(s: ChatState): string | undefined {
  return [...s.messages].reverse().find((m) => m.role === "user")?.text;
}
