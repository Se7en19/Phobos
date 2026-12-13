import { t } from "@/state/i18n";
// Estado de un chat y reducer de los eventos que emite el núcleo Rust (agent.rs).
import { providerNames, type AgentAccess, type ProviderId } from "../ipc";

export type AgentEvent =
  | { kind: "session"; session_id: string }
  | { kind: "text"; text: string }
  | { kind: "thought"; text: string }
  | { kind: "tool"; name: string; summary: string }
  | { kind: "done"; tokens?: number; ok: boolean; error: string | null; cost_usd: number | null; duration_ms: number | null };

export type Tool = { name: string; summary: string; thought?: boolean };
export type Msg =
  /** text guarda los marcadores [ #n +k]; pasted, su contenido. files e images son rutas. */
  | { role: "user"; text: string; images?: string[]; files?: string[]; pasted?: Record<string, string> }
  | { role: "assistant"; provider: ProviderId; text: string; tools: Tool[]; status: "streaming" | "done" | "error"; local?: "git"; error?: string; costUsd?: number; durationMs?: number };

/** shown: lo que el chat muestra del turno (texto con marcadores y archivos), no lo que recibe el CLI. */
export type Shown = { text: string; files: string[]; pasted: Record<string, string> };
export type TurnRequest = { provider: ProviderId; prompt: string; shown?: Shown; model?: string; modelBeforeAuto?: string; effort?: string; images?: string[]; planPath?: string; skill?: string };
export type FollowUp = { id: string; request: TurnRequest; access: AgentAccess; trustedFingerprint?: string };
export type ChatState = { messages: Msg[]; sessionId?: string; turnId?: string; lastTurn?: TurnRequest; projectPath?: string; updatedAt?: number; followUps?: FollowUp[]; followUpsPaused?: boolean };
export const emptyChat: ChatState = { messages: [] };

export function publishingGit(chat: ChatState) {
  const message = chat.messages.at(-1);
  return !!chat.turnId && message?.role === "assistant" && message.local === "git";
}

/** Los chats antiguos usan la ruta del proyecto como clave. */
export function projectChats(chats: Record<string, ChatState>, project: string) {
  return Object.entries(chats).filter(([key, chat]) => !key.startsWith("task:") && (chat.projectPath === project || (!chat.projectPath && key === project)) && chat.messages.length > 0)
    .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
}

export function chatTitle(chat: ChatState) {
  const first = chat.messages.find((message) => message.role === "user");
  return first?.text.replace(/\s+/g, " ").trim().slice(0, 70) || t("New chat");
}

export function expandPastedText(text: string, pasted: Record<string, string>) {
  return text.replace(/\[(?:Pasted text #|#)\d+ \+\d+(?: lines)?\]/g, (marker) => pasted[marker] ?? marker);
}

export function preservesPastedMarkers(before: string, after: string, pasted: Record<string, string>) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = before.length, newEnd = after.length;
  while (end > start && newEnd > start && before[end - 1] === after[newEnd - 1]) { end--; newEnd--; }
  return Object.keys(pasted).every((marker) => {
    const at = before.indexOf(marker);
    if (at < 0) return true;
    const until = at + marker.length;
    if (start === end) return start <= at || start >= until;
    return end <= at || start >= until || (start <= at && end >= until);
  });
}

const userMsg = ({ prompt, shown, images }: TurnRequest): Msg => {
  const pasted = shown && Object.fromEntries(Object.entries(shown.pasted).filter(([marker]) => shown.text.includes(marker)));
  return {
    role: "user", text: shown?.text ?? prompt,
    images: images?.length ? images : undefined,
    files: shown?.files.length ? shown.files : undefined,
    pasted: pasted && Object.keys(pasted).length ? pasted : undefined,
  };
};

/** Texto completo del mensaje, con lo pegado en su sitio (para el contexto de otro proveedor). */
export const fullText = (m: Msg) => (m.role === "user" && m.pasted ? expandPastedText(m.text, m.pasted) : m.text);

export function nextFollowUp(chat: ChatState) {
  return chat.turnId || chat.followUpsPaused ? undefined : chat.followUps?.[0];
}

export function startTurn(s: ChatState, request: TurnRequest, turnId: string, local?: "git", followUpId?: string): ChatState {
  return {
    ...s,
    turnId,
    lastTurn: request,
    followUps: followUpId ? s.followUps?.filter((item) => item.id !== followUpId) : s.followUps,
    sessionId: s.lastTurn?.provider === request.provider ? s.sessionId : undefined,
    messages: [...s.messages, userMsg(request), { role: "assistant", provider: request.provider, text: "", tools: [], status: "streaming", local }],
  };
}

export function applyEvent(s: ChatState, ev: AgentEvent): ChatState {
  const last = s.messages[s.messages.length - 1];
  if (!last || last.role !== "assistant" || last.status !== "streaming") return s;
  if (ev.kind === "session") return { ...s, sessionId: ev.session_id };
  let next: Msg;
  if (ev.kind === "text") next = { ...last, text: last.text + ev.text };
  else if (ev.kind === "thought") next = { ...last, tools: [...last.tools, { name: "Thought", summary: ev.text, thought: true }] };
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
  return {
    ...s, turnId: done ? undefined : s.turnId,
    followUpsPaused: s.followUpsPaused || (done && !ev.ok && !!s.followUps?.length),
    messages: [...s.messages.slice(0, -1), next],
  };
}

function excerpt(text: string, limit: number) {
  if (text.length <= limit) return text;
  const half = Math.floor((limit - 3) / 2);
  const head = text.slice(0, half).replace(/[\uD800-\uDBFF]$/, "");
  const tail = text.slice(-half).replace(/^[\uDC00-\uDFFF]/, "");
  return head + " … " + tail;
}

// Preserve the opening request and newest messages without expanding old paste markers.
function handoff(messages: Msg[]) {
  const first = messages.find((m) => m.role === "user" && m.text);
  const opening = first ? "User: " + excerpt(messages.length > 12 ? first.text : fullText(first), 4000) : "";
  const recent: string[] = [];
  let remaining = 16000 - opening.length - 8;
  let omitted = messages.length > 12;
  for (const m of messages.slice(first ? -11 : -12).reverse()) {
    if (m === first || !m.text) continue;
    const label = m.role === "user" ? "User" : m.local === "git" ? "Phobos Git" : providerNames[m.provider];
    const room = remaining - label.length - 4;
    if (room < 80) { omitted = true; break; }
    const line = label + ": " + excerpt(fullText(m), Math.min(room, 4000));
    remaining -= line.length + 2;
    recent.unshift(line);
  }
  return [opening, omitted ? "…" : "", ...recent].filter(Boolean).join("\n\n");
}

export function turnInput(chat: ChatState, request: TurnRequest, retry: boolean) {
  const { provider, prompt, planPath } = request;
  const sessionId = chat.lastTurn?.provider === provider ? chat.sessionId : undefined;
  const messages = retry ? chat.messages.slice(0, -2) : chat.messages;
  if (sessionId || messages.length === 0) return { prompt, sessionId };

  const transcript = handoff(messages);
  const history = [transcript && `Recent conversation for context:\n${transcript}`, planPath && `Project plan: ${planPath}`]
    .filter(Boolean).join("\n\n");
  return { prompt, sessionId, history };
}

const HISTORY = "phobos.chats";

/** Chats guardados: un turno que quedó a medias vuelve como error, sin turnId vivo. */
export function restoreChats(raw: unknown): Record<string, ChatState> {
  const out: Record<string, ChatState> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, c] of Object.entries(raw as Record<string, ChatState>)) {
    if (!Array.isArray(c?.messages)) continue;
    const messages = c.messages.map((m): Msg => m.role === "assistant" && m.status === "streaming" ? { ...m, status: "error", error: t("Interrupted when Phobos closed") }
      // Chats de antes guardaban solo cuántas imágenes había, no sus rutas.
      : m.role === "user" && m.images !== undefined && !Array.isArray(m.images) ? { ...m, images: undefined } : m);
    const followUps = Array.isArray(c.followUps) ? c.followUps.flatMap((item) => {
      if (!item || typeof item.id !== "string" || typeof item.request?.prompt !== "string" || !Object.hasOwn(providerNames, item.request.provider)) return [];
      const legacy = item as FollowUp & { autoEdit?: boolean };
      const access = item.access ?? (typeof legacy.autoEdit === "boolean" ? legacy.autoEdit ? "edit" : "standard" : undefined);
      return access === "standard" || access === "edit" || access === "plan" || access === "auto" ? [{ ...item, access }] : [];
    }) : undefined;
    out[key] = { messages, sessionId: c.sessionId, lastTurn: c.lastTurn, projectPath: c.projectPath, updatedAt: c.updatedAt, followUps, followUpsPaused: !!followUps?.length };
  }
  return out;
}

export const loadChats = () => {
  try { return restoreChats(JSON.parse(localStorage.getItem(HISTORY) ?? "{}")); } catch { return {}; }
};

export function saveChats(chats: Record<string, ChatState>) {
  const keep = Object.entries(chats).filter(([key, c]) => !key.startsWith("task:") && c.messages.length)
    .map(([key, c]) => [key, { ...c, turnId: undefined }]);
  try { localStorage.setItem(HISTORY, JSON.stringify(Object.fromEntries(keep))); return true; } catch { return false; }
}
